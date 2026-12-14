import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one, tx } from '../db/pool.js';
import { requireRole, HttpError, audit } from '../auth/session.js';
import { hashPassword } from '../auth/passwords.js';
import { config } from '../config.js';

export async function adminRoutes(app: FastifyInstance) {
  const admin = (req: any) => requireRole(req, 'admin');

  app.get('/api/admin/users', async (req) => {
    const u = admin(req);
    return q<any>(`SELECT u.id, u.email, u.display_name, u.role, u.grade, u.active, u.last_login_at, u.external_id IS NOT NULL AS entra_linked, u.password_hash IS NOT NULL AS has_password,
                          (SELECT string_agg(c.name, ', ') FROM enrolments e JOIN classes c ON c.id=e.class_id WHERE e.student_id=u.id) AS classes,
                          (SELECT string_agg(c.name, ', ') FROM class_teachers t JOIN classes c ON c.id=t.class_id WHERE t.user_id=u.id) AS teaches
                     FROM users u WHERE u.school_id=$1 ORDER BY u.role, u.display_name`, [u.schoolId]);
  });

  const userSchema = z.object({
    email: z.string().email().max(200), displayName: z.string().min(1).max(120), role: z.enum(['student', 'teacher', 'admin']),
    grade: z.number().int().min(1).max(12).nullable().optional(), password: z.string().min(8).max(200).optional(), classId: z.string().uuid().optional(),
  });

  app.post('/api/admin/users', async (req) => {
    const u = admin(req);
    const b = userSchema.parse(req.body);
    if (b.password && !config.allowLocalLogin) throw new HttpError(400, 'Local passwords are disabled; users sign in with Microsoft.');
    const row = await one<any>(`INSERT INTO users(school_id, email, display_name, role, grade, password_hash) VALUES ($1,lower($2),$3,$4,$5,$6) ON CONFLICT (school_id, email) DO NOTHING RETURNING id`,
      [u.schoolId, b.email, b.displayName, b.role, b.grade ?? null, b.password ? await hashPassword(b.password) : null]);
    if (!row) throw new HttpError(409, 'A user with this email already exists.');
    if (b.classId) {
      const cls = await one('SELECT 1 FROM classes WHERE id=$1 AND school_id=$2', [b.classId, u.schoolId]);
      if (!cls) throw new HttpError(404, 'Class not found.');
      if (b.role === 'student') await q('INSERT INTO enrolments(class_id, student_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [b.classId, row.id]);
      else await q('INSERT INTO class_teachers(class_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [b.classId, row.id]);
    }
    await audit(u, 'user.create', 'user', row.id, { role: b.role });
    return { id: row.id };
  });

  /** Bulk import: CSV lines "email,display name,role,grade,class name" */
  app.post('/api/admin/users/import', async (req) => {
    const u = admin(req);
    const { csv } = z.object({ csv: z.string().max(200000) }).parse(req.body);
    const results: any[] = [];
    const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const [n, line] of lines.entries()) {
      const [email, name, role = 'student', grade = '', className = ''] = line.split(',').map((s) => s.trim());
      if (n === 0 && email.toLowerCase() === 'email') continue;
      const parsed = userSchema.safeParse({ email, displayName: name, role, grade: grade ? Number(grade) : null });
      if (!parsed.success) { results.push({ line: n + 1, status: 'error', message: 'Invalid row' }); continue; }
      const row = await one<any>(`INSERT INTO users(school_id, email, display_name, role, grade) VALUES ($1,lower($2),$3,$4,$5) ON CONFLICT (school_id, email) DO UPDATE SET display_name=EXCLUDED.display_name RETURNING id`, [u.schoolId, email, name, role, grade ? Number(grade) : null]);
      if (className) {
        const cls = await one<any>('SELECT id FROM classes WHERE school_id=$1 AND name=$2 AND NOT archived', [u.schoolId, className]);
        if (cls) await q(role === 'student' ? 'INSERT INTO enrolments(class_id, student_id) VALUES ($1,$2) ON CONFLICT DO NOTHING' : 'INSERT INTO class_teachers(class_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [cls.id, row.id]);
        else { results.push({ line: n + 1, status: 'warning', message: `Class "${className}" not found; user created without class.` }); continue; }
      }
      results.push({ line: n + 1, status: 'ok' });
    }
    await audit(u, 'user.import', 'school', u.schoolId, { rows: results.length });
    return { results };
  });

  app.patch('/api/admin/users/:id', async (req) => {
    const u = admin(req);
    const b = z.object({ displayName: z.string().min(1).max(120).optional(), role: z.enum(['student', 'teacher', 'admin']).optional(), grade: z.number().int().min(1).max(12).nullable().optional(), active: z.boolean().optional(), password: z.string().min(8).max(200).optional() }).parse(req.body);
    const { id } = req.params as any;
    if (id === u.id && (b.role && b.role !== 'admin' || b.active === false)) throw new HttpError(400, 'You cannot remove your own administrator access.');
    const target = await one('SELECT 1 FROM users WHERE id=$1 AND school_id=$2', [id, u.schoolId]);
    if (!target) throw new HttpError(404, 'Not found');
    await q(`UPDATE users SET display_name=coalesce($2,display_name), role=coalesce($3,role), grade=CASE WHEN $6 THEN $4 ELSE grade END, active=coalesce($5,active),
               password_hash=coalesce($7,password_hash) WHERE id=$1`, [id, b.displayName ?? null, b.role ?? null, b.grade ?? null, b.active ?? null, b.grade !== undefined, b.password ? await hashPassword(b.password) : null]);
    if (b.active === false) await q('DELETE FROM sessions WHERE user_id=$1', [id]);
    await audit(u, 'user.update', 'user', id, { ...b, password: b.password ? '(changed)' : undefined });
    return { ok: true };
  });

  app.get('/api/admin/classes', async (req) => {
    const u = admin(req);
    return q<any>(`SELECT c.*, (SELECT count(*)::int FROM enrolments e WHERE e.class_id=c.id) AS students,
                          (SELECT json_agg(json_build_object('id', t.user_id, 'name', u.display_name)) FROM class_teachers t JOIN users u ON u.id=t.user_id WHERE t.class_id=c.id) AS teachers
                     FROM classes c WHERE c.school_id=$1 ORDER BY archived, grade, name`, [u.schoolId]);
  });
  app.post('/api/admin/classes', async (req) => {
    const u = admin(req);
    const b = z.object({ name: z.string().min(1).max(60), grade: z.number().int().min(1).max(12), academicYear: z.string().min(4).max(20) }).parse(req.body);
    const row = await one<any>('INSERT INTO classes(school_id, name, grade, academic_year) VALUES ($1,$2,$3,$4) RETURNING id', [u.schoolId, b.name, b.grade, b.academicYear]);
    await audit(u, 'class.create', 'class', row.id, b);
    return { id: row.id };
  });
  app.patch('/api/admin/classes/:id', async (req) => {
    const u = admin(req);
    const b = z.object({ name: z.string().min(1).max(60).optional(), archived: z.boolean().optional() }).parse(req.body);
    await q('UPDATE classes SET name=coalesce($3,name), archived=coalesce($4,archived) WHERE id=$1 AND school_id=$2', [(req.params as any).id, u.schoolId, b.name ?? null, b.archived ?? null]);
    await audit(u, 'class.update', 'class', (req.params as any).id, b);
    return { ok: true };
  });
  app.post('/api/admin/classes/:id/members', async (req) => {
    const u = admin(req);
    const { id } = req.params as any;
    const b = z.object({ userIds: z.array(z.string().uuid()).min(1), remove: z.boolean().default(false) }).parse(req.body);
    const cls = await one('SELECT 1 FROM classes WHERE id=$1 AND school_id=$2', [id, u.schoolId]);
    if (!cls) throw new HttpError(404, 'Class not found.');
    await tx(async (c) => {
      for (const uid of b.userIds) {
        const usr = await one<any>('SELECT role FROM users WHERE id=$1 AND school_id=$2', [uid, u.schoolId], c);
        if (!usr) continue;
        const table = usr.role === 'student' ? 'enrolments' : 'class_teachers';
        const col = usr.role === 'student' ? 'student_id' : 'user_id';
        if (b.remove) await q(`DELETE FROM ${table} WHERE class_id=$1 AND ${col}=$2`, [id, uid], c);
        else await q(`INSERT INTO ${table}(class_id, ${col}) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [id, uid], c);
      }
    });
    await audit(u, b.remove ? 'class.members.remove' : 'class.members.add', 'class', id, { count: b.userIds.length });
    return { ok: true };
  });

  app.get('/api/admin/settings', async (req) => {
    const u = admin(req);
    return one<any>('SELECT name, timezone, settings FROM schools WHERE id=$1', [u.schoolId]);
  });
  app.put('/api/admin/settings', async (req) => {
    const u = admin(req);
    const b = z.object({
      name: z.string().min(1).max(120).optional(), timezone: z.string().min(3).max(60).optional(),
      settings: z.object({ appName: z.string().max(40).optional(), retentionMonths: z.number().int().min(1).max(120).optional(), showLiveSpeed: z.boolean().optional(), privacyNotice: z.string().max(5000).optional() }).optional(),
    }).parse(req.body);
    if (b.timezone) { try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); } catch { throw new HttpError(400, 'Unknown time zone.'); } }
    await q(`UPDATE schools SET name=coalesce($2,name), timezone=coalesce($3,timezone), settings = settings || $4::jsonb WHERE id=$1`, [u.schoolId, b.name ?? null, b.timezone ?? null, JSON.stringify(b.settings ?? {})]);
    await audit(u, 'settings.update', 'school', u.schoolId, b);
    return { ok: true };
  });

  app.get('/api/admin/audit', async (req) => {
    const u = admin(req);
    return q<any>(`SELECT a.*, u.display_name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id WHERE a.school_id=$1 OR a.school_id IS NULL ORDER BY at DESC LIMIT 300`, [u.schoolId]);
  });

  /** Preview / apply data retention: deletes keystroke-level detail and responses older than the retention period. */
  app.post('/api/admin/retention', async (req) => {
    const u = admin(req);
    const b = z.object({ apply: z.boolean().default(false) }).parse(req.body);
    const s = await one<any>('SELECT settings FROM schools WHERE id=$1', [u.schoolId]);
    const months = Number(s?.settings?.retentionMonths ?? 24);
    const cutoff = `now() - interval '${months} months'`;
    const counts = await one<any>(`SELECT
        (SELECT count(*)::int FROM attempts a JOIN users u ON u.id=a.student_id WHERE u.school_id=$1 AND a.started_at < ${cutoff}) AS attempts,
        (SELECT count(*)::int FROM original_responses r JOIN users u ON u.id=r.student_id WHERE u.school_id=$1 AND r.started_at < ${cutoff}) AS responses`, [u.schoolId]);
    if (b.apply) {
      await q(`DELETE FROM attempts a USING users u WHERE u.id=a.student_id AND u.school_id=$1 AND a.started_at < ${cutoff}`, [u.schoolId]);
      await q(`DELETE FROM original_responses r USING users u WHERE u.id=r.student_id AND u.school_id=$1 AND r.started_at < ${cutoff}`, [u.schoolId]);
      await audit(u, 'retention.apply', 'school', u.schoolId, { months, ...counts });
    }
    return { months, ...counts, applied: b.apply };
  });

  /** Export a single student's records (data subject request). */
  app.get('/api/admin/users/:id/export', async (req) => {
    const u = admin(req);
    const { id } = req.params as any;
    const usr = await one<any>('SELECT id, email, display_name, role, grade, created_at FROM users WHERE id=$1 AND school_id=$2', [id, u.schoolId]);
    if (!usr) throw new HttpError(404, 'Not found');
    await audit(u, 'user.export', 'user', id);
    return {
      user: usr,
      attempts: await q('SELECT id, activity_id, status, mode, started_at, finalized_at, gross_wpm, net_wpm, accuracy, errors, passed FROM attempts WHERE student_id=$1', [id]),
      responses: await q('SELECT * FROM original_responses WHERE student_id=$1', [id]),
      observations: await q('SELECT * FROM teacher_observations WHERE student_id=$1', [id]),
      achievements: await q('SELECT * FROM achievements WHERE student_id=$1', [id]),
    };
  });
}
