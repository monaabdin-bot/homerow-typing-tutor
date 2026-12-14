import {
  computeCharStats, heatBand, buildGroups, groupStat, DEFAULT_ANALYTICS, charInfo, fingerLabel,
  type CharEvent, type CharStat, type AnalyticsConfig,
} from '@homerow/core';
import { q, type Db, pool } from '../db/pool.js';
import { getCourse } from './course.js';
import { introducedSet } from './progress.js';

/** Character events from completed structured attempts (practice + assessments). */
export async function charEvents(studentId: string, opts: { sinceDays?: number } = {}, db: Db = pool): Promise<CharEvent[]> {
  const rows = await q<any>(
    `SELECT k.expected, k.actual, k.correct, k.latency_ms, a.seq
       FROM (SELECT id, row_number() OVER (ORDER BY finalized_at) AS seq FROM attempts
              WHERE student_id=$1 AND status='completed' ${opts.sinceDays ? `AND finalized_at > now() - ($2 || ' days')::interval` : ''}) a
       JOIN attempt_keystrokes k ON k.attempt_id = a.id`,
    opts.sinceDays ? [studentId, String(opts.sinceDays)] : [studentId], db);
  return rows.map((r) => ({ attemptSeq: Number(r.seq), expected: r.expected, actual: r.actual, correct: r.correct, latencyMs: r.latency_ms }));
}

export interface HeatKey { char: string; band: string; introduced: boolean; stat: CharStat | null; finger: string | null; needsShift: boolean; }

export async function studentHeatmap(studentId: string, cfg: AnalyticsConfig = DEFAULT_ANALYTICS) {
  const course = await getCourse();
  const [events, introduced] = await Promise.all([charEvents(studentId), introducedSet(studentId)]);
  const stats = computeCharStats(events, cfg);
  const keys: HeatKey[] = [];
  const universe = new Set<string>([...introduced, ...stats.keys()]);
  for (const ch of universe) {
    const s = stats.get(ch) ?? null;
    const info = charInfo(course.layout, ch);
    keys.push({ char: ch, band: heatBand(s ?? undefined, introduced.has(ch), cfg), introduced: introduced.has(ch), stat: s, finger: info ? fingerLabel(info.finger) : null, needsShift: info?.needsShift ?? false });
  }
  const groups = buildGroups(course.layout, [...universe].filter((c) => introduced.has(c))).map((g) => ({ ...g, ...groupStat(stats, g.chars, cfg) }));
  return { keys, groups, config: cfg, introduced: [...introduced], totalEvents: events.length, stats };
}

/**
 * Class aggregate heatmap. To avoid over-weighting one prolific student, each key's
 * accuracy is the MEAN OF STUDENT ACCURACIES (one vote per student with sufficient
 * evidence for that key), not the pooled keystroke accuracy. Both are returned.
 */
export async function classHeatmap(classId: string, cfg: AnalyticsConfig = DEFAULT_ANALYTICS) {
  const students = await q<{ student_id: string }>('SELECT student_id FROM enrolments WHERE class_id=$1', [classId]);
  const perChar = new Map<string, { accs: number[]; opp: number; correct: number; studentsIntroduced: number }>();
  for (const s of students) {
    const [events, introduced] = await Promise.all([charEvents(s.student_id), introducedSet(s.student_id)]);
    const stats = computeCharStats(events, cfg);
    for (const ch of introduced) {
      const e = perChar.get(ch) ?? { accs: [], opp: 0, correct: 0, studentsIntroduced: 0 };
      e.studentsIntroduced++;
      const st = stats.get(ch);
      if (st) { e.opp += st.opportunities; e.correct += st.correct; if (st.sufficient && st.accuracy != null) e.accs.push(st.accuracy); }
      perChar.set(ch, e);
    }
  }
  const keys = [...perChar.entries()].map(([ch, e]) => {
    const meanAcc = e.accs.length ? e.accs.reduce((a, b) => a + b, 0) / e.accs.length : null;
    const sufficient = e.accs.length >= Math.max(1, Math.ceil(students.length * 0.25));
    return {
      char: ch, introduced: true, studentsWithEvidence: e.accs.length, studentsIntroduced: e.studentsIntroduced,
      meanStudentAccuracy: meanAcc, pooledAccuracy: e.opp ? (e.correct / e.opp) * 100 : null, opportunities: e.opp,
      band: heatBand({ accuracy: meanAcc, sufficient }, true, cfg),
    };
  });
  return { keys, students: students.length, method: 'Mean of per-student accuracies; a key is coloured when at least a quarter of the class has sufficient evidence for it.' };
}
