/** Minimal forward-only SQL migrator. Applies server/src/db/migrations/*.sql in order. */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

export async function migrate(log = true) {
  const dir = fileURLToPath(new URL('./migrations/', import.meta.url));
  return migrateSql(readdirSync(dir).filter((x) => x.endsWith('.sql')).sort().map((f) => ({ name: f, sql: readFileSync(dir + f, 'utf8') })), log);
}

/** Apply migrations given as {name, sql} (used by the bundled hosted build). */
export async function migrateSql(files: { name: string; sql: string }[], log = false) {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  for (const { name: f, sql } of files) {
    if (done.has(f)) continue;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
      await c.query('COMMIT');
      if (log) console.log(`applied ${f}`);
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally { c.release(); }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  migrate().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
