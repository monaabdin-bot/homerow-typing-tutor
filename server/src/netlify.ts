/**
 * Netlify Server entry (hosted trial). Bundled by scripts/build-netlify.mjs into
 * server/dist/netlify.mjs and started by netlify/server/index.mjs.
 * On start: apply migrations, make sure the curriculum (and, in DEMO_MODE, the
 * clearly-labelled demo accounts) exist, then listen on PORT.
 */
import curriculum from '../../content/english_foundation_curriculum.json' with { type: 'json' };
import source from '../../content/rapidtyping_source_courses.json' with { type: 'json' };
import { buildApp } from './app.js';
import { config } from './config.js';
import { one } from './db/pool.js';
import { migrateSql } from './db/migrate.js';
import migration001 from './db/migrations/001_init.sql';
import { simulateDemoActivity } from './seed/simulateDemo.js';
import { seedContent, seedSchool, seedDemo, ensureDemoSchool } from './seed/seed.js';

export async function start() {
  await migrateSql([{ name: '001_init.sql', sql: migration001 }]);
  const seeded = await one(`SELECT 1 FROM courses WHERE code='en'`);
  if (!seeded) await seedContent(() => {}, { curriculum, source });
  await seedSchool();
  if (config.demoMode) {
    const demo = await one(`SELECT 1 FROM users WHERE email='teacher@homerow.demo'`);
    if (!demo) await seedDemo(await ensureDemoSchool());
  }
  // index.html is embedded at build time (scripts/build-netlify.mjs) for the single-page-app fallback
  const app = await buildApp({ serveWeb: false, spaIndexHtml: __INDEX_HTML__ });
  await app.listen({ port: Number(process.env.PORT) || 3000, host: '0.0.0.0' });
  // Trial only: add sample practice for the demo students once (runs after the server is listening).
  if (config.demoMode) simulateDemoActivity(app).catch((e) => console.error('demo simulation failed', e));
  return app;
}
