/**
 * DEVELOPMENT ONLY: simulates practice for the clearly-labelled demo students so that
 * teacher dashboards, heatmaps, reports and recommendations can be explored.
 * Runs through the real API (same validation and scoring as real students).
 * Refuses to run in production and only touches users flagged is_demo.
 */
import { config } from '../config.js';
import { buildApp } from '../app.js';
import { pool, q, one } from '../db/pool.js';
import { mulberry32 } from '@homerow/core';
import { fileURLToPath } from 'node:url';


const PROFILES: Record<string, { wpm: number; err: number; weak: string; attempts: number; assess?: boolean }> = {
  'student1@homerow.demo': { wpm: 24, err: 0.02, weak: 'qpz', attempts: 40, assess: true },
  'student2@homerow.demo': { wpm: 17, err: 0.035, weak: 'xcv', attempts: 26 },
  'student3@homerow.demo': { wpm: 13, err: 0.07, weak: 'gh', attempts: 14 },
  'student4@homerow.demo': { wpm: 31, err: 0.015, weak: 'b', attempts: 50, assess: true },
};

type App = Awaited<ReturnType<typeof buildApp>>;
const rng = mulberry32(42);

async function session(app: App, email: string) {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'practice123' } });
  if (r.statusCode !== 200) throw new Error(`login ${email}: ${r.body}`);
  return { cookie: String(r.headers['set-cookie']).split(';')[0], csrf: r.json().csrf };
}

async function typeOnce(app: App, s: any, activityId: string, prof: { wpm: number; err: number; weak: string }, daysAgo: number, timedUpTo?: number) {
  const st = await app.inject({ method: 'POST', url: '/api/attempts', payload: { activityId }, headers: { cookie: s.cookie, 'x-csrf-token': s.csrf } });
  if (st.statusCode !== 200) return null;
  const { attemptId, text } = st.json();
  const chars = [...text].slice(0, timedUpTo ?? text.length);
  let t = 0;
  const ks = chars.map((c: string, i: number) => {
    const weak = prof.weak.includes(c.toLowerCase());
    const wrong = rng() < (weak ? prof.err * 4 : prof.err);
    const msPerChar = 60000 / (prof.wpm * 5) * (0.7 + rng() * 0.6) * (weak ? 1.4 : 1);
    if (i) t += msPerChar;
    return { i, a: wrong ? (c === 'e' ? 'r' : c === ' ' ? 'n' : 'e') : c, t: Math.round(t) };
  });
  const fin = await app.inject({ method: 'POST', url: `/api/attempts/${attemptId}/finalize`, payload: { keystrokes: ks, endedBy: timedUpTo ? 'timeout' : 'complete' }, headers: { cookie: s.cookie, 'x-csrf-token': s.csrf } });
  // Spread history over past days so trends and streaks are visible (demo data only)
  await q(`UPDATE attempts SET started_at = now() - ($2 || ' days')::interval, finalized_at = now() - ($2 || ' days')::interval + interval '2 minutes' WHERE id=$1`, [attemptId, String(daysAgo)]);
  return fin.json();
}

/** Simulate demo practice once. Only touches is_demo users; does nothing if demo students already have attempts. */
export async function simulateDemoActivity(app: App) {
if (config.isProd && !config.demoMode) throw new Error('Refusing to simulate demo activity in production.');
// Atomic claim: only one caller (across instances) ever runs the simulation.
const claimed = await one(`UPDATE schools SET settings = settings || '{"demoSimulated": true}'::jsonb
                           WHERE is_demo AND NOT (settings ? 'demoSimulated') RETURNING id`);
if (!claimed) return;
const already = await one(`SELECT 1 FROM attempts a JOIN users u ON u.id=a.student_id WHERE u.is_demo AND u.email IN ('student1@homerow.demo','student2@homerow.demo','student3@homerow.demo','student4@homerow.demo') LIMIT 1`);
if (already) return;
for (const [email, prof] of Object.entries(PROFILES)) {
  const u = await one<any>('SELECT id, is_demo FROM users WHERE email=$1', [email]);
  if (!u?.is_demo) continue;
  const s = await session(app, email);
  for (let n = 0; n < prof.attempts; n++) {
    const course = (await app.inject({ method: 'GET', url: '/api/course', headers: { cookie: s.cookie } })).json();
    const cur = course.summary.current;
    if (!cur) break;
    const daysAgo = Math.max(0, Math.round(((prof.attempts - n) / prof.attempts) * 20));
    const prog = Math.min(1.25, 0.85 + n / prof.attempts * 0.5);
    await typeOnce(app, s, cur.activityId, { ...prof, wpm: prof.wpm * prog }, daysAgo);
  }
  console.log(`simulated ${email}`);
}
// (No sample assessments: Classes 14–15 open only after all 13 lessons, with no exceptions in sample data.)
console.log('demo activity simulated (demo accounts only)');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const app = await buildApp({ serveWeb: false });
  await simulateDemoActivity(app);
  await app.close();
  await pool.end();
}
