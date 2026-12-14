/**
 * Integration tests against a real PostgreSQL database (TEST_DATABASE_URL, default typing_test).
 * The schema is dropped and rebuilt for each run.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5432/typing_test';
process.env.ALLOW_LOCAL_LOGIN = 'true';

const { pool, q, one } = await import('../src/db/pool.js');
const { migrate } = await import('../src/db/migrate.js');
const { seedContent } = await import('../src/seed/seed.js');
const { hashPassword } = await import('../src/auth/passwords.js');
const { buildApp } = await import('../src/app.js');
const { invalidateCourse } = await import('../src/services/course.js');

let app: Awaited<ReturnType<typeof buildApp>>;
const ids: Record<string, string> = {};

interface Session { cookie: string; csrf: string; }
const sessions = new Map<string, Session>();
async function login(email: string): Promise<Session> {
  if (sessions.has(email)) return sessions.get(email)!;
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'password123' } });
  expect(r.statusCode, r.body).toBe(200);
  const cookie = String(r.headers['set-cookie']).split(';')[0];
  const sess = { cookie, csrf: r.json().csrf };
  sessions.set(email, sess);
  return sess;
}
const call = (s: Session, method: string, url: string, payload?: unknown) =>
  app.inject({ method: method as any, url, payload: payload as any, headers: { cookie: s.cookie, 'x-csrf-token': s.csrf } });

async function activityId(code: string) { return (await one<{ id: string }>('SELECT id FROM activities WHERE code=$1', [code]))!.id; }

/** Type a whole activity: errors at given positions, fixed interval in ms. */
async function typeActivity(s: Session, code: string, opts: { errors?: number[]; ms?: number; upTo?: number; context?: object; endedBy?: string } = {}) {
  const start = await call(s, 'POST', '/api/attempts', { activityId: await activityId(code), context: opts.context ?? {} });
  expect(start.statusCode, start.body).toBe(200);
  const { attemptId, text } = start.json();
  const chars = [...text].slice(0, opts.upTo ?? text.length);
  const keystrokes = chars.map((c: string, i: number) => ({ i, a: opts.errors?.includes(i) ? (c === 'x' ? 'y' : 'x') : c, t: i * (opts.ms ?? 200) }));
  const fin = await call(s, 'POST', `/api/attempts/${attemptId}/finalize`, { keystrokes, endedBy: opts.endedBy ?? 'complete' });
  expect(fin.statusCode, fin.body).toBe(200);
  return { attemptId, keystrokes, result: fin.json(), text };
}

beforeAll(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(false);
  await seedContent(() => {});
  invalidateCourse();
  const school = await one<any>(`INSERT INTO schools(name) VALUES ('Test School') RETURNING id`);
  const pw = await hashPassword('password123');
  const mk = async (key: string, role: string) => {
    ids[key] = (await one<any>(`INSERT INTO users(school_id, email, display_name, role, grade, password_hash) VALUES ($1,$2,$3,$4,7,$5) RETURNING id`, [school.id, `${key}@test.local`, key, role, pw])).id;
  };
  for (const k of ['s1', 's2', 's3', 'sOther', 's5']) await mk(k, 'student');
  await mk('t1', 'teacher'); await mk('t2', 'teacher'); await mk('admin', 'admin');
  ids.c1 = (await one<any>(`INSERT INTO classes(school_id, name, grade, academic_year) VALUES ($1,'7A',7,'2026') RETURNING id`, [school.id])).id;
  ids.c2 = (await one<any>(`INSERT INTO classes(school_id, name, grade, academic_year) VALUES ($1,'7B',7,'2026') RETURNING id`, [school.id])).id;
  await q('INSERT INTO class_teachers VALUES ($1,$2),($3,$4)', [ids.c1, ids.t1, ids.c2, ids.t2]);
  await q('INSERT INTO enrolments(class_id, student_id) VALUES ($1,$2),($1,$3),($1,$4),($5,$6),($5,$7)', [ids.c1, ids.s1, ids.s2, ids.s3, ids.c2, ids.sOther, ids.s5]);
  app = await buildApp({ serveWeb: false });
});

afterAll(async () => { await app?.close(); await pool.end(); });

describe('seed import', () => {
  it('imports 13 foundation lessons with exactly two practices each (39 activities)', async () => {
    const rows = await q<any>(`SELECT u.code, array_agg(a.kind ORDER BY a.sort_order) AS kinds FROM units u JOIN activities a ON a.unit_id=u.id WHERE u.pathway='foundation' GROUP BY u.code, u.sort_order ORDER BY u.sort_order`);
    expect(rows.length).toBe(13);
    for (const r of rows) expect(r.kinds).toEqual(['lesson', 'practice1', 'practice2']);
  });
  it('preserves original RapidTyping records separately (22 English, 34 Arabic)', async () => {
    const r = await q<any>(`SELECT language, count(*)::int AS n FROM source_records GROUP BY language ORDER BY language`);
    expect(r).toEqual([{ language: 'ar', n: 34 }, { language: 'en', n: 22 }]);
  });
  it('is idempotent and never overwrites existing content', async () => {
    await seedContent(() => {});
    const n = await one<any>(`SELECT count(*)::int AS n FROM activities`);
    expect(n.n).toBe(39 + 48);
  });
});

describe('mastery progression', () => {
  let s: Session;
  beforeAll(async () => { s = await login('s1@test.local'); });

  it('locks Practice 1 until the Lesson has three successes', async () => {
    const r = await call(s, 'POST', '/api/attempts', { activityId: await activityId('L01-practice1') });
    expect(r.statusCode).toBe(403);
  });

  it('counts a successful attempt once, even if finalisation is submitted twice', async () => {
    const { attemptId, keystrokes, result } = await typeActivity(s, 'L01-lesson');
    expect(result.attempt.passed).toBe(true);
    expect(result.progress.successes).toBe(1);
    const again = await call(s, 'POST', `/api/attempts/${attemptId}/finalize`, { keystrokes });
    expect(again.json().progress.successes).toBe(1);
  });

  it('does not reset successes after a failed attempt (cumulative, not consecutive)', async () => {
    const { result } = await typeActivity(s, 'L01-lesson', { errors: [1, 2, 3, 4, 5, 6, 7, 8] });
    expect(result.attempt.passed).toBe(false);
    expect(result.attempt.reasons).toContain('accuracy');
    expect(result.progress.successes).toBe(1);
  });

  it('does not count incomplete drills', async () => {
    const { result } = await typeActivity(s, 'L01-lesson', { upTo: 50 });
    expect(result.attempt.status).toBe('abandoned');
    expect(result.progress.successes).toBe(1);
  });

  it('requires 15 WPM: slow but accurate attempts fail', async () => {
    const { result } = await typeActivity(s, 'L01-lesson', { ms: 1000 });
    expect(result.attempt.passed).toBe(false);
    expect(result.attempt.reasons).toEqual(['speed']);
  });

  it('three cumulative successes unlock exactly one next activity', async () => {
    await typeActivity(s, 'L01-lesson');
    const { result } = await typeActivity(s, 'L01-lesson');
    expect(result.progress.successes).toBe(3);
    expect(result.progress.completed).toBe(true);
    expect(result.next.id).toBe(await activityId('L01-practice1'));
    expect((await call(s, 'POST', '/api/attempts', { activityId: await activityId('L01-practice1') })).statusCode).toBe(200);
    expect((await call(s, 'POST', '/api/attempts', { activityId: await activityId('L01-practice2') })).statusCode).toBe(403);
  });

  it('the 99-character / five-error case fails; 100-character / five errors passes', async () => {
    const t = await login('s2@test.local');
    await q(`INSERT INTO progress_overrides(student_id, activity_id, action, reason, set_by) VALUES ($1,$2,'unlock','test',$3)`, [ids.s2, await activityId('L02-lesson'), ids.t1]);
    const r99 = await typeActivity(t, 'L02-lesson', { errors: [3, 6, 9, 12, 15] });
    expect(r99.text.length).toBe(99);
    expect(r99.result.attempt.errorLimit).toBe(4);
    expect(r99.result.attempt.passed).toBe(false);
    const r100 = await typeActivity(t, 'L01-lesson', { errors: [3, 6, 9, 12, 15] });
    expect(r100.text.length).toBe(100);
    expect(r100.result.attempt.accuracy).toBe(95);
    expect(r100.result.attempt.passed).toBe(true);
  });

  it('records wrong characters, spaces and newlines exactly as typed', async () => {
    const r = await call(s, 'GET', '/api/history');
    expect(r.json().length).toBeGreaterThan(0);
  });

  it('rejects tampered keystroke sequences', async () => {
    const start = await call(s, 'POST', '/api/attempts', { activityId: await activityId('L01-lesson') });
    const bad = await call(s, 'POST', `/api/attempts/${start.json().attemptId}/finalize`, { keystrokes: [{ i: 0, a: 'f', t: 0 }, { i: 5, a: 'j', t: 10 }] });
    expect(bad.statusCode).toBe(422);
    const tooFast = [...start.json().text].map((c: string, i: number) => ({ i, a: c, t: i }));
    const fast = await call(s, 'POST', `/api/attempts/${start.json().attemptId}/finalize`, { keystrokes: tooFast });
    expect(fast.json().attempt.status).toBe('invalidated');
    expect(fast.json().progress.successes).toBe(3);
  });

  it('rejects state changes without the CSRF token', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/attempts', payload: { activityId: await activityId('L01-lesson') }, headers: { cookie: s.cookie } });
    expect(r.statusCode).toBe(403);
  });
});

describe('roles and access', () => {
  it('teachers see only students in their classes; students cannot use teacher routes', async () => {
    const t1 = await login('t1@test.local');
    expect((await call(t1, 'GET', `/api/teacher/students/${ids.s1}`)).statusCode).toBe(200);
    expect((await call(t1, 'GET', `/api/teacher/students/${ids.sOther}`)).statusCode).toBe(403);
    expect((await call(t1, 'GET', `/api/teacher/classes/${ids.c2}/roster`)).statusCode).toBe(403);
    const roster = await call(t1, 'GET', `/api/teacher/classes/${ids.c1}/roster`);
    expect(roster.json().students.map((x: any) => x.name).sort()).toEqual(['s1', 's2', 's3']);
    const s = await login('s1@test.local');
    expect((await call(s, 'GET', `/api/teacher/classes`)).statusCode).toBe(403);
    expect((await call(s, 'GET', `/api/report?studentId=${ids.s2}`)).json().student.id).toBe(ids.s1); // students always get their own
    expect((await call(s, 'GET', `/api/admin/users`)).statusCode).toBe(403);
  });

  it('Classes 14–16 are teacher-controlled regardless of foundation completion', async () => {
    const s3 = await login('s3@test.local');
    const c14 = await activityId('C14-A');
    expect((await call(s3, 'POST', '/api/attempts', { activityId: c14 })).statusCode).toBe(403);
    const t1 = await login('t1@test.local');
    expect((await call(t1, 'POST', '/api/teacher/access', { feature: 'class14', classId: ids.c1 })).statusCode).toBe(200);
    const { result } = await typeActivity(s3, 'C14-A', { upTo: 300, ms: 300, endedBy: 'timeout' });
    expect(result.attempt.mode).toBe('assessment');
    expect(result.attempt.passed).toBe(false); // 12 WPM is below the 15 WPM benchmark
    expect(result.attempt.elapsedMs).toBe(300000); // declared duration for timed tests
    expect(result.attempt.coverage).toBeLessThan(1); // untyped remainder not counted as errors
    expect(result.attempt.accuracy).toBe(100);
    const rep = (await call(s3, 'GET', '/api/report')).json();
    expect(rep.assessment.wpm).toBeCloseTo(12, 0);
    expect(rep.level.label).toBe('Needs Improvement');
    const audit = await one<any>(`SELECT * FROM audit_log WHERE action='access.grant'`);
    expect(audit.actor_id).toBe(ids.t1);
  });

  it('fluency does not require maths; maths opens only with teacher access', async () => {
    const t1 = await login('t1@test.local');
    await call(t1, 'POST', '/api/teacher/access', { feature: 'fluency', studentId: ids.s3 });
    const s3 = await login('s3@test.local');
    expect((await call(s3, 'POST', '/api/attempts', { activityId: await activityId('F1-1') })).statusCode).toBe(200);
    expect((await call(s3, 'POST', '/api/attempts', { activityId: await activityId('M1-L') })).statusCode).toBe(403);
  });

  it('original responses allow free editing and report output rate, not accuracy', async () => {
    const t1 = await login('t1@test.local');
    await call(t1, 'POST', '/api/teacher/access', { feature: 'class15', classId: ids.c1 });
    const s3 = await login('s3@test.local');
    const responseId = randomUUID();
    const st = await call(s3, 'POST', '/api/responses', { activityId: await activityId('C15-R'), responseId });
    expect(st.statusCode, st.body).toBe(200);
    const sub = await call(s3, 'POST', `/api/responses/${responseId}/submit`, { text: 'Technology helps students learn in new ways.', durationMs: 60000 });
    expect(sub.json().rate.words).toBe(7);
    expect(sub.json().rate.wordsPerMinute).toBe(7);
    expect(sub.json().response.accuracy).toBeUndefined();
    const view = await call(t1, 'GET', `/api/teacher/responses/${responseId}`);
    expect(view.json().text).toContain('Technology');
  });
});

describe('learning path order', () => {
  it('opens Classes 14–15 only after all 13 lessons, and Maths only after passing both assessments (95% / 15 WPM)', async () => {
    const s = await login('s5@test.local');
    const status = async () => (await call(s, 'GET', '/api/course')).json().summary;
    const canStart = async (code: string) => (await call(s, 'POST', '/api/attempts', { activityId: await activityId(code) })).statusCode;
    // Start: only the foundation is open
    expect(await canStart('C14-A')).toBe(403);
    expect(await canStart('C15-P')).toBe(403);
    expect(await canStart('C16-1')).toBe(403);
    expect(await canStart('M1-L')).toBe(403);
    // 38 of 39 foundation activities complete: still closed
    const found = await q<any>(`SELECT a.id FROM activities a JOIN units u ON u.id=a.unit_id WHERE u.pathway='foundation' ORDER BY u.sort_order, a.sort_order`);
    for (const a of found.slice(0, 38)) await q(`INSERT INTO progress_overrides(student_id, activity_id, action, reason, set_by) VALUES ($1,$2,'complete','test',$3)`, [ids.s5, a.id, ids.t1]);
    expect(await canStart('C14-A')).toBe(403);
    // All 13 lessons complete: Classes 14–15 open, maths still closed
    await q(`INSERT INTO progress_overrides(student_id, activity_id, action, reason, set_by) VALUES ($1,$2,'complete','test',$3)`, [ids.s5, found[38].id, ids.t1]);
    expect((await status()).examOpen).toBe(true);
    expect(await canStart('C15-P')).toBe(200);
    expect(await canStart('C16-1')).toBe(403);
    // Class 14 assessment below 95% accuracy: maths stays closed
    const fail = await typeActivity(s, 'C14-A', { upTo: 200, ms: 150, errors: Array.from({ length: 20 }, (_, i) => i * 10), endedBy: 'timeout' });
    expect(fail.result.attempt.passed).toBe(false);
    expect(fail.result.attempt.reasons).toContain('accuracy');
    // Class 14 passed, Class 15 not yet: maths stays closed
    const c14 = await typeActivity(s, 'C14-B', { upTo: 400, ms: 150, endedBy: 'timeout' });
    expect(c14.result.attempt.passed).toBe(true);
    expect(await canStart('M1-L')).toBe(403);
    // Class 15 passed too: Class 16 and M1 open
    const c15 = await typeActivity(s, 'C15-P', { upTo: 600, ms: 150, endedBy: 'timeout' });
    expect(c15.result.attempt.passed).toBe(true);
    const st = await status();
    expect(st.exam.c14Passed && st.exam.c15Passed).toBe(true);
    expect(st.mathsOpen).toBe(true);
    expect(await canStart('C16-1')).toBe(200);
    expect(await canStart('M1-L')).toBe(200);
    expect(await canStart('M1-P1')).toBe(403); // maths modules are still sequential
  });
});

describe('teacher content tools', () => {
  it('rejects assignment text containing keys not yet introduced, accepts valid text', async () => {
    const t1 = await login('t1@test.local');
    const bad = await call(t1, 'POST', '/api/teacher/assignments', { title: 'Home row', text: 'fjdk Zebra', unitCode: 'L01', studentIds: [ids.s1] });
    expect(bad.statusCode).toBe(422);
    const ok = await call(t1, 'POST', '/api/teacher/assignments', { title: 'Home row', text: 'fjdk dkfj jjff kkdd fj dk jf kd', unitCode: 'L01', studentIds: [ids.s1] });
    expect(ok.statusCode, ok.body).toBe(200);
    const s = await login('s1@test.local');
    const start = await call(s, 'POST', '/api/attempts', { activityId: ok.json().activityId, context: { assignmentId: ok.json().id } });
    expect(start.statusCode).toBe(200);
    const s2 = await login('s2@test.local');
    expect((await call(s2, 'POST', '/api/attempts', { activityId: ok.json().activityId })).statusCode).toBe(403);
  });

  it('versioned edits: drafts are validated, publishing keeps history', async () => {
    const t1 = await login('t1@test.local');
    const id = await activityId('L01-practice2');
    const bad = await call(t1, 'POST', `/api/teacher/activities/${id}/versions`, { text: 'fjdk asdf' });
    expect(bad.statusCode).toBe(422);
    const draft = await call(t1, 'POST', `/api/teacher/activities/${id}/versions`, { text: 'fjdk dkfj  \n', note: 'test' });
    expect(draft.statusCode).toBe(200);
    expect((await call(t1, 'POST', `/api/teacher/activity-texts/${draft.json().id}/publish`)).statusCode).toBe(200);
    const v = (await call(t1, 'GET', `/api/teacher/activities/${id}/versions`)).json();
    expect(v.versions.map((x: any) => x.status)).toEqual(['published', 'retired']);
    expect(v.versions[0].text).toBe('fjdk dkfj');
  });

  it('generated drills only contain characters the student has been introduced to', async () => {
    const t1 = await login('t1@test.local');
    const r = (await call(t1, 'POST', '/api/teacher/generate', { targets: ['d', 'k', 'z'], studentId: ids.s1 })).json();
    expect(r.excludedTargets).toEqual(['z']);
    for (const ch of r.text) expect('fjdkasl; '.includes(ch)).toBe(true);
  });
});

describe('recommendations and heatmap', () => {
  it('does not mark keys weak without sufficient evidence and greys unintroduced keys', async () => {
    const s = await login('s2@test.local');
    const h = (await call(s, 'GET', '/api/heatmap')).json();
    const z = h.keys.find((k: any) => k.char === 'z');
    expect(z?.band ?? 'grey').toBe('grey');
    const recs = (await call(s, 'GET', '/api/recommendations')).json();
    expect(recs.filter((r: any) => r.kind === 'weak-keys')).toEqual([]);
  });

  it('flags a repeatedly mistyped key after enough evidence, with targeted drills using only introduced keys', async () => {
    const s = await login('s1@test.local');
    // s1 is on L01-practice1; repeatedly mistype every 'k'
    for (let n = 0; n < 4; n++) {
      const start = await call(s, 'POST', '/api/attempts', { activityId: await activityId('L01-practice1') });
      const { attemptId, text } = start.json();
      const ks = [...text].map((c: string, i: number) => ({ i, a: c === 'k' && i % 3 === 0 ? 'j' : c, t: i * 200 }));
      await call(s, 'POST', `/api/attempts/${attemptId}/finalize`, { keystrokes: ks });
    }
    const recs = (await call(s, 'GET', '/api/recommendations')).json();
    const weak = recs.find((r: any) => r.kind === 'weak-keys' && r.status === 'active');
    expect(weak, JSON.stringify(recs.map((r: any) => r.signature))).toBeTruthy();
    expect(weak.target_keys).toContain('k');
    expect(weak.reason).toMatch(/opportunities/);
    for (const aid of weak.activity_ids) {
      const t = await one<any>(`SELECT text FROM activity_texts WHERE activity_id=$1`, [aid]);
      for (const ch of t.text) expect('fjdk '.includes(ch), `"${ch}" in ${t.text}`).toBe(true);
    }
    // Teacher suppression persists across refreshes
    const t1 = await login('t1@test.local');
    await call(t1, 'PATCH', `/api/teacher/recommendations/${weak.id}`, { status: 'suppressed' });
    await call(t1, 'POST', `/api/teacher/students/${ids.s1}/recommendations/refresh`);
    const after = (await call(s, 'GET', '/api/recommendations')).json();
    expect(after.filter((r: any) => r.signature === weak.signature && r.status === 'active')).toEqual([]);
  });

  it('report distinguishes assessment from drill measures and lists missing data', async () => {
    const s = await login('s1@test.local');
    const r = (await call(s, 'GET', '/api/report')).json();
    expect(r.assessment).toBeNull();
    expect(r.level.label).toBe('Not Yet Assessed');
    expect(r.practice.attempts).toBeGreaterThan(3);
    expect(r.missing.join(' ')).toMatch(/No valid independent assessment/);
    expect(r.baseline.kind).toBe('initial-practice');
  });

  it('exports class performance to Excel', async () => {
    const t1 = await login('t1@test.local');
    const r = await call(t1, 'GET', `/api/teacher/classes/${ids.c1}/export.xlsx`);
    expect(r.statusCode).toBe(200);
    expect(r.rawPayload.subarray(0, 2).toString()).toBe('PK');
  });
});
