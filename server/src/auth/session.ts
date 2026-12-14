/**
 * Server-side sessions (opaque random token in an httpOnly cookie; only its
 * SHA-256 hash is stored). CSRF protection: per-session token that must be sent
 * in the `x-csrf-token` header on every state-changing request, plus SameSite=Lax.
 * All role / enrolment checks are enforced here and in route handlers — never only
 * by hiding menus in the front end.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { one, q } from '../db/pool.js';

export const SESSION_COOKIE = 'hr_session';

export interface SessionUser {
  id: string;
  schoolId: string;
  email: string;
  displayName: string;
  role: 'student' | 'teacher' | 'admin';
  grade: number | null;
  isDemo: boolean;
  csrf: string;
  preferences: Record<string, unknown>;
}

declare module 'fastify' {
  interface FastifyRequest { user: SessionUser | null; }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export async function createSession(reply: FastifyReply, userId: string, userAgent?: string) {
  const token = randomBytes(32).toString('base64url');
  const csrf = randomBytes(24).toString('base64url');
  const expires = new Date(Date.now() + config.sessionHours * 3600_000);
  await q('INSERT INTO sessions(id_hash, user_id, csrf_token, expires_at, user_agent) VALUES ($1,$2,$3,$4,$5)', [sha(token), userId, csrf, expires, (userAgent ?? '').slice(0, 200)]);
  await q('UPDATE users SET last_login_at=now() WHERE id=$1', [userId]);
  reply.setCookie(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, expires });
  return csrf;
}

export async function destroySession(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[SESSION_COOKIE];
  if (token) await q('DELETE FROM sessions WHERE id_hash=$1', [sha(token)]);
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

export async function loadUser(req: FastifyRequest) {
  req.user = null;
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return;
  const row = await one<any>(
    `SELECT u.id, u.school_id, u.email, u.display_name, u.role, u.grade, u.is_demo, u.preferences, s.csrf_token
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id_hash=$1 AND s.expires_at > now() AND u.active`, [sha(token)]);
  if (!row) return;
  req.user = {
    id: row.id, schoolId: row.school_id, email: row.email, displayName: row.display_name, role: row.role,
    grade: row.grade, isDemo: row.is_demo, csrf: row.csrf_token, preferences: row.preferences ?? {},
  };
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw new HttpError(401, 'Please sign in.');
  return req.user;
}

export function requireRole(req: FastifyRequest, ...roles: SessionUser['role'][]): SessionUser {
  const u = requireUser(req);
  if (!roles.includes(u.role)) throw new HttpError(403, 'You do not have permission to do that.');
  return u;
}

export function checkCsrf(req: FastifyRequest) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
  if (!req.user) return; // unauthenticated endpoints (login) are protected by SameSite + origin check
  const h = req.headers['x-csrf-token'];
  if (!h || h !== req.user.csrf) throw new HttpError(403, 'Security check failed. Please reload the page.', 'csrf');
}

/** Teachers may only access students enrolled in classes they teach; admins: same school. */
export async function assertCanViewStudent(viewer: SessionUser, studentId: string) {
  if (viewer.role === 'student') {
    if (viewer.id !== studentId) throw new HttpError(403, 'You can only view your own records.');
    return;
  }
  if (viewer.role === 'admin') {
    const s = await one('SELECT 1 FROM users WHERE id=$1 AND school_id=$2', [studentId, viewer.schoolId]);
    if (!s) throw new HttpError(404, 'Student not found.');
    return;
  }
  const ok = await one(
    `SELECT 1 FROM enrolments e JOIN class_teachers ct ON ct.class_id = e.class_id
      WHERE e.student_id=$1 AND ct.user_id=$2 LIMIT 1`, [studentId, viewer.id]);
  if (!ok) throw new HttpError(403, 'This student is not in one of your classes.');
}

export async function assertCanManageClass(viewer: SessionUser, classId: string) {
  if (viewer.role === 'admin') {
    const c = await one('SELECT 1 FROM classes WHERE id=$1 AND school_id=$2', [classId, viewer.schoolId]);
    if (!c) throw new HttpError(404, 'Class not found.');
    return;
  }
  if (viewer.role !== 'teacher') throw new HttpError(403, 'Teachers only.');
  const ok = await one('SELECT 1 FROM class_teachers WHERE class_id=$1 AND user_id=$2', [classId, viewer.id]);
  if (!ok) throw new HttpError(403, 'This is not one of your classes.');
}

export async function audit(actor: SessionUser | null, action: string, targetType: string | null, targetId: string | null, details: object = {}) {
  await q('INSERT INTO audit_log(school_id, actor_id, action, target_type, target_id, details) VALUES ($1,$2,$3,$4,$5,$6)',
    [actor?.schoolId ?? null, actor?.id ?? null, action, targetType, targetId, details]);
}
