/**
 * Netlify Functions adapter (hosted trial). One function serves /api/*: the web Request
 * is passed to the same Fastify app via app.inject(), so behaviour is identical to the
 * stand-alone server. On a cold start it applies migrations and, if needed, loads the
 * curriculum and (DEMO_MODE only) the labelled demo accounts.
 */
import curriculum from '../../content/english_foundation_curriculum.json' with { type: 'json' };
import source from '../../content/rapidtyping_source_courses.json' with { type: 'json' };
import { buildApp } from './app.js';
import { config } from './config.js';
import { one, q } from './db/pool.js';
import { migrateSql } from './db/migrate.js';
import migration001 from './db/migrations/001_init.sql';
import { seedContent, seedSchool, seedDemo, ensureDemoSchool } from './seed/seed.js';
import { simulateDemoActivity } from './seed/simulateDemo.js';

type App = Awaited<ReturnType<typeof buildApp>>;

/** One-time trial cleanup (v2): remove ALL early-access exceptions in the demo school, so every demo
 *  student follows the learning-path order exactly. Teachers can add new exceptions afterwards. */
async function removeDemoExceptions() {
  const claimed = await one(`UPDATE schools SET settings = settings || '{"pathFix2": true}'::jsonb WHERE is_demo AND NOT (settings ? 'pathFix2') RETURNING id`);
  if (!claimed) return;
  await q(`UPDATE access_grants g SET revoked_at = now()
            WHERE g.revoked_at IS NULL AND (
              g.student_id IN (SELECT u.id FROM users u JOIN schools s ON s.id=u.school_id WHERE s.is_demo)
              OR g.class_id IN (SELECT c.id FROM classes c JOIN schools s ON s.id=c.school_id WHERE s.is_demo))`);
}

/** One-time trial fix: an earlier sample-data version opened Class 14 for the whole demo class, which bypassed
 *  the learning-path order (Classes 14–15 only after all 13 lessons). Replace it with individual exceptions
 *  for the two sample students that have sample assessments. Runs once (flag in the demo school's settings). */
async function fixDemoPathGrants() {
  const claimed = await one(`UPDATE schools SET settings = settings || '{"pathFix1": true}'::jsonb WHERE is_demo AND NOT (settings ? 'pathFix1') RETURNING id`);
  if (!claimed) return;
  await q(`UPDATE access_grants g SET revoked_at = now() FROM classes c JOIN schools s ON s.id=c.school_id
            WHERE g.class_id=c.id AND s.is_demo AND c.name='Demo 7A' AND g.feature='class14' AND g.revoked_at IS NULL`);
  await q(`INSERT INTO access_grants(feature, student_id, granted_by)
           SELECT 'class14', u.id, t.id FROM users u, users t
            WHERE u.email IN ('student1@homerow.demo','student4@homerow.demo') AND t.email='teacher@homerow.demo'
              AND NOT EXISTS (SELECT 1 FROM access_grants g WHERE g.student_id=u.id AND g.feature='class14' AND g.revoked_at IS NULL)`);
}
let ready: Promise<App> | null = null;
let simulationStarted = false;

async function init(): Promise<App> {
  await migrateSql([{ name: '001_init.sql', sql: migration001 }]);
  if (!(await one(`SELECT 1 FROM courses WHERE code='en'`))) await seedContent(() => {}, { curriculum, source });
  await seedSchool();
  if (config.demoMode) {
    await seedDemo(await ensureDemoSchool()); // idempotent: creates any missing demo accounts
    await fixDemoPathGrants();
    await removeDemoExceptions();
  }
  const app = await buildApp({ serveWeb: false });
  await app.ready();
  return app;
}

export async function handler(req: Request, context?: { waitUntil?: (p: Promise<unknown>) => void; ip?: string }): Promise<Response> {
  ready ??= init().catch((e) => { ready = null; throw e; });
  const app = await ready;
  if (config.demoMode && context?.waitUntil && !simulationStarted) simulationStarted = true, context.waitUntil(simulateDemoActivity(app).catch((e) => console.error('demo simulation failed', e)));
  const url = new URL(req.url);
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => { headers[k] = v; });
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.from(await req.arrayBuffer());
  const res = await app.inject({
    method: req.method as any, url: url.pathname + url.search, headers, payload: body,
    remoteAddress: context?.ip ?? headers['x-nf-client-connection-ip'] ?? '127.0.0.1',
  });
  const out = new Headers();
  for (const [k, v] of Object.entries(res.headers)) {
    if (v == null || k === 'content-length' || k === 'transfer-encoding' || k === 'connection') continue;
    if (Array.isArray(v)) v.forEach((x) => out.append(k, String(x))); else out.set(k, String(v));
  }
  return new Response(req.method === "HEAD" ? null : new Uint8Array(res.rawPayload), { status: res.statusCode, headers: out });
}
