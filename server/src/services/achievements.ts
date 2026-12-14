/** Personal achievements only — no public leaderboards, no speed-only competition. */
import { q, pool, type Db } from '../db/pool.js';
import { studentProgress } from './progress.js';

export const ACHIEVEMENTS: Record<string, { title: string; description: string; icon: string }> = {
  'first-success': { title: 'First success', description: 'Met every target in an activity for the first time.', icon: 'spark' },
  'home-row': { title: 'Home row secure', description: 'Completed Lessons 1–3: the whole home row.', icon: 'home' },
  'top-row': { title: 'Top row reached', description: 'Completed Lessons 4–7: the top row.', icon: 'arrow-up' },
  'alphabet': { title: 'Full alphabet', description: 'Completed Lesson 10: all 26 letters by touch.', icon: 'abc' },
  'foundations': { title: 'Foundations complete', description: 'Completed all 13 foundation lessons.', icon: 'trophy' },
  'perfect': { title: 'Flawless', description: 'Completed an activity with 100% accuracy.', icon: 'target' },
  'steady-5': { title: 'Steady hands', description: 'Five completed attempts in a row at 95% accuracy or better.', icon: 'wave' },
  'consistent-10': { title: 'Consistency', description: 'Ten successful attempts in total.', icon: 'stack' },
  'streak-3': { title: '3-day streak', description: 'Practised on three days in a row.', icon: 'flame' },
  'streak-7': { title: '7-day streak', description: 'Practised on seven days in a row.', icon: 'flame' },
  'improver-5': { title: 'Clear improvement', description: 'Speed improved by 5 WPM over your first attempts, at 95%+ accuracy.', icon: 'chart' },
  'wpm-20': { title: '20 WPM milestone', description: '20 WPM or more with 95%+ accuracy.', icon: 'gauge' },
  'wpm-25': { title: '25 WPM milestone', description: '25 WPM or more with 95%+ accuracy.', icon: 'gauge' },
  'wpm-30': { title: '30 WPM milestone', description: '30 WPM or more with 95%+ accuracy.', icon: 'gauge' },
  'wpm-40': { title: '40 WPM milestone', description: '40 WPM or more with 95%+ accuracy.', icon: 'gauge' },
  'wpm-50': { title: '50 WPM milestone', description: '50 WPM or more with 95%+ accuracy.', icon: 'gauge' },
};

export async function awardAchievements(studentId: string, tz: string, db: Db = pool): Promise<string[]> {
  const have = new Set((await q<{ code: string }>('SELECT code FROM achievements WHERE student_id=$1', [studentId], db)).map((r) => r.code));
  const earn: string[] = [];
  const add = (c: string) => { if (!have.has(c)) earn.push(c); };
  const attempts = await q<any>(`SELECT passed, accuracy, gross_wpm, finalized_at, (finalized_at AT TIME ZONE $2)::date AS d FROM attempts WHERE student_id=$1 AND status='completed' AND mode='practice' ORDER BY finalized_at`, [studentId, tz], db);
  if (!attempts.length) return [];
  if (attempts.some((a) => a.passed)) add('first-success');
  if (attempts.some((a) => a.accuracy >= 100 && a.passed)) add('perfect');
  if (attempts.filter((a) => a.passed).length >= 10) add('consistent-10');
  let run = 0; for (const a of attempts) { run = a.accuracy >= 95 ? run + 1 : 0; if (run >= 5) { add('steady-5'); break; } }
  const days = [...new Set(attempts.map((a) => new Date(a.d).toISOString().slice(0, 10)))].sort();
  let streak = 1, best = 1;
  for (let i = 1; i < days.length; i++) { const diff = (Date.parse(days[i]) - Date.parse(days[i - 1])) / 86400000; streak = diff === 1 ? streak + 1 : 1; best = Math.max(best, streak); }
  if (best >= 3) add('streak-3');
  if (best >= 7) add('streak-7');
  const good = attempts.filter((a) => a.accuracy >= 95);
  for (const m of [20, 25, 30, 40, 50]) if (good.some((a) => a.gross_wpm >= m)) add(`wpm-${m}`);
  if (attempts.length >= 6) {
    const first = attempts.slice(0, 3).reduce((s, a) => s + a.gross_wpm, 0) / 3;
    if (good.slice(-3).length === 3 && good.slice(-3).reduce((s, a) => s + a.gross_wpm, 0) / 3 >= first + 5) add('improver-5');
  }
  const p = await studentProgress(studentId, db);
  const unitDone = (codes: string[]) => codes.every((c) => p.activities.filter((x) => x.unitCode === c).every((x) => x.completed));
  if (unitDone(['L01', 'L02', 'L03'])) add('home-row');
  if (unitDone(['L04', 'L05', 'L06', 'L07'])) add('top-row');
  if (unitDone(['L01', 'L02', 'L03', 'L04', 'L05', 'L06', 'L07', 'L08', 'L09', 'L10'])) add('alphabet');
  if (p.foundationComplete) add('foundations');
  for (const c of earn) await q('INSERT INTO achievements(student_id, code) VALUES ($1,$2) ON CONFLICT DO NOTHING', [studentId, c], db);
  return earn;
}
