/**
 * Mastery progression (server-authoritative).
 *  Foundation & maths: Lesson → 3 successes → Practice 1 → 3 successes → Practice 2 → 3 successes → next lesson.
 *  Successes are cumulative, not consecutive; failures never reset them. No calendar unlocks.
 *  Classes 14–16: teacher-controlled access grants, independent of foundation progress.
 *  Fluency & supplementary (Advance My Typing): open once the foundation is complete or the teacher grants access.
 *  Maths pathway: open when the teacher grants 'maths' or 'class16' access; never a prerequisite for fluency.
 *  Custom / generated exercises never unlock anything else.
 */
import { applyAccommodation, type MasteryRule } from '@homerow/core';
import { q, one, type Db, pool } from '../db/pool.js';
import { getCourse, type ActivityRow, type Course } from './course.js';
import { HttpError } from '../auth/session.js';

export type Feature = 'class14' | 'class15' | 'class16' | 'maths' | 'fluency';
export const FEATURES: Feature[] = ['class14', 'class15', 'class16', 'maths', 'fluency'];

export async function grantedFeatures(studentId: string, db: Db = pool): Promise<Set<Feature>> {
  const rows = await q<{ feature: Feature }>(
    `SELECT DISTINCT g.feature FROM access_grants g
      WHERE g.revoked_at IS NULL AND (g.student_id=$1 OR g.class_id IN (SELECT class_id FROM enrolments WHERE student_id=$1))`, [studentId], db);
  return new Set(rows.map((r) => r.feature));
}

export interface ActivityProgress {
  activityId: string; code: string; title: string; kind: string; unitCode: string; unitTitle: string; pathway: string;
  successes: number; required: number; attempts: number; failed: number; abandoned: number;
  bestWpm: number | null; bestAccuracy: number | null; lastAt: string | null;
  completed: boolean; unlocked: boolean; status: 'locked' | 'available' | 'current' | 'completed';
  overridden: boolean; rule: MasteryRule;
}

interface AttemptAgg { activity_id: string; successes: number; attempts: number; failed: number; abandoned: number; best_wpm: number | null; best_acc: number | null; last_at: string | null; }

export async function effectiveRule(course: Course, a: ActivityRow, studentId: string, db: Db = pool): Promise<{ ruleId: string | null; rule: MasteryRule & Record<string, unknown> }> {
  const base = course.rules.get(a.rule_code) ?? course.rules.get('foundation')!;
  if (a.rule_code !== 'foundation' && a.rule_code !== 'fluency') return { ruleId: base.id, rule: base.params };
  const targets = await q<{ activity_id: string | null; params: Partial<MasteryRule> }>(
    `SELECT activity_id, params FROM student_targets WHERE student_id=$1 AND active AND (activity_id IS NULL OR activity_id=$2) ORDER BY activity_id NULLS FIRST, created_at`, [studentId, a.id], db);
  let rule = { ...base.params };
  for (const t of targets) rule = applyAccommodation(rule, t.params) as any;
  return { ruleId: base.id, rule };
}

export async function studentProgress(studentId: string, db: Db = pool) {
  const course = await getCourse();
  const aggs = await q<AttemptAgg>(
    `SELECT activity_id,
            count(*) FILTER (WHERE status='completed' AND passed) ::int AS successes,
            count(*) FILTER (WHERE status IN ('completed','invalidated'))::int AS attempts,
            count(*) FILTER (WHERE status='completed' AND passed = false)::int AS failed,
            count(*) FILTER (WHERE status='abandoned')::int AS abandoned,
            max(gross_wpm) FILTER (WHERE status='completed') AS best_wpm,
            max(accuracy) FILTER (WHERE status='completed') AS best_acc,
            max(finalized_at) AS last_at
       FROM attempts WHERE student_id=$1 AND mode='practice' GROUP BY activity_id`, [studentId], db);
  const aggMap = new Map(aggs.map((a) => [a.activity_id, a]));
  const overrides = await q<{ activity_id: string; action: string }>(`SELECT activity_id, action FROM progress_overrides WHERE student_id=$1 AND active`, [studentId], db);
  const unlockOv = new Set(overrides.filter((o) => o.action === 'unlock').map((o) => o.activity_id));
  const completeOv = new Set(overrides.filter((o) => o.action === 'complete').map((o) => o.activity_id));
  const targets = await q<{ activity_id: string | null; params: Partial<MasteryRule> }>(`SELECT activity_id, params FROM student_targets WHERE student_id=$1 AND active ORDER BY activity_id NULLS FIRST, created_at`, [studentId], db);
  const features = await grantedFeatures(studentId, db);

  const list: ActivityProgress[] = [];
  const byPathway = new Map<string, ActivityProgress[]>();
  for (const a of course.activities) {
    const base = (course.rules.get(a.rule_code) ?? course.rules.get('foundation')!).params;
    let rule = { ...base } as MasteryRule;
    if (a.rule_code === 'foundation' || a.rule_code === 'fluency') for (const t of targets) if (!t.activity_id || t.activity_id === a.id) rule = applyAccommodation(rule, t.params);
    const g = aggMap.get(a.id);
    const successes = g?.successes ?? 0;
    const completed = successes >= rule.requiredSuccesses || completeOv.has(a.id);
    const p: ActivityProgress = {
      activityId: a.id, code: a.code, title: a.title, kind: a.kind, unitCode: a.unit_code, unitTitle: a.unit_title, pathway: a.pathway,
      successes, required: rule.requiredSuccesses, attempts: g?.attempts ?? 0, failed: g?.failed ?? 0, abandoned: g?.abandoned ?? 0,
      bestWpm: g?.best_wpm ?? null, bestAccuracy: g?.best_acc ?? null, lastAt: g?.last_at ?? null,
      completed, unlocked: false, status: 'locked', overridden: unlockOv.has(a.id) || completeOv.has(a.id), rule,
    };
    list.push(p);
    const arr = byPathway.get(a.pathway) ?? [];
    arr.push(p);
    byPathway.set(a.pathway, arr);
  }
  const foundation = byPathway.get('foundation') ?? [];
  const foundationComplete = foundation.length > 0 && foundation.every((p) => p.completed);

  // Sequential pathways
  const sequential = (arr: ActivityProgress[], open: boolean) => {
    let prevDone = true;
    let currentSet = false;
    for (const p of arr) {
      p.unlocked = open && (prevDone || unlockOv.has(p.activityId) || p.completed);
      if (p.completed) p.status = 'completed';
      else if (p.unlocked && !currentSet) { p.status = 'current'; currentSet = true; }
      else p.status = p.unlocked ? 'available' : 'locked';
      prevDone = p.completed;
    }
  };
  sequential(foundation, true);
  // Learning-path order (teacher's rule, Dec 2026):
  //  1. Touch-Typing Essentials: open from the start.
  //  2. Fluency & Exam Readiness (Classes 14–15): opens when all foundation activities are complete.
  //  3. Numbers & Mathematics (Class 16, M1–M5): opens when BOTH the Class 14 assessment and the
  //     Class 15 paragraph assessment are passed (>= 95% accuracy and >= 15 gross WPM, valid attempt).
  // A teacher may still open a stage early for an individual student or class (audited access grant).
  const exam = await examStatus(studentId, db);
  const examOpen = foundationComplete;
  const mathsOpen = exam.c14Passed && exam.c15Passed;
  sequential(byPathway.get('maths') ?? [], mathsOpen || features.has('maths') || features.has('class16'));
  const openAll = (arr: ActivityProgress[] | undefined, open: boolean) => {
    for (const p of arr ?? []) { p.unlocked = open; p.status = p.completed ? 'completed' : open ? 'available' : 'locked'; }
  };
  openAll(byPathway.get('class14'), examOpen || features.has('class14'));
  openAll(byPathway.get('class15'), examOpen || features.has('class15'));
  openAll(byPathway.get('class16'), mathsOpen || features.has('class16'));
  const fluencyOpen = foundationComplete || features.has('fluency');
  openAll(byPathway.get('fluency'), fluencyOpen);
  openAll(byPathway.get('supplementary'), fluencyOpen);

  const current = foundation.find((p) => p.status === 'current') ?? null;
  const foundationDone = foundation.filter((p) => p.completed).length;
  return {
    activities: list,
    byId: new Map(list.map((p) => [p.activityId, p])),
    features: [...features],
    foundationComplete,
    foundationPercent: foundation.length ? Math.round((foundationDone / foundation.length) * 100) : 0,
    foundationDone, foundationTotal: foundation.length,
    current,
    fluencyOpen,
    mathsOpen: mathsOpen || features.has('maths') || features.has('class16'),
    examOpen: examOpen || features.has('class14') || features.has('class15'),
    exam,
  };
}

/** Best valid assessment results for Class 14 (independent assessment) and Class 15 (paragraph transcription). */
export async function examStatus(studentId: string, db: Db = pool) {
  const rows = await q<{ code: string; passed: boolean; accuracy: number; gross_wpm: number }>(
    `SELECT x.code, a.passed, a.accuracy, a.gross_wpm FROM attempts a JOIN activities x ON x.id=a.activity_id
      WHERE a.student_id=$1 AND a.mode='assessment' AND a.status='completed'`, [studentId], db);
  const best = (prefix: string) => rows.filter((r) => r.code.startsWith(prefix)).sort((a, b) => Number(b.passed) - Number(a.passed) || b.gross_wpm - a.gross_wpm)[0] ?? null;
  const c14 = best('C14-'), c15 = best('C15-P');
  return {
    c14Passed: !!c14?.passed, c15Passed: !!c15?.passed,
    c14: c14 ? { accuracy: c14.accuracy, wpm: c14.gross_wpm, passed: c14.passed } : null,
    c15: c15 ? { accuracy: c15.accuracy, wpm: c15.gross_wpm, passed: c15.passed } : null,
  };
}

/** Can this student start this activity? Throws HttpError if not. */
export async function assertCanStart(studentId: string, a: ActivityRow, db: Db = pool) {
  if (a.pathway === 'custom') {
    const assigned = await one(`SELECT 1 FROM assignments x JOIN assignment_targets t ON t.assignment_id=x.id WHERE x.activity_id=$1 AND t.student_id=$2 AND NOT x.archived`, [a.id, studentId], db);
    const rec = await one(`SELECT 1 FROM recommendations WHERE student_id=$1 AND activity_ids ? $2 AND status IN ('active','completed')`, [studentId, a.id], db);
    if (!assigned && !rec) throw new HttpError(403, 'This exercise has not been assigned to you.');
    return;
  }
  if (!a.published) throw new HttpError(403, 'This activity is not available.');
  const p = await studentProgress(studentId, db);
  const ap = p.byId.get(a.id);
  if (!ap || !ap.unlocked) throw new HttpError(403, 'This activity is locked. Complete the previous activity first, or ask your teacher.');
}

/** The next activity in the same sequential pathway (for "Next" button). */
export function nextInPathway(course: Course, activityId: string): ActivityRow | null {
  const a = course.byId.get(activityId);
  if (!a) return null;
  const arr = course.activities.filter((x) => x.pathway === a.pathway);
  const i = arr.findIndex((x) => x.id === activityId);
  return arr[i + 1] ?? null;
}

/** Characters the student has been introduced to (for heatmap grey-out and drill generation). */
export async function introducedSet(studentId: string, db: Db = pool): Promise<Set<string>> {
  const course = await getCourse();
  const p = await studentProgress(studentId, db);
  const set = new Set<string>();
  for (const pathway of ['foundation', 'maths', 'supplementary']) {
    const reached = p.activities.filter((x) => x.pathway === pathway && (x.unlocked || x.attempts > 0));
    for (const r of reached) {
      const a = course.byId.get(r.activityId)!;
      for (const c of a.unit_permitted ?? '') set.add(c);
    }
  }
  // Class 16 demonstration and assigned work introduce characters only once attempted
  const extra = await q<{ reference_text: string }>(`SELECT DISTINCT a.reference_text FROM attempts a JOIN activities x ON x.id=a.activity_id JOIN units u ON u.id=x.unit_id WHERE a.student_id=$1 AND u.pathway IN ('class16') AND a.status='completed'`, [studentId], db);
  for (const e of extra) for (const c of e.reference_text) set.add(c);
  return set;
}
