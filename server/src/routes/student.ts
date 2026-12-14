import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { generateDrill, computeMetrics, evaluateAttempt, normaliseText, outputRate, describeChar, type Keystroke, type MasteryRule } from '@homerow/core';
import { q, one, tx, pool } from '../db/pool.js';
import { requireRole, requireUser, HttpError, assertCanViewStudent } from '../auth/session.js';
import { getCourse, getActivity } from '../services/course.js';
import { studentProgress, assertCanStart, effectiveRule, nextInPathway, introducedSet } from '../services/progress.js';
import { refreshRecommendations, listRecommendations, updateRecommendationProgress, createCustomActivity } from '../services/recommendations.js';
import { awardAchievements, ACHIEVEMENTS } from '../services/achievements.js';
import { studentHeatmap } from '../services/stats.js';
import { buildReport, saveSnapshot } from '../services/reports.js';

const MAX_WPM = 250; // sanity limit for submitted results

const startSchema = z.object({
  activityId: z.string().uuid(),
  attemptId: z.string().uuid().optional(),
  context: z.object({ assignmentId: z.string().uuid().optional(), recommendationId: z.string().uuid().optional() }).default({}),
});

const finalizeSchema = z.object({
  keystrokes: z.array(z.object({ i: z.number().int().min(0), a: z.string().min(1).max(4), t: z.number().min(0) })).max(6000),
  pausedMs: z.number().min(0).default(0),
  backspaceAttempts: z.number().int().min(0).default(0),
  interruptions: z.array(z.object({ type: z.string().max(20), ms: z.number().min(0) })).max(200).default([]),
  endedBy: z.enum(['complete', 'timeout']).default('complete'),
  guidanceShown: z.boolean().default(true),
  clientInfo: z.record(z.string(), z.any()).default({}),
});

export async function studentRoutes(app: FastifyInstance) {
  app.get('/api/course', async (req) => {
    const u = requireUser(req);
    const studentId = u.role === 'student' ? u.id : (req.query as any).studentId;
    if (studentId) await assertCanViewStudent(u, studentId);
    const course = await getCourse();
    const progress = studentId ? await studentProgress(studentId) : null;
    return {
      course: { code: course.code, layout: course.layout.id, direction: course.direction },
      units: course.units.map((un) => ({
        id: un.id, code: un.code, pathway: un.pathway, title: un.title, focus: un.focus, classNumber: un.class_number, newKeys: un.new_keys,
        activities: un.activities.map((a) => ({ id: a.id, code: a.code, kind: a.kind, title: a.title, guidance: a.guidance, timedSeconds: a.timed_seconds, length: a.text ? [...a.text].length : 0, progress: progress?.byId.get(a.id) ?? null })),
      })),
      summary: progress ? { features: progress.features, foundationComplete: progress.foundationComplete, foundationPercent: progress.foundationPercent, foundationDone: progress.foundationDone, foundationTotal: progress.foundationTotal, current: progress.current, fluencyOpen: progress.fluencyOpen, mathsOpen: progress.mathsOpen, examOpen: progress.examOpen, exam: progress.exam } : null,
    };
  });

  app.get('/api/dashboard', async (req) => {
    const u = requireRole(req, 'student');
    const progress = await studentProgress(u.id);
    const stats = await one<any>(
      `SELECT count(*) FILTER (WHERE status='completed')::int AS completed, count(*) FILTER (WHERE passed)::int AS successes,
              avg(gross_wpm) FILTER (WHERE status='completed') AS avg_wpm, avg(accuracy) FILTER (WHERE status='completed') AS avg_acc,
              max(gross_wpm) FILTER (WHERE status='completed' AND accuracy >= 95) AS best_wpm, max(accuracy) FILTER (WHERE status='completed') AS best_acc,
              coalesce(sum(elapsed_ms),0)::bigint AS ms
         FROM attempts WHERE student_id=$1 AND mode='practice'`, [u.id]);
    const history = await q<any>(
      `SELECT a.id, a.finalized_at, a.status, a.gross_wpm, a.net_wpm, a.accuracy, a.errors, a.elapsed_ms, a.passed, a.mode, x.title, x.code, un.title AS unit_title
         FROM attempts a JOIN activities x ON x.id=a.activity_id JOIN units un ON un.id=x.unit_id
        WHERE a.student_id=$1 AND a.status IN ('completed','invalidated') ORDER BY a.finalized_at DESC LIMIT 12`, [u.id]);
    const trend = await q<any>(`SELECT finalized_at, gross_wpm, accuracy FROM attempts WHERE student_id=$1 AND status='completed' AND mode='practice' ORDER BY finalized_at DESC LIMIT 30`, [u.id]);
    const recs = (await listRecommendations(u.id)).filter((r) => r.status === 'active');
    const assignments = await studentAssignments(u.id);
    const achievements = await q<any>('SELECT code, earned_at FROM achievements WHERE student_id=$1 ORDER BY earned_at DESC', [u.id]);
    const heat = await studentHeatmap(u.id);
    const weak = heat.keys.filter((k) => k.introduced && k.stat?.sufficient && (k.stat.accuracy ?? 100) < 95).sort((a, b) => a.stat!.accuracy! - b.stat!.accuracy!).slice(0, 6)
      .map((k) => ({ char: k.char, label: describeChar(k.char), accuracy: k.stat!.accuracy }));
    return {
      user: { name: u.displayName, grade: u.grade },
      progress: { current: progress.current, foundationPercent: progress.foundationPercent, foundationDone: progress.foundationDone, foundationTotal: progress.foundationTotal, foundationComplete: progress.foundationComplete, features: progress.features, fluencyOpen: progress.fluencyOpen, mathsOpen: progress.mathsOpen, examOpen: progress.examOpen, exam: progress.exam },
      stats: { completed: stats.completed, successes: stats.successes, avgWpm: stats.avg_wpm, avgAccuracy: stats.avg_acc, bestWpm: stats.best_wpm, bestAccuracy: stats.best_acc, practiceMinutes: Math.round(Number(stats.ms) / 60000) },
      history, trend: trend.reverse(), recommendations: recs, assignments, weak,
      achievements: achievements.map((a) => ({ code: a.code, earnedAt: a.earned_at, ...ACHIEVEMENTS[a.code] })),
    };
  });

  app.get('/api/history', async (req) => {
    const u = requireUser(req);
    const studentId = u.role === 'student' ? u.id : String((req.query as any).studentId ?? '');
    await assertCanViewStudent(u, studentId);
    return q<any>(
      `SELECT a.id, a.started_at, a.finalized_at, a.status, a.mode, a.gross_wpm, a.net_wpm, a.accuracy, a.errors, a.assessed_chars, a.elapsed_ms, a.passed, a.fail_reasons,
              a.coverage, a.context, x.title, x.code, x.kind, un.title AS unit_title, un.pathway
         FROM attempts a JOIN activities x ON x.id=a.activity_id JOIN units un ON un.id=x.unit_id
        WHERE a.student_id=$1 ORDER BY a.started_at DESC LIMIT 500`, [studentId]);
  });

  app.post('/api/attempts', async (req) => {
    const u = requireRole(req, 'student');
    const body = startSchema.parse(req.body);
    const a = await getActivity(body.activityId);
    if (!a || !a.text_id || !a.text) throw new HttpError(404, 'Activity not found.');
    if (a.kind === 'response') throw new HttpError(400, 'Use the writing area for original responses.');
    await assertCanStart(u.id, a);
    if (body.context.assignmentId) {
      const ok = await one('SELECT 1 FROM assignment_targets WHERE assignment_id=$1 AND student_id=$2', [body.context.assignmentId, u.id]);
      if (!ok) throw new HttpError(403, 'Assignment not found.');
    }
    if (body.context.recommendationId) {
      const ok = await one('SELECT 1 FROM recommendations WHERE id=$1 AND student_id=$2', [body.context.recommendationId, u.id]);
      if (!ok) throw new HttpError(403, 'Recommendation not found.');
    }
    const course = await getCourse();
    let { ruleId, rule } = await effectiveRule(course, a, u.id);
    if (body.context.assignmentId) {
      const asg = await one<any>('SELECT target_params FROM assignments WHERE id=$1', [body.context.assignmentId]);
      if (asg?.target_params) rule = { ...rule, ...asg.target_params };
    }
    const mode = a.kind === 'assessment' ? 'assessment' : 'practice';
    // Stale active attempts (left open > 2h, e.g. lost connection) are recorded as abandoned, never as successes.
    await q(`UPDATE attempts SET status='abandoned', finalized_at=now() WHERE student_id=$1 AND status='active' AND started_at < now() - interval '2 hours'`, [u.id]);
    const id = body.attemptId ?? randomUUID();
    const existing = await one<any>('SELECT id, student_id FROM attempts WHERE id=$1', [id]);
    if (existing && existing.student_id !== u.id) throw new HttpError(409, 'Attempt id conflict.');
    if (!existing) {
      await q(`INSERT INTO attempts(id, student_id, activity_id, activity_text_id, reference_text, rule_id, rule_snapshot, mode, context)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [id, u.id, a.id, a.text_id, normaliseText(a.text), ruleId, rule, mode, body.context]);
    }
    const progress = await studentProgress(u.id);
    const p = progress.byId.get(a.id);
    const prev = await one<any>(`SELECT gross_wpm, accuracy, errors FROM attempts WHERE student_id=$1 AND activity_id=$2 AND status='completed' ORDER BY finalized_at DESC LIMIT 1`, [u.id, a.id]);
    return {
      attemptId: id,
      activity: { id: a.id, code: a.code, kind: a.kind, title: a.title, unitCode: a.unit_code, unitTitle: a.unit_title, unitFocus: a.unit_focus, pathway: a.pathway, guidance: a.guidance, timedSeconds: a.timed_seconds, newKeys: a.new_keys },
      text: normaliseText(a.text), rule, mode, permitted: a.permitted ?? a.unit_permitted ?? '',
      progress: p ? { successes: p.successes, required: p.required, completed: p.completed } : null,
      previous: prev,
    };
  });

  app.post('/api/attempts/:id/abandon', async (req) => {
    const u = requireRole(req, 'student');
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as any;
    await q(`UPDATE attempts SET status='abandoned', finalized_at=now(), interruptions=$3 WHERE id=$1 AND student_id=$2 AND status='active'`, [id, u.id, JSON.stringify(Array.isArray(body.interruptions) ? body.interruptions.slice(0, 50) : [])]);
    return { ok: true };
  });

  app.post('/api/attempts/:id/finalize', async (req) => {
    const u = requireRole(req, 'student');
    const { id } = req.params as { id: string };
    const body = finalizeSchema.parse(req.body);
    const tz = (await one<any>('SELECT timezone FROM schools WHERE id=$1', [u.schoolId]))?.timezone ?? 'Asia/Amman';

    const result = await tx(async (c) => {
      const at = await one<any>('SELECT * FROM attempts WHERE id=$1 AND student_id=$2 FOR UPDATE', [id, u.id], c);
      if (!at) throw new HttpError(404, 'Attempt not found.');
      if (at.status !== 'active') return { duplicate: true, at }; // idempotent: never count twice
      const ref = [...at.reference_text];
      const rule = at.rule_snapshot as MasteryRule & { assessment?: boolean; interruptionLimitMs?: number };
      const activity = await getActivity(at.activity_id);
      const timedMs = activity?.timed_seconds ? activity.timed_seconds * 1000 : null;

      // Server-side recomputation from raw input; expected characters come from the stored reference.
      const ks: Keystroke[] = [];
      let lastT = -1;
      for (let n = 0; n < body.keystrokes.length; n++) {
        const k = body.keystrokes[n];
        if (k.i !== n || n >= ref.length) throw new HttpError(422, 'Invalid keystroke sequence.');
        if (k.t < lastT) throw new HttpError(422, 'Invalid timing data.');
        lastT = k.t;
        const actual = normaliseText(k.a);
        ks.push({ i: n, expected: ref[n], actual, correct: actual === ref[n], t: Math.round(k.t) });
      }
      const ended = timedMs != null && body.endedBy === 'timeout';
      if (timedMs != null && ks.length && ks[ks.length - 1].t > timedMs + 3000) throw new HttpError(422, 'Timing exceeds the declared duration.');
      const metrics = computeMetrics(ks, ref.length, ended ? { fixedDurationMs: timedMs! } : {});
      const totalInterrupt = body.interruptions.reduce((s, x) => s + x.ms, 0);
      let status: string = 'completed';
      let passed: boolean | null = null;
      let reasons: string[] = [];
      let explanation: string[] = [];
      if (ks.length < 2 || metrics.elapsedMs <= 0) { status = 'abandoned'; }
      else if (metrics.grossWpm > MAX_WPM) { status = 'invalidated'; reasons = ['invalid']; explanation = ['The timing data was not plausible.']; }
      else if (at.mode === 'assessment') {
        if (totalInterrupt > (rule.interruptionLimitMs ?? 15000)) { status = 'invalidated'; reasons = ['invalid']; explanation = [`The assessment was interrupted for ${Math.round(totalInterrupt / 1000)} s (limit ${Math.round((rule.interruptionLimitMs ?? 15000) / 1000)} s).`]; }
        else {
          // Benchmark for the learning path: >= 95% accuracy and >= 15 gross WPM (untyped text is not counted)
          const ev = evaluateAttempt(metrics, { ...rule, requireCompletion: false, maxErrors: null, noCorrections: false });
          passed = ev.passed; reasons = ev.reasons; explanation = ev.passed ? ['Benchmark met: 95%+ accuracy and 15+ WPM.'] : ev.explanation;
        }
      } else if (!timedMs && !metrics.completed) {
        status = 'abandoned'; // drills must be completed in full; partial attempts are never counted
      } else {
        const ev = evaluateAttempt(metrics, timedMs ? { ...rule, requireCompletion: false } : rule, 0);
        passed = ev.passed; reasons = ev.reasons; explanation = ev.explanation;
      }
      await q(`UPDATE attempts SET status=$2, finalized_at=now(), assessed_chars=$3, correct_chars=$4, errors=$5, accuracy=$6, gross_wpm=$7, net_wpm=$8,
                 elapsed_ms=$9, paused_ms=$10, coverage=$11, backspace_attempts=$12, passed=$13, fail_reasons=$14, interruptions=$15, guidance_shown=$16, client_info=$17
               WHERE id=$1`,
        [id, status, metrics.assessedChars, metrics.correctChars, metrics.errors, metrics.accuracy, metrics.grossWpm, metrics.netWpm,
          Math.round(metrics.elapsedMs), Math.round(body.pausedMs), metrics.coverage, body.backspaceAttempts, passed, JSON.stringify(reasons),
          JSON.stringify(body.interruptions), body.guidanceShown, body.clientInfo], c);
      if (ks.length && status !== 'abandoned') {
        await q(`INSERT INTO attempt_keystrokes(attempt_id, idx, expected, actual, correct, t_ms, latency_ms)
                 SELECT $1, * FROM unnest($2::int[], $3::text[], $4::text[], $5::bool[], $6::int[], $7::int[])`,
          [id, ks.map((k) => k.i), ks.map((k) => k.expected), ks.map((k) => k.actual), ks.map((k) => k.correct), ks.map((k) => k.t),
            ks.map((k, n) => (n === 0 ? null : k.t - ks[n - 1].t))], c);
      }
      return { duplicate: false, at: { ...at, status, passed }, metrics, explanation, reasons, ks };
    });

    // Post-processing (outside the transaction; safe to repeat)
    let newAchievements: string[] = [];
    if (!result.duplicate && result.at.status === 'completed') {
      newAchievements = await awardAchievements(u.id, tz);
      await refreshRecommendations(u.id);
      if (result.at.mode === 'assessment') await saveSnapshot(u.id, 'Independent assessment completed', null);
    } else if (!result.duplicate) await updateRecommendationProgress(u.id);
    return attemptResult(u.id, id, newAchievements);
  });

  app.get('/api/attempts/:id', async (req) => {
    const u = requireUser(req);
    const at = await one<any>('SELECT student_id FROM attempts WHERE id=$1', [(req.params as any).id]);
    if (!at) throw new HttpError(404, 'Not found');
    await assertCanViewStudent(u, at.student_id);
    return attemptResult(at.student_id, (req.params as any).id, []);
  });

  app.get('/api/heatmap', async (req) => {
    const u = requireUser(req);
    const studentId = u.role === 'student' ? u.id : String((req.query as any).studentId ?? '');
    await assertCanViewStudent(u, studentId);
    const h = await studentHeatmap(studentId);
    return { keys: h.keys, groups: h.groups, config: h.config, introduced: h.introduced, totalEvents: h.totalEvents };
  });

  app.get('/api/report', async (req) => {
    const u = requireUser(req);
    const studentId = u.role === 'student' ? u.id : String((req.query as any).studentId ?? '');
    await assertCanViewStudent(u, studentId);
    const r = await buildReport(studentId);
    if (u.role === 'student') (r as any).observations = r.observations.map((o) => ({ ...o, notes: undefined })); // private teacher notes stay with teachers
    return r;
  });

  app.get('/api/report/snapshots/:id', async (req) => {
    const u = requireUser(req);
    const s = await one<any>('SELECT * FROM report_snapshots WHERE id=$1', [(req.params as any).id]);
    if (!s) throw new HttpError(404, 'Not found');
    await assertCanViewStudent(u, s.student_id);
    return s;
  });

  app.post('/api/report/snapshot', async (req) => {
    const u = requireUser(req);
    const studentId = u.role === 'student' ? u.id : String((req.body as any)?.studentId ?? '');
    await assertCanViewStudent(u, studentId);
    return { id: await saveSnapshot(studentId, u.role === 'student' ? 'Saved by student' : 'Saved by teacher', u.id) };
  });

  /** Student-initiated targeted practice (from My Keyboard Mastery). Only introduced keys are ever used. */
  app.post('/api/practice/targeted', async (req) => {
    const u = requireRole(req, 'student');
    const b = z.object({ targets: z.array(z.string().min(1).max(2)).min(1).max(6), label: z.string().max(60).default('Targeted practice') }).parse(req.body);
    const introduced = await introducedSet(u.id);
    const targets = b.targets.filter((t) => introduced.has(t) && t !== '\n');
    if (!targets.length) throw new HttpError(400, 'These keys have not been introduced yet. Reach them in your lessons first.');
    const stage = introduced.has('.') && introduced.has('A') ? 'mixed' : 'words';
    const d = generateDrill({ targets, allowed: introduced, seed: `${u.id}|self|${targets.join('')}|${Date.now()}`, stage });
    if (!d.valid) throw new HttpError(422, 'Could not build a drill for these keys yet.');
    const activityId = await createCustomActivity(pool, { title: `${b.label}: ${targets.map(describeChar).join(' ')}`, text: d.text, permitted: [...introduced].join(''), createdBy: null, generated: true });
    const rec = await one<{ id: string }>(`INSERT INTO recommendations(student_id, signature, kind, title, reason, target_keys, area, priority, activity_ids, exercise_count, estimated_minutes, target)
      VALUES ($1,$2,'weak-keys',$3,'You chose to practise these keys from My Keyboard Mastery.',$4,'Self-selected',3,$5,1,5,$6) RETURNING id`,
      [u.id, `self:${targets.join('')}:${Date.now()}`, `Practise ${targets.map(describeChar).join(' ')}`, JSON.stringify(targets), JSON.stringify([activityId]), { minAccuracy: 95, minWpm: 15 }]);
    return { activityId, recommendationId: rec!.id };
  });

  app.get('/api/recommendations', async (req) => {
    const u = requireRole(req, 'student');
    return listRecommendations(u.id);
  });

  // ---------------- Original responses (Class 15 / F5) ----------------
  app.post('/api/responses', async (req) => {
    const u = requireRole(req, 'student');
    const body = z.object({ activityId: z.string().uuid(), responseId: z.string().uuid() }).parse(req.body);
    const a = await getActivity(body.activityId);
    if (!a || a.kind !== 'response') throw new HttpError(404, 'Writing task not found.');
    await assertCanStart(u.id, a);
    await q(`INSERT INTO original_responses(id, student_id, activity_id, prompt) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`, [body.responseId, u.id, a.id, a.prompt ?? '']);
    const r = await one<any>('SELECT * FROM original_responses WHERE id=$1 AND student_id=$2', [body.responseId, u.id]);
    if (!r) throw new HttpError(409, 'Response id conflict.');
    return { response: r, activity: { id: a.id, title: a.title, prompt: a.prompt, timedSeconds: a.timed_seconds } };
  });

  app.put('/api/responses/:id', async (req) => {
    const u = requireRole(req, 'student');
    const body = z.object({ text: z.string().max(30000), durationMs: z.number().min(0) }).parse(req.body);
    const r = await one<any>(`UPDATE original_responses SET text=$3, duration_ms=$4, updated_at=now() WHERE id=$1 AND student_id=$2 AND status='draft' RETURNING id`, [(req.params as any).id, u.id, body.text, Math.round(body.durationMs)]);
    if (!r) throw new HttpError(409, 'This response has already been submitted.');
    return { ok: true };
  });

  app.post('/api/responses/:id/submit', async (req) => {
    const u = requireRole(req, 'student');
    const body = z.object({ text: z.string().max(30000), durationMs: z.number().min(0) }).parse(req.body);
    const rate = outputRate(body.text, body.durationMs);
    const r = await one<any>(`UPDATE original_responses SET text=$3, duration_ms=$4, word_count=$5, char_count=$6, status='submitted', submitted_at=now(), updated_at=now()
                              WHERE id=$1 AND student_id=$2 AND status='draft' RETURNING *`, [(req.params as any).id, u.id, body.text, Math.round(body.durationMs), rate.words, rate.chars]);
    if (!r) {
      const ex = await one<any>('SELECT * FROM original_responses WHERE id=$1 AND student_id=$2', [(req.params as any).id, u.id]);
      if (ex) return { response: ex, rate: outputRate(ex.text, ex.duration_ms ?? 0) }; // idempotent
      throw new HttpError(404, 'Not found');
    }
    return { response: r, rate };
  });

  app.get('/api/assignments', async (req) => {
    const u = requireRole(req, 'student');
    return studentAssignments(u.id);
  });
}

export async function studentAssignments(studentId: string) {
  return q<any>(
    `SELECT x.id, x.title, x.instructions, x.due_at, x.required_successes, x.activity_id, x.created_at, act.title AS activity_title,
            (SELECT count(*)::int FROM attempts a WHERE a.student_id=$1 AND a.activity_id=x.activity_id AND a.status='completed' AND a.passed AND (a.context->>'assignmentId')=x.id::text) AS successes,
            (SELECT count(*)::int FROM attempts a WHERE a.student_id=$1 AND a.activity_id=x.activity_id AND a.status='completed' AND (a.context->>'assignmentId')=x.id::text) AS attempts
       FROM assignments x JOIN assignment_targets t ON t.assignment_id=x.id JOIN activities act ON act.id=x.activity_id
      WHERE t.student_id=$1 AND NOT x.archived ORDER BY x.due_at NULLS LAST, x.created_at DESC`, [studentId]);
}

async function attemptResult(studentId: string, attemptId: string, newAchievements: string[]) {
  const at = await one<any>('SELECT * FROM attempts WHERE id=$1', [attemptId]);
  const ks = await q<any>('SELECT idx, expected, actual, correct FROM attempt_keystrokes WHERE attempt_id=$1 ORDER BY idx', [attemptId]);
  const progress = await studentProgress(studentId);
  const p = progress.byId.get(at.activity_id);
  const course = await getCourse();
  const next = p?.completed ? nextInPathway(course, at.activity_id) : null;
  const nextP = next ? progress.byId.get(next.id) : null;
  const prev = await one<any>(`SELECT gross_wpm, accuracy, errors FROM attempts WHERE student_id=$1 AND activity_id=$2 AND status='completed' AND finalized_at < $3 ORDER BY finalized_at DESC LIMIT 1`, [studentId, at.activity_id, at.finalized_at ?? new Date()]);
  const errorsByChar = new Map<string, number>();
  for (const k of ks) if (!k.correct) errorsByChar.set(k.expected, (errorsByChar.get(k.expected) ?? 0) + 1);
  const rule = at.rule_snapshot as MasteryRule;
  const errorLimit = rule.maxErrors == null ? Math.floor(((100 - rule.minAccuracy) / 100) * (at.assessed_chars ?? 0) + 1e-9) : Math.min(rule.maxErrors, Math.floor(((100 - rule.minAccuracy) / 100) * (at.assessed_chars ?? 0) + 1e-9));
  const explanation: string[] = [];
  const reasons: string[] = at.fail_reasons ?? [];
  if (at.status === 'completed' && at.mode === 'assessment' && at.passed != null) {
    explanation.push(at.passed ? 'Benchmark met: 95%+ accuracy and 15+ WPM.' : `Benchmark not yet met (needs 95%+ accuracy and 15+ WPM): ${at.accuracy.toFixed(1)}% at ${at.gross_wpm.toFixed(1)} WPM.`);
  } else if (at.status === 'completed' && at.passed != null) {
    if (at.passed) explanation.push('All targets met.');
    for (const r of reasons) {
      if (r === 'accuracy') explanation.push(`Accuracy ${at.accuracy.toFixed(1)}% is below the ${rule.minAccuracy}% target.`);
      if (r === 'speed') explanation.push(`Speed ${at.gross_wpm.toFixed(1)} WPM is below the ${rule.minWpm} WPM target.`);
      if (r === 'errors') explanation.push(`${at.errors} errors: the limit for ${at.assessed_chars} characters is ${errorLimit}.`);
      if (r === 'incomplete') explanation.push('The exercise was not completed.');
    }
  }
  if (at.status === 'invalidated') explanation.push('This attempt could not be counted (interrupted or implausible timing). Your teacher can see it.');
  if (at.status === 'abandoned') explanation.push('This attempt was not completed, so it was not counted.');
  return {
    attempt: {
      id: at.id, status: at.status, mode: at.mode, passed: at.passed, reasons, explanation,
      assessedChars: at.assessed_chars, correctChars: at.correct_chars, errors: at.errors, accuracy: at.accuracy, grossWpm: at.gross_wpm, netWpm: at.net_wpm,
      elapsedMs: at.elapsed_ms, pausedMs: at.paused_ms, coverage: at.coverage, errorLimit, rule, referenceText: at.reference_text, finalizedAt: at.finalized_at,
    },
    keystrokes: ks.map((k) => ({ i: k.idx, a: k.actual, c: k.correct })),
    weakKeys: [...errorsByChar.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([char, n]) => ({ char, label: describeChar(char), errors: n })),
    previous: prev,
    progress: p ? { successes: p.successes, required: p.required, completed: p.completed, remaining: Math.max(0, p.required - p.successes) } : null,
    next: next && nextP?.unlocked ? { id: next.id, title: `${next.unit_title} · ${next.title}`, kind: next.kind } : null,
    newAchievements: newAchievements.map((c) => ({ code: c, ...ACHIEVEMENTS[c] })),
  };
}
