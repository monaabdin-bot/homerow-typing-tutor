/**
 * Individual typing proficiency report.
 * Keeps independent ASSESSMENT results distinct from DRILL (practice) averages, labels
 * the baseline honestly, and lists missing data explicitly instead of inventing it.
 * Weaknesses are reported only where evidence is sufficient. Physical behaviour
 * (posture, fingers, gaze) comes only from teacher observations.
 */
import { classifyLevel, DEFAULT_ANALYTICS, describeChar } from '@homerow/core';
import { q, one } from '../db/pool.js';
import { studentProgress } from './progress.js';
import { studentHeatmap } from './stats.js';
import { listRecommendations } from './recommendations.js';
import { ACHIEVEMENTS } from './achievements.js';

const r1 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);

export async function buildReport(studentId: string) {
  const student = await one<any>(`SELECT u.id, u.display_name, u.grade, s.timezone, s.settings FROM users u JOIN schools s ON s.id=u.school_id WHERE u.id=$1`, [studentId]);
  const levelsCfg = student?.settings?.levels;
  const assessments = await q<any>(
    `SELECT a.id, a.finalized_at, a.gross_wpm, a.net_wpm, a.accuracy, a.errors, a.assessed_chars, a.coverage, a.elapsed_ms, a.status, a.interruptions,
            x.code, x.title, x.form
       FROM attempts a JOIN activities x ON x.id=a.activity_id
      WHERE a.student_id=$1 AND a.mode='assessment' AND a.status IN ('completed','invalidated') ORDER BY a.finalized_at`, [studentId]);
  const valid = assessments.filter((a) => a.status === 'completed');
  const transcription = valid.filter((a) => a.code.startsWith('C14'));
  const latest = (transcription.length ? transcription : valid).at(-1) ?? null;
  const level = classifyLevel(latest ? { wpm: latest.gross_wpm, accuracy: latest.accuracy } : null, levelsCfg ? { levels: levelsCfg } : {});

  const practice = await q<any>(
    `SELECT a.finalized_at, a.gross_wpm, a.net_wpm, a.accuracy, a.errors, a.elapsed_ms, a.passed, x.code, u.pathway
       FROM attempts a JOIN activities x ON x.id=a.activity_id JOIN units u ON u.id=x.unit_id
      WHERE a.student_id=$1 AND a.mode='practice' AND a.status='completed' ORDER BY a.finalized_at`, [studentId]);
  const timeRow = await one<{ ms: number }>(`SELECT coalesce(sum(elapsed_ms),0)::bigint AS ms FROM attempts WHERE student_id=$1 AND status IN ('completed','invalidated','abandoned') AND elapsed_ms IS NOT NULL`, [studentId]);
  const avg = (arr: any[], k: string) => (arr.length ? arr.reduce((s, a) => s + a[k], 0) / arr.length : null);
  const recentPractice = practice.slice(-10);

  // Baseline: an equivalent earlier assessment if available, otherwise initial practice (labelled as such).
  let baseline: any = null;
  if (transcription.length >= 2) baseline = { kind: 'assessment', label: `Earlier independent assessment (${transcription[0].title})`, date: transcription[0].finalized_at, wpm: r1(transcription[0].gross_wpm), accuracy: r1(transcription[0].accuracy) };
  else if (practice.length >= 3) {
    const first = practice.slice(0, 3);
    baseline = { kind: 'initial-practice', label: 'Initial practice measurements (first 3 completed drills, not a standardised pre-test)', date: first[0].finalized_at, wpm: r1(avg(first, 'gross_wpm')), accuracy: r1(avg(first, 'accuracy')) };
  }

  const progress = await studentProgress(studentId);
  const heat = await studentHeatmap(studentId);
  const sufficientKeys = heat.keys.filter((k) => k.stat?.sufficient && k.introduced);
  const weakKeys = sufficientKeys.filter((k) => (k.stat!.accuracy ?? 100) < DEFAULT_ANALYTICS.greenAt).sort((a, b) => a.stat!.accuracy! - b.stat!.accuracy!).slice(0, 8);
  const strongKeys = sufficientKeys.filter((k) => (k.stat!.accuracy ?? 0) >= 98).sort((a, b) => b.stat!.opportunities - a.stat!.opportunities).slice(0, 8);
  const confusions = sufficientKeys.flatMap((k) => k.stat!.confusions.map((c) => ({ expected: k.char, actual: c.actual, count: c.count })))
    .filter((c) => c.count >= 3).sort((a, b) => b.count - a.count).slice(0, 6);
  const groups = heat.groups.map((g) => ({ id: g.id, label: g.label, kind: g.kind, accuracy: g.sufficient ? r1(g.accuracy) : null, opportunities: g.opportunities, sufficient: g.sufficient }));

  // Weekly trend (school timezone)
  const trend = await q<any>(
    `SELECT to_char(date_trunc('week', finalized_at AT TIME ZONE $2), 'YYYY-MM-DD') AS week, avg(gross_wpm) AS wpm, avg(accuracy) AS acc, count(*)::int AS n
       FROM attempts WHERE student_id=$1 AND status='completed' AND mode='practice' GROUP BY 1 ORDER BY 1`, [studentId, student?.timezone ?? 'Asia/Amman']);

  // Sustained performance: accuracy in first vs second half of long assessments
  let sustained: any = null;
  if (latest && latest.assessed_chars >= 200) {
    const ks = await q<any>(`SELECT correct FROM attempt_keystrokes WHERE attempt_id=$1 ORDER BY idx`, [latest.id]);
    const half = Math.floor(ks.length / 2);
    const acc = (arr: any[]) => (arr.length ? (arr.filter((k) => k.correct).length / arr.length) * 100 : null);
    sustained = { firstHalfAccuracy: r1(acc(ks.slice(0, half))), secondHalfAccuracy: r1(acc(ks.slice(half))) };
  }

  const observations = await q<any>(`SELECT o.*, u.display_name AS teacher_name FROM teacher_observations o JOIN users u ON u.id=o.teacher_id WHERE o.student_id=$1 ORDER BY observed_on DESC LIMIT 10`, [studentId]);
  const responses = await q<any>(`SELECT id, prompt, word_count, char_count, duration_ms, submitted_at, status FROM original_responses WHERE student_id=$1 ORDER BY started_at DESC LIMIT 5`, [studentId]);
  const recs = (await listRecommendations(studentId)).filter((r) => r.status === 'active');
  const achievements = await q<any>(`SELECT code, earned_at FROM achievements WHERE student_id=$1 ORDER BY earned_at`, [studentId]);
  const snapshots = await q<any>(`SELECT id, reason, created_at FROM report_snapshots WHERE student_id=$1 ORDER BY created_at DESC LIMIT 20`, [studentId]);

  const missing: string[] = [];
  if (!latest) missing.push('No valid independent assessment yet (Class 14). Proficiency level shows "Not Yet Assessed".');
  if (!baseline) missing.push('Not enough early data for a baseline comparison.');
  if (!practice.length) missing.push('No completed practice attempts yet.');
  if (!sufficientKeys.length) missing.push(`Key-level analysis needs at least ${DEFAULT_ANALYTICS.minOpportunities} opportunities per key across ${DEFAULT_ANALYTICS.minAttempts} attempts.`);
  if (!observations.length) missing.push('No teacher observations recorded (posture, hand position, finger use, gaze, concentration, perseverance).');
  if (!responses.some((r) => r.status === 'submitted')) missing.push('No original-response simulation submitted yet.');

  const foundationUnits = [...new Set(progress.activities.filter((a) => a.pathway === 'foundation').map((a) => a.unitCode))];
  return {
    generatedAt: new Date().toISOString(),
    student: { id: student?.id, name: student?.display_name, grade: student?.grade },
    assessment: latest ? { date: latest.finalized_at, title: latest.title, wpm: r1(latest.gross_wpm), correctWpm: r1(latest.net_wpm), accuracy: r1(latest.accuracy), errors: latest.errors, coverage: r1(latest.coverage * 100), charsTyped: latest.assessed_chars } : null,
    assessments: assessments.map((a) => ({ date: a.finalized_at, title: a.title, wpm: r1(a.gross_wpm), accuracy: r1(a.accuracy), coverage: r1(a.coverage * 100), status: a.status, interrupted: a.status === 'invalidated' })),
    level,
    baseline,
    practice: {
      attempts: practice.length,
      successful: practice.filter((p) => p.passed).length,
      unsuccessful: practice.filter((p) => p.passed === false).length,
      averageWpm: r1(avg(recentPractice, 'gross_wpm')), averageAccuracy: r1(avg(recentPractice, 'accuracy')),
      averageWindow: recentPractice.length,
      bestWpm: r1(practice.filter((p) => p.accuracy >= 95).reduce((m, p) => Math.max(m, p.gross_wpm), 0) || null),
      bestAccuracy: r1(practice.reduce((m, p) => Math.max(m, p.accuracy), 0) || null),
      totalActiveMinutes: Math.round(Number(timeRow?.ms ?? 0) / 60000),
    },
    curriculum: {
      percent: progress.foundationPercent, done: progress.foundationDone, total: progress.foundationTotal,
      completedLessons: foundationUnits.filter((u) => progress.activities.filter((a) => a.unitCode === u).every((a) => a.completed)),
      incompleteLessons: foundationUnits.filter((u) => !progress.activities.filter((a) => a.unitCode === u).every((a) => a.completed)),
      current: progress.current ? `${progress.current.unitTitle} · ${progress.current.title}` : null,
    },
    keys: {
      weak: weakKeys.map((k) => ({ char: k.char, label: describeChar(k.char), accuracy: r1(k.stat!.accuracy), opportunities: k.stat!.opportunities, errors: k.stat!.incorrect, latency: k.stat!.meanLatencyMs ? Math.round(k.stat!.meanLatencyMs) : null })),
      strong: strongKeys.map((k) => ({ char: k.char, label: describeChar(k.char), accuracy: r1(k.stat!.accuracy), opportunities: k.stat!.opportunities })),
      confusions: confusions.map((c) => ({ ...c, expectedLabel: describeChar(c.expected), actualLabel: describeChar(c.actual) })),
      groups,
    },
    sustained,
    trend: trend.map((t) => ({ week: t.week, wpm: r1(t.wpm), accuracy: r1(t.acc), attempts: t.n })),
    observations: observations.map((o) => ({ date: o.observed_on, teacher: o.teacher_name, posture: o.posture, handPosition: o.hand_position, fingerUsage: o.finger_usage, gaze: o.gaze, concentration: o.concentration, perseverance: o.perseverance, notes: o.notes })),
    responses: responses.map((r) => ({ id: r.id, words: r.word_count, chars: r.char_count, minutes: r.duration_ms ? r1(r.duration_ms / 60000) : null, wordsPerMinute: r.duration_ms && r.word_count ? r1(r.word_count / (r.duration_ms / 60000)) : null, submittedAt: r.submitted_at, status: r.status })),
    nextSteps: {
      goal: level.nextGoal,
      practicePlan: 'Practise 10–15 minutes, three times a week, with a physical keyboard. Accuracy first, then speed.',
      recommendations: recs.slice(0, 5).map((r) => ({ id: r.id, title: r.title, reason: r.reason, activityIds: r.activity_ids })),
      current: progress.current ? { activityId: progress.current.activityId, title: `${progress.current.unitTitle} · ${progress.current.title}` } : null,
    },
    achievements: achievements.map((a) => ({ ...ACHIEVEMENTS[a.code], code: a.code, earnedAt: a.earned_at })),
    snapshots,
    missing,
  };
}

export async function saveSnapshot(studentId: string, reason: string, createdBy: string | null) {
  const data = await buildReport(studentId);
  const row = await one<{ id: string }>('INSERT INTO report_snapshots(student_id, created_by, reason, data) VALUES ($1,$2,$3,$4) RETURNING id', [studentId, createdBy, reason, data]);
  return row!.id;
}
