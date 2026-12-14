import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { validateText, generateDrill, cleanImportedText, describeChar, normaliseText, cumulativeSets } from '@homerow/core';
import { q, one, tx } from '../db/pool.js';
import { requireRole, HttpError, assertCanViewStudent, assertCanManageClass, audit, type SessionUser } from '../auth/session.js';
import { getCourse, invalidateCourse, getActivity, permittedSet } from '../services/course.js';
import { studentProgress, introducedSet, FEATURES } from '../services/progress.js';
import { studentHeatmap, classHeatmap } from '../services/stats.js';
import { listRecommendations, createCustomActivity, refreshRecommendations } from '../services/recommendations.js';
import { buildReport } from '../services/reports.js';

const staff = (req: any) => requireRole(req, 'teacher', 'admin');
const ruleParams = z.object({ minAccuracy: z.number().min(50).max(100).optional(), minWpm: z.number().min(0).max(200).optional(), maxErrors: z.number().int().min(0).max(100).nullable().optional(), requiredSuccesses: z.number().int().min(1).max(10).optional() });

async function teacherClasses(u: SessionUser) {
  return u.role === 'admin'
    ? q<any>(`SELECT c.*, (SELECT count(*)::int FROM enrolments e WHERE e.class_id=c.id) AS students FROM classes c WHERE c.school_id=$1 AND NOT c.archived ORDER BY grade, name`, [u.schoolId])
    : q<any>(`SELECT c.*, (SELECT count(*)::int FROM enrolments e WHERE e.class_id=c.id) AS students FROM classes c JOIN class_teachers ct ON ct.class_id=c.id WHERE ct.user_id=$1 AND NOT c.archived ORDER BY grade, name`, [u.id]);
}

export async function rosterRows(classId: string) {
  const students = await q<any>(`SELECT u.id, u.display_name, u.email, u.grade FROM enrolments e JOIN users u ON u.id=e.student_id WHERE e.class_id=$1 AND u.active ORDER BY u.display_name`, [classId]);
  const rows = [];
  for (const s of students) {
    const p = await studentProgress(s.id);
    const agg = await one<any>(`SELECT count(*) FILTER (WHERE status='completed' AND passed)::int AS successes, count(*) FILTER (WHERE status='completed' AND passed=false)::int AS failed,
                                       max(finalized_at) AS last_at, coalesce(sum(elapsed_ms),0)::bigint AS ms,
                                       max(gross_wpm) FILTER (WHERE status='completed' AND accuracy>=95) AS best_wpm
                                  FROM attempts WHERE student_id=$1 AND mode='practice'`, [s.id]);
    const recent = await q<any>(`SELECT gross_wpm, accuracy FROM attempts WHERE student_id=$1 AND status='completed' AND mode='practice' ORDER BY finalized_at DESC LIMIT 10`, [s.id]);
    const assess = await one<any>(`SELECT gross_wpm, accuracy, finalized_at FROM attempts WHERE student_id=$1 AND mode='assessment' AND status='completed' ORDER BY finalized_at DESC LIMIT 1`, [s.id]);
    const heat = await studentHeatmap(s.id);
    const weak = heat.keys.filter((k) => k.introduced && k.stat?.sufficient && (k.stat.accuracy ?? 100) < 95).sort((a, b) => a.stat!.accuracy! - b.stat!.accuracy!).map((k) => describeChar(k.char));
    const avgWpm = recent.length ? recent.reduce((a, b) => a + b.gross_wpm, 0) / recent.length : null;
    const avgAcc = recent.length ? recent.reduce((a, b) => a + b.accuracy, 0) / recent.length : null;
    const daysSince = agg.last_at ? (Date.now() - new Date(agg.last_at).getTime()) / 86400000 : null;
    const support: string[] = [];
    if (agg.last_at == null) support.push('Not started');
    else if (daysSince! > 10) support.push('Inactive 10+ days');
    if (avgAcc != null && recent.length >= 3 && avgAcc < 95) support.push('Accuracy below 95%');
    if (p.current && p.current.failed >= 6 && p.current.failed > p.current.successes * 3) support.push('Stuck on current activity');
    rows.push({
      id: s.id, name: s.display_name, email: s.email, grade: s.grade,
      current: p.current ? { code: p.current.code, title: `${p.current.unitTitle} · ${p.current.title}`, successes: p.current.successes, required: p.current.required } : null,
      foundationPercent: p.foundationPercent, foundationComplete: p.foundationComplete,
      avgWpm, avgAccuracy: avgAcc, bestWpm: agg.best_wpm, successes: agg.successes, failed: agg.failed, lastAt: agg.last_at,
      minutes: Math.round(Number(agg.ms) / 60000), weak: weak.slice(0, 6), support,
      assessment: assess ? { wpm: assess.gross_wpm, accuracy: assess.accuracy, at: assess.finalized_at } : null,
    });
  }
  return rows;
}

export async function teacherRoutes(app: FastifyInstance) {
  app.get('/api/teacher/classes', async (req) => teacherClasses(staff(req)));

  app.get('/api/teacher/classes/:id/roster', async (req) => {
    const u = staff(req);
    const { id } = req.params as any;
    await assertCanManageClass(u, id);
    const cls = await one<any>('SELECT * FROM classes WHERE id=$1', [id]);
    return { class: cls, students: await rosterRows(id) };
  });

  app.get('/api/teacher/classes/:id/heatmap', async (req) => {
    const u = staff(req);
    await assertCanManageClass(u, (req.params as any).id);
    return classHeatmap((req.params as any).id);
  });

  app.get('/api/teacher/classes/:id/assessments', async (req) => {
    const u = staff(req);
    const { id } = req.params as any;
    await assertCanManageClass(u, id);
    const rows = await q<any>(`SELECT a.id, a.student_id, u.display_name, a.finalized_at, a.status, a.gross_wpm, a.net_wpm, a.accuracy, a.errors, a.coverage, a.assessed_chars, a.interruptions, x.title, x.code
                                FROM attempts a JOIN users u ON u.id=a.student_id JOIN activities x ON x.id=a.activity_id
                               WHERE a.mode='assessment' AND a.status IN ('completed','invalidated') AND a.student_id IN (SELECT student_id FROM enrolments WHERE class_id=$1)
                               ORDER BY a.finalized_at DESC`, [id]);
    const responses = await q<any>(`SELECT r.id, r.student_id, u.display_name, r.status, r.word_count, r.char_count, r.duration_ms, r.submitted_at, r.prompt
                                     FROM original_responses r JOIN users u ON u.id=r.student_id WHERE r.student_id IN (SELECT student_id FROM enrolments WHERE class_id=$1) ORDER BY r.started_at DESC`, [id]);
    return { assessments: rows, responses };
  });

  app.get('/api/teacher/students/:id', async (req) => {
    const u = staff(req);
    const { id } = req.params as any;
    await assertCanViewStudent(u, id);
    const student = await one<any>('SELECT id, display_name, email, grade, last_login_at FROM users WHERE id=$1', [id]);
    const classes = await q<any>('SELECT c.id, c.name FROM enrolments e JOIN classes c ON c.id=e.class_id WHERE e.student_id=$1', [id]);
    const p = await studentProgress(id);
    const targets = await q<any>(`SELECT t.*, a.code AS activity_code, u.display_name AS set_by_name FROM student_targets t LEFT JOIN activities a ON a.id=t.activity_id JOIN users u ON u.id=t.set_by WHERE t.student_id=$1 ORDER BY t.created_at DESC`, [id]);
    const overrides = await q<any>(`SELECT o.*, a.code AS activity_code, u.display_name AS set_by_name FROM progress_overrides o JOIN activities a ON a.id=o.activity_id JOIN users u ON u.id=o.set_by WHERE o.student_id=$1 ORDER BY o.created_at DESC`, [id]);
    const grants = await q<any>(`SELECT g.*, u.display_name AS granted_by_name FROM access_grants g JOIN users u ON u.id=g.granted_by WHERE g.student_id=$1 AND g.revoked_at IS NULL`, [id]);
    const observations = await q<any>(`SELECT o.*, u.display_name AS teacher_name FROM teacher_observations o JOIN users u ON u.id=o.teacher_id WHERE o.student_id=$1 ORDER BY observed_on DESC`, [id]);
    const responses = await q<any>(`SELECT * FROM original_responses WHERE student_id=$1 ORDER BY started_at DESC`, [id]);
    await audit(u, 'student.view', 'user', id);
    return { student, classes, progress: { ...p, byId: undefined }, targets, overrides, grants, observations, responses, recommendations: await listRecommendations(id) };
  });

  app.post('/api/teacher/students/:id/observations', async (req) => {
    const u = staff(req);
    const { id } = req.params as any;
    await assertCanViewStudent(u, id);
    const sc = z.number().int().min(1).max(4).nullable().optional();
    const b = z.object({ observedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), posture: sc, handPosition: sc, fingerUsage: sc, gaze: sc, concentration: sc, perseverance: sc, notes: z.string().max(2000).default('') }).parse(req.body);
    await q(`INSERT INTO teacher_observations(student_id, teacher_id, observed_on, posture, hand_position, finger_usage, gaze, concentration, perseverance, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, u.id, b.observedOn, b.posture ?? null, b.handPosition ?? null, b.fingerUsage ?? null, b.gaze ?? null, b.concentration ?? null, b.perseverance ?? null, b.notes]);
    return { ok: true };
  });

  // Accommodations / individual targets (audited)
  app.post('/api/teacher/students/:id/targets', async (req) => {
    const u = staff(req);
    const { id } = req.params as any;
    await assertCanViewStudent(u, id);
    const b = z.object({ activityId: z.string().uuid().nullable().optional(), params: ruleParams, reason: z.string().min(3).max(500) }).parse(req.body);
    const row = await one<any>('INSERT INTO student_targets(student_id, activity_id, params, reason, set_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, b.activityId ?? null, b.params, b.reason, u.id]);
    await audit(u, 'target.set', 'user', id, { ...b, targetId: row.id });
    return { id: row.id };
  });
  app.delete('/api/teacher/targets/:id', async (req) => {
    const u = staff(req);
    const t = await one<any>('SELECT student_id FROM student_targets WHERE id=$1', [(req.params as any).id]);
    if (!t) throw new HttpError(404, 'Not found');
    await assertCanViewStudent(u, t.student_id);
    await q('UPDATE student_targets SET active=false WHERE id=$1', [(req.params as any).id]);
    await audit(u, 'target.remove', 'user', t.student_id, { targetId: (req.params as any).id });
    return { ok: true };
  });

  // Progress overrides (audited)
  app.post('/api/teacher/students/:id/overrides', async (req) => {
    const u = staff(req);
    const { id } = req.params as any;
    await assertCanViewStudent(u, id);
    const b = z.object({ activityId: z.string().uuid(), action: z.enum(['unlock', 'complete']), reason: z.string().min(3).max(500) }).parse(req.body);
    const row = await one<any>('INSERT INTO progress_overrides(student_id, activity_id, action, reason, set_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, b.activityId, b.action, b.reason, u.id]);
    await audit(u, `override.${b.action}`, 'user', id, { ...b, overrideId: row.id });
    return { id: row.id };
  });
  app.delete('/api/teacher/overrides/:id', async (req) => {
    const u = staff(req);
    const o = await one<any>('SELECT student_id FROM progress_overrides WHERE id=$1', [(req.params as any).id]);
    if (!o) throw new HttpError(404, 'Not found');
    await assertCanViewStudent(u, o.student_id);
    await q('UPDATE progress_overrides SET active=false WHERE id=$1', [(req.params as any).id]);
    await audit(u, 'override.remove', 'user', o.student_id, { overrideId: (req.params as any).id });
    return { ok: true };
  });

  // Access to Classes 14–16 and pathways (class or individual), independent of foundation locks
  app.get('/api/teacher/classes/:id/access', async (req) => {
    const u = staff(req);
    const { id } = req.params as any;
    await assertCanManageClass(u, id);
    const classGrants = await q<any>(`SELECT g.*, u.display_name AS granted_by_name FROM access_grants g JOIN users u ON u.id=g.granted_by WHERE g.class_id=$1 AND g.revoked_at IS NULL`, [id]);
    const studentGrants = await q<any>(`SELECT g.*, s.display_name AS student_name FROM access_grants g JOIN users s ON s.id=g.student_id WHERE g.revoked_at IS NULL AND g.student_id IN (SELECT student_id FROM enrolments WHERE class_id=$1)`, [id]);
    return { features: FEATURES, classGrants, studentGrants };
  });
  app.post('/api/teacher/access', async (req) => {
    const u = staff(req);
    const b = z.object({ feature: z.enum(['class14', 'class15', 'class16', 'maths', 'fluency']), classId: z.string().uuid().optional(), studentId: z.string().uuid().optional() }).refine((x) => !!x.classId !== !!x.studentId).parse(req.body);
    if (b.classId) await assertCanManageClass(u, b.classId); else await assertCanViewStudent(u, b.studentId!);
    const dup = await one(`SELECT id FROM access_grants WHERE feature=$1 AND revoked_at IS NULL AND ${b.classId ? 'class_id' : 'student_id'}=$2`, [b.feature, b.classId ?? b.studentId]);
    if (dup) return { id: (dup as any).id };
    const row = await one<any>('INSERT INTO access_grants(feature, class_id, student_id, granted_by) VALUES ($1,$2,$3,$4) RETURNING id', [b.feature, b.classId ?? null, b.studentId ?? null, u.id]);
    await audit(u, 'access.grant', b.classId ? 'class' : 'user', b.classId ?? b.studentId!, { feature: b.feature });
    return { id: row.id };
  });
  app.delete('/api/teacher/access/:id', async (req) => {
    const u = staff(req);
    const g = await one<any>('SELECT * FROM access_grants WHERE id=$1', [(req.params as any).id]);
    if (!g) throw new HttpError(404, 'Not found');
    if (g.class_id) await assertCanManageClass(u, g.class_id); else await assertCanViewStudent(u, g.student_id);
    await q('UPDATE access_grants SET revoked_at=now(), revoked_by=$2 WHERE id=$1', [g.id, u.id]);
    await audit(u, 'access.revoke', g.class_id ? 'class' : 'user', g.class_id ?? g.student_id, { feature: g.feature });
    return { ok: true };
  });

  app.get('/api/teacher/responses/:id', async (req) => {
    const u = staff(req);
    const r = await one<any>('SELECT r.*, u.display_name FROM original_responses r JOIN users u ON u.id=r.student_id WHERE r.id=$1', [(req.params as any).id]);
    if (!r) throw new HttpError(404, 'Not found');
    await assertCanViewStudent(u, r.student_id);
    await audit(u, 'response.view', 'response', r.id);
    return r;
  });
  app.put('/api/teacher/responses/:id/comment', async (req) => {
    const u = staff(req);
    const r = await one<any>('SELECT student_id FROM original_responses WHERE id=$1', [(req.params as any).id]);
    if (!r) throw new HttpError(404, 'Not found');
    await assertCanViewStudent(u, r.student_id);
    await q('UPDATE original_responses SET teacher_comment=$2 WHERE id=$1', [(req.params as any).id, z.object({ comment: z.string().max(3000) }).parse(req.body).comment]);
    return { ok: true };
  });

  // ---------------- Validation & generation previews ----------------
  async function permittedFor(scope: { unitCode?: string; studentId?: string; permitted?: string }, u: SessionUser): Promise<Set<string>> {
    if (scope.studentId) { await assertCanViewStudent(u, scope.studentId); return introducedSet(scope.studentId); }
    if (scope.unitCode) {
      const course = await getCourse();
      const unit = course.units.find((x) => x.code === scope.unitCode);
      if (!unit) throw new HttpError(400, 'Unknown lesson.');
      return new Set([...(unit.permitted ?? '')]);
    }
    if (scope.permitted) return new Set([...scope.permitted]);
    throw new HttpError(400, 'Choose which keys are allowed (a lesson or a student).');
  }

  app.post('/api/teacher/validate', async (req) => {
    const u = staff(req);
    const b = z.object({ text: z.string().max(20000), unitCode: z.string().optional(), studentId: z.string().uuid().optional() }).parse(req.body);
    const allowed = await permittedFor(b, u);
    const text = cleanImportedText(b.text);
    return { cleaned: text, ...validateText(text, allowed, { minLength: 20 }) };
  });

  app.post('/api/teacher/generate', async (req) => {
    const u = staff(req);
    const b = z.object({ targets: z.array(z.string().min(1).max(2)).min(1).max(8), unitCode: z.string().optional(), studentId: z.string().uuid().optional(), stage: z.enum(['patterns', 'words', 'mixed', 'sentences']).default('mixed'), length: z.number().int().min(40).max(400).default(100), seed: z.string().max(40).optional() }).parse(req.body);
    const allowed = await permittedFor(b, u);
    const bad = b.targets.filter((t) => !allowed.has(t));
    const d = generateDrill({ targets: b.targets.filter((t) => allowed.has(t)), allowed, seed: b.seed ?? String(Date.now()), stage: b.stage, length: b.length });
    return { ...d, excludedTargets: bad, validation: validateText(d.text, allowed) };
  });

  // ---------------- Assignments ----------------
  app.get('/api/teacher/assignments', async (req) => {
    const u = staff(req);
    const classId = (req.query as any).classId;
    if (classId) await assertCanManageClass(u, classId);
    const rows = await q<any>(
      `SELECT x.*, a.title AS activity_title, a.code AS activity_code, cu.display_name AS created_by_name,
              (SELECT count(*)::int FROM assignment_targets t WHERE t.assignment_id=x.id) AS targets,
              (SELECT count(*)::int FROM assignment_targets t WHERE t.assignment_id=x.id AND
                 (SELECT count(*) FROM attempts at WHERE at.student_id=t.student_id AND at.activity_id=x.activity_id AND at.status='completed' AND at.passed AND (at.context->>'assignmentId')=x.id::text) >= x.required_successes) AS completed
         FROM assignments x JOIN activities a ON a.id=x.activity_id JOIN users cu ON cu.id=x.created_by
        WHERE x.school_id=$1 AND NOT x.archived ${classId ? 'AND EXISTS (SELECT 1 FROM assignment_targets t WHERE t.assignment_id=x.id AND t.class_id=$2)' : u.role === 'teacher' ? 'AND x.created_by=$2' : ''}
        ORDER BY x.created_at DESC`, classId ? [u.schoolId, classId] : u.role === 'teacher' ? [u.schoolId, u.id] : [u.schoolId]);
    return rows;
  });

  app.get('/api/teacher/assignments/:id', async (req) => {
    const u = staff(req);
    const x = await one<any>('SELECT x.*, a.title AS activity_title FROM assignments x JOIN activities a ON a.id=x.activity_id WHERE x.id=$1 AND x.school_id=$2', [(req.params as any).id, u.schoolId]);
    if (!x) throw new HttpError(404, 'Not found');
    const text = await one<any>(`SELECT text FROM activity_texts WHERE activity_id=$1 AND status='published' ORDER BY version DESC LIMIT 1`, [x.activity_id]);
    const targets = await q<any>(`SELECT t.student_id, u.display_name,
              (SELECT count(*)::int FROM attempts a WHERE a.student_id=t.student_id AND a.activity_id=$2 AND a.status='completed' AND (a.context->>'assignmentId')=$1::text) AS attempts,
              (SELECT count(*)::int FROM attempts a WHERE a.student_id=t.student_id AND a.activity_id=$2 AND a.status='completed' AND a.passed AND (a.context->>'assignmentId')=$1::text) AS successes,
              (SELECT max(gross_wpm) FROM attempts a WHERE a.student_id=t.student_id AND a.activity_id=$2 AND a.status='completed' AND (a.context->>'assignmentId')=$1::text) AS best_wpm,
              (SELECT max(accuracy) FROM attempts a WHERE a.student_id=t.student_id AND a.activity_id=$2 AND a.status='completed' AND (a.context->>'assignmentId')=$1::text) AS best_acc
         FROM assignment_targets t JOIN users u ON u.id=t.student_id WHERE t.assignment_id=$1 ORDER BY u.display_name`, [x.id, x.activity_id]);
    const visible = [];
    for (const t of targets) { try { await assertCanViewStudent(u, t.student_id); visible.push(t); } catch { /* not this teacher's student */ } }
    return { assignment: x, text: text?.text ?? '', targets: visible };
  });

  app.post('/api/teacher/assignments', async (req) => {
    const u = staff(req);
    const b = z.object({
      title: z.string().min(2).max(120), instructions: z.string().max(1000).default(''),
      activityId: z.string().uuid().optional(), text: z.string().max(5000).optional(), unitCode: z.string().optional(),
      classIds: z.array(z.string().uuid()).default([]), studentIds: z.array(z.string().uuid()).default([]),
      dueAt: z.string().datetime().nullable().optional(), targetParams: ruleParams.nullable().optional(), requiredSuccesses: z.number().int().min(1).max(10).default(1),
    }).parse(req.body);
    if (!b.classIds.length && !b.studentIds.length) throw new HttpError(400, 'Choose at least one class or student.');
    for (const c of b.classIds) await assertCanManageClass(u, c);
    for (const s of b.studentIds) await assertCanViewStudent(u, s);
    return tx(async (c) => {
      let activityId = b.activityId;
      if (!activityId) {
        if (!b.text || !b.unitCode) throw new HttpError(400, 'Choose an existing activity or provide text and the lesson whose keys it may use.');
        const allowed = await permittedFor({ unitCode: b.unitCode }, u);
        const text = cleanImportedText(b.text);
        const v = validateText(text, allowed);
        if (!v.ok) throw new HttpError(422, v.issues.map((i) => i.message).join(' '));
        activityId = await createCustomActivity(c, { title: b.title, text, permitted: [...allowed].join(''), createdBy: u.id, generated: false });
      } else if (!(await getActivity(activityId))) throw new HttpError(404, 'Activity not found.');
      const x = await one<any>(`INSERT INTO assignments(school_id, title, instructions, activity_id, created_by, due_at, target_params, required_successes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [u.schoolId, b.title, b.instructions, activityId, u.id, b.dueAt ?? null, b.targetParams ?? null, b.requiredSuccesses], c);
      for (const cl of b.classIds) await q(`INSERT INTO assignment_targets(assignment_id, student_id, class_id) SELECT $1, student_id, $2 FROM enrolments WHERE class_id=$2 ON CONFLICT DO NOTHING`, [x.id, cl], c);
      for (const s of b.studentIds) await q(`INSERT INTO assignment_targets(assignment_id, student_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [x.id, s], c);
      await audit(u, 'assignment.create', 'assignment', x.id, { title: b.title, classIds: b.classIds, students: b.studentIds.length });
      return { id: x.id, activityId };
    });
  });

  app.patch('/api/teacher/assignments/:id', async (req) => {
    const u = staff(req);
    const b = z.object({ archived: z.boolean().optional(), title: z.string().min(2).max(120).optional(), dueAt: z.string().datetime().nullable().optional() }).parse(req.body);
    const x = await one<any>('SELECT created_by FROM assignments WHERE id=$1 AND school_id=$2', [(req.params as any).id, u.schoolId]);
    if (!x) throw new HttpError(404, 'Not found');
    if (u.role !== 'admin' && x.created_by !== u.id) throw new HttpError(403, 'Only the teacher who created it can change this assignment.');
    await q(`UPDATE assignments SET archived=coalesce($2, archived), title=coalesce($3, title), due_at=CASE WHEN $5 THEN $4::timestamptz ELSE due_at END WHERE id=$1`, [(req.params as any).id, b.archived ?? null, b.title ?? null, b.dueAt ?? null, b.dueAt !== undefined]);
    return { ok: true };
  });

  // ---------------- Recommendations (teacher view / control) ----------------
  app.get('/api/teacher/students/:id/recommendations', async (req) => {
    const u = staff(req);
    await assertCanViewStudent(u, (req.params as any).id);
    return listRecommendations((req.params as any).id);
  });
  app.post('/api/teacher/students/:id/recommendations/refresh', async (req) => {
    const u = staff(req);
    await assertCanViewStudent(u, (req.params as any).id);
    await refreshRecommendations((req.params as any).id);
    return { ok: true };
  });
  app.patch('/api/teacher/recommendations/:id', async (req) => {
    const u = staff(req);
    const r = await one<any>('SELECT student_id FROM recommendations WHERE id=$1', [(req.params as any).id]);
    if (!r) throw new HttpError(404, 'Not found');
    await assertCanViewStudent(u, r.student_id);
    const b = z.object({ title: z.string().min(2).max(160).optional(), reason: z.string().max(1000).optional(), priority: z.number().int().min(1).max(3).optional(), status: z.enum(['active', 'suppressed', 'dismissed']).optional() }).parse(req.body);
    await q(`UPDATE recommendations SET title=coalesce($2,title), reason=coalesce($3,reason), priority=coalesce($4,priority), status=coalesce($5,status),
               teacher_edited = teacher_edited OR $2 IS NOT NULL OR $3 IS NOT NULL OR $4 IS NOT NULL, updated_at=now(), closed_at=CASE WHEN $5 IN ('suppressed','dismissed') THEN now() ELSE closed_at END WHERE id=$1`,
      [(req.params as any).id, b.title ?? null, b.reason ?? null, b.priority ?? null, b.status ?? null]);
    await audit(u, 'recommendation.edit', 'recommendation', (req.params as any).id, b);
    return { ok: true };
  });

  // ---------------- Curriculum management (versioned) ----------------
  app.get('/api/teacher/curriculum', async (req) => {
    staff(req);
    const course = await getCourse();
    const acts = await q<any>(`SELECT a.id, a.code, a.kind, a.title, a.sort_order, a.published, a.guidance, a.rule_code, a.timed_seconds, a.unit_id,
                                      (SELECT max(version) FROM activity_texts t WHERE t.activity_id=a.id) AS latest_version,
                                      (SELECT max(version) FROM activity_texts t WHERE t.activity_id=a.id AND t.status='published') AS published_version,
                                      (SELECT text FROM activity_texts t WHERE t.activity_id=a.id AND t.status='published' ORDER BY version DESC LIMIT 1) AS text,
                                      (SELECT count(*)::int FROM activity_texts t WHERE t.activity_id=a.id AND t.status='draft') AS drafts
                                 FROM activities a JOIN units u ON u.id=a.unit_id WHERE u.course_id=$1 AND u.pathway <> 'custom' ORDER BY u.sort_order, a.sort_order`, [course.id]);
    const units = await q<any>(`SELECT * FROM units WHERE course_id=$1 AND pathway <> 'custom' ORDER BY sort_order`, [course.id]);
    return { units: units.map((un) => ({ ...un, activities: acts.filter((a) => a.unit_id === un.id) })) };
  });

  app.get('/api/teacher/activities/:id/versions', async (req) => {
    staff(req);
    const a = await getActivity((req.params as any).id);
    if (!a) throw new HttpError(404, 'Not found');
    const versions = await q<any>(`SELECT t.*, u.display_name AS created_by_name FROM activity_texts t LEFT JOIN users u ON u.id=t.created_by WHERE activity_id=$1 ORDER BY version DESC`, [a.id]);
    const course = await getCourse();
    const unit = course.units.find((x) => x.id === a.unit_id);
    const sourceIds = (await one<any>('SELECT source_reference_ids FROM units WHERE id=$1', [a.unit_id]))?.source_reference_ids ?? [];
    const sources = sourceIds.length ? await q<any>(`SELECT source_id, name, text FROM source_records WHERE language='en' AND source_id = ANY($1::text[])`, [sourceIds.map(String)]) : [];
    return { activity: a, versions, permitted: [...permittedSet(a)], newKeys: unit?.new_keys ?? [], sources };
  });

  app.post('/api/teacher/activities/:id/versions', async (req) => {
    const u = staff(req);
    const a = await getActivity((req.params as any).id);
    if (!a) throw new HttpError(404, 'Not found');
    const b = z.object({ text: z.string().min(1).max(20000), note: z.string().max(300).default('') }).parse(req.body);
    const text = cleanImportedText(b.text);
    const v = validateText(text, permittedSet(a));
    if (!v.ok) throw new HttpError(422, v.issues.map((i) => i.message).join(' '));
    const row = await one<any>(`INSERT INTO activity_texts(activity_id, version, text, status, note, created_by) VALUES ($1, (SELECT coalesce(max(version),0)+1 FROM activity_texts WHERE activity_id=$1), $2, 'draft', $3, $4) RETURNING id, version`, [a.id, text, b.note, u.id]);
    await audit(u, 'curriculum.draft', 'activity', a.id, { version: row.version });
    return { id: row.id, version: row.version, validation: v };
  });

  app.post('/api/teacher/activity-texts/:id/publish', async (req) => {
    const u = staff(req);
    const t = await one<any>('SELECT * FROM activity_texts WHERE id=$1', [(req.params as any).id]);
    if (!t) throw new HttpError(404, 'Not found');
    const a = await getActivity(t.activity_id);
    const v = validateText(t.text, permittedSet(a!));
    if (!v.ok) throw new HttpError(422, v.issues.map((i) => i.message).join(' '));
    await tx(async (c) => {
      await q(`UPDATE activity_texts SET status='retired' WHERE activity_id=$1 AND status='published'`, [t.activity_id], c);
      await q(`UPDATE activity_texts SET status='published', published_at=now() WHERE id=$1`, [t.id], c);
    });
    invalidateCourse();
    await audit(u, 'curriculum.publish', 'activity', t.activity_id, { version: t.version });
    return { ok: true };
  });

  app.patch('/api/teacher/activities/:id', async (req) => {
    const u = staff(req);
    const b = z.object({ title: z.string().min(1).max(120).optional(), published: z.boolean().optional(), guidance: z.enum(['full', 'optional', 'hidden-default', 'hidden']).optional() }).parse(req.body);
    await q(`UPDATE activities SET title=coalesce($2,title), published=coalesce($3,published), guidance=coalesce($4,guidance) WHERE id=$1`, [(req.params as any).id, b.title ?? null, b.published ?? null, b.guidance ?? null]);
    invalidateCourse();
    await audit(u, 'curriculum.update', 'activity', (req.params as any).id, b);
    return { ok: true };
  });

  app.post('/api/teacher/units/:id/reorder', async (req) => {
    const u = staff(req);
    const b = z.object({ activityIds: z.array(z.string().uuid()).min(1) }).parse(req.body);
    await tx(async (c) => {
      for (let i = 0; i < b.activityIds.length; i++) await q('UPDATE activities SET sort_order=$3 WHERE id=$1 AND unit_id=$2', [b.activityIds[i], (req.params as any).id, i + 1], c);
    });
    invalidateCourse();
    await audit(u, 'curriculum.reorder', 'unit', (req.params as any).id, b);
    return { ok: true };
  });

  /** Import a curriculum JSON (same schema as english_foundation_curriculum.json) as DRAFT versions for review. */
  app.post('/api/teacher/curriculum/import', async (req) => {
    const u = staff(req);
    const b = z.object({ lessons: z.array(z.object({ id: z.string(), new_keys: z.array(z.string()), activities: z.array(z.object({ type: z.string(), text: z.string() })) })) }).parse(req.body);
    const sets = cumulativeSets(b.lessons.map((l) => ({ code: l.id, newKeys: l.new_keys })));
    const results: any[] = [];
    for (const l of b.lessons) for (const a of l.activities) {
      const act = await one<any>('SELECT id FROM activities WHERE code=$1', [`${l.id}-${a.type}`]);
      const text = cleanImportedText(a.text);
      const v = validateText(text, sets.get(l.id)!);
      if (!act) { results.push({ code: `${l.id}-${a.type}`, status: 'skipped', message: 'No matching activity' }); continue; }
      if (!v.ok) { results.push({ code: `${l.id}-${a.type}`, status: 'invalid', message: v.issues.map((i) => i.message).join(' ') }); continue; }
      const cur = await one<any>(`SELECT text FROM activity_texts WHERE activity_id=$1 AND status='published' ORDER BY version DESC LIMIT 1`, [act.id]);
      if (cur?.text === text) { results.push({ code: `${l.id}-${a.type}`, status: 'unchanged' }); continue; }
      await q(`INSERT INTO activity_texts(activity_id, version, text, status, note, created_by) VALUES ($1,(SELECT coalesce(max(version),0)+1 FROM activity_texts WHERE activity_id=$1),$2,'draft','Imported JSON',$3)`, [act.id, text, u.id]);
      results.push({ code: `${l.id}-${a.type}`, status: 'draft' });
    }
    await audit(u, 'curriculum.import', 'course', 'en', { count: results.length });
    return { results };
  });

  app.get('/api/teacher/source-records', async (req) => {
    staff(req);
    return q<any>(`SELECT id, language, source_id, name, text, imported_from FROM source_records WHERE language=$1 ORDER BY id`, [(req.query as any).language ?? 'en']);
  });

  // ---------------- Export to Excel ----------------
  app.get('/api/teacher/classes/:id/export.xlsx', async (req, reply) => {
    const u = staff(req);
    const { id } = req.params as any;
    await assertCanManageClass(u, id);
    const cls = await one<any>('SELECT name FROM classes WHERE id=$1', [id]);
    const rows = await rosterRows(id);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'HomeRow';
    const ws = wb.addWorksheet('Class summary');
    ws.columns = [
      { header: 'Student', key: 'name', width: 28 }, { header: 'Current activity', key: 'current', width: 36 }, { header: 'Foundation %', key: 'pct', width: 13 },
      { header: 'Avg WPM (last 10)', key: 'wpm', width: 16 }, { header: 'Avg accuracy %', key: 'acc', width: 15 }, { header: 'Best WPM (95%+)', key: 'best', width: 15 },
      { header: 'Successful attempts', key: 'succ', width: 18 }, { header: 'Unsuccessful attempts', key: 'fail', width: 20 }, { header: 'Practice minutes', key: 'min', width: 16 },
      { header: 'Assessment WPM', key: 'awpm', width: 16 }, { header: 'Assessment accuracy %', key: 'aacc', width: 20 }, { header: 'Last practice', key: 'last', width: 20 },
      { header: 'Weak keys', key: 'weak', width: 20 }, { header: 'Support flags', key: 'support', width: 30 },
    ];
    const r1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);
    for (const r of rows) ws.addRow({ name: r.name, current: r.current?.title ?? (r.foundationComplete ? 'Foundation complete' : ''), pct: r.foundationPercent, wpm: r1(r.avgWpm), acc: r1(r.avgAccuracy), best: r1(r.bestWpm), succ: r.successes, fail: r.failed, min: r.minutes, awpm: r1(r.assessment?.wpm ?? null), aacc: r1(r.assessment?.accuracy ?? null), last: r.lastAt ? new Date(r.lastAt) : null, weak: r.weak.join(' '), support: r.support.join('; ') });
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    const ws2 = wb.addWorksheet('Attempts');
    ws2.columns = [{ header: 'Student', key: 's', width: 26 }, { header: 'Date', key: 'd', width: 20 }, { header: 'Activity', key: 'a', width: 34 }, { header: 'Mode', key: 'm', width: 12 }, { header: 'Status', key: 'st', width: 12 }, { header: 'Gross WPM', key: 'w', width: 11 }, { header: 'Correct-char WPM', key: 'n', width: 16 }, { header: 'Accuracy %', key: 'ac', width: 11 }, { header: 'Errors', key: 'e', width: 8 }, { header: 'Passed', key: 'p', width: 8 }];
    const at = await q<any>(`SELECT u.display_name, a.finalized_at, un.title || ' · ' || x.title AS activity, a.mode, a.status, a.gross_wpm, a.net_wpm, a.accuracy, a.errors, a.passed
                              FROM attempts a JOIN users u ON u.id=a.student_id JOIN activities x ON x.id=a.activity_id JOIN units un ON un.id=x.unit_id
                             WHERE a.student_id IN (SELECT student_id FROM enrolments WHERE class_id=$1) AND a.status IN ('completed','invalidated') ORDER BY u.display_name, a.finalized_at`, [id]);
    for (const r of at) ws2.addRow({ s: r.display_name, d: r.finalized_at, a: r.activity, m: r.mode, st: r.status, w: r1(r.gross_wpm), n: r1(r.net_wpm), ac: r1(r.accuracy), e: r.errors, p: r.passed == null ? '' : r.passed ? 'Yes' : 'No' });
    ws2.getRow(1).font = { bold: true };
    await audit(u, 'export.class', 'class', id);
    const buf = await wb.xlsx.writeBuffer();
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('Content-Disposition', `attachment; filename="${(cls?.name ?? 'class').replace(/[^\w\- ]/g, '')} typing progress.xlsx"`);
    return reply.send(Buffer.from(buf as ArrayBuffer));
  });

  app.get('/api/teacher/students/:id/report', async (req) => {
    const u = staff(req);
    await assertCanViewStudent(u, (req.params as any).id);
    return buildReport((req.params as any).id);
  });
  void normaliseText;
}
