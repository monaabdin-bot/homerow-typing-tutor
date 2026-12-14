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
import { one } from './db/pool.js';
import { migrateSql } from './db/migrate.js';
import migration001 from './db/migrations/001_init.sql';
import { seedContent, seedSchool, seedDemo, ensureDemoSchool } from './seed/seed.js';
import { simulateDemoActivity } from './seed/simulateDemo.js';

type App = Awaited<ReturnType<typeof buildApp>>;
let ready: Promise<App> | null = null;
let simulationStarted = false;

async function init(): Promise<App> {
  await migrateSql([{ name: '001_init.sql', sql: migration001 }]);
  if (!(await one(`SELECT 1 FROM courses WHERE code='en'`))) await seedContent(() => {}, { curriculum, source });
  await seedSchool();
  if (config.demoMode && !(await one(`SELECT 1 FROM users WHERE email='teacher@homerow.demo'`))) await seedDemo(await ensureDemoSchool());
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
