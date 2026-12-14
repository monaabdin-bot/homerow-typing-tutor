import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { config, entraEnabled } from '../config.js';
import { one, q } from '../db/pool.js';
import { createSession, destroySession, requireUser, HttpError, audit } from '../auth/session.js';
import { verifyPassword } from '../auth/passwords.js';

export async function authRoutes(app: FastifyInstance) {
  app.get('/api/auth/options', async () => ({
    local: config.allowLocalLogin, entra: entraEnabled(),
    demoAccounts: config.demoMode ? [
      { email: 'newstudent@homerow.demo', note: 'New student: no history, starts at Lesson 1 (best for trying the locks)' },
      { email: 'student1@homerow.demo', note: 'Student with sample progress (up to Lesson 5)' },
      { email: 'student3@homerow.demo', note: 'Struggling student: slow and less accurate' },
      { email: 'teacher@homerow.demo', note: 'Teacher of class Demo 7A' },
      { email: 'admin@homerow.demo', note: 'Administrator' },
    ] : [],
  }));

  app.post('/api/auth/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: (req: any) => `login:${req.ip}:${String(req.body?.email ?? '').toLowerCase()}` } } }, async (req, reply) => {
    if (!config.allowLocalLogin) throw new HttpError(403, 'Password sign-in is disabled. Use your school Microsoft account.');
    const body = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }).parse(req.body);
    const user = await one<any>('SELECT id, password_hash, active FROM users WHERE lower(email)=lower($1) AND password_hash IS NOT NULL ORDER BY created_at LIMIT 1', [body.email]);
    const ok = user && user.active && (await verifyPassword(body.password, user.password_hash));
    if (!ok) {
      await audit(null, 'login.failed', 'user', null, { email: body.email.slice(0, 3) + '***' });
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    const csrf = await createSession(reply, user.id, req.headers['user-agent']);
    return { ok: true, csrf };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await destroySession(req, reply);
    return { ok: true };
  });

  app.get('/api/me', async (req) => {
    const u = requireUser(req);
    const school = await one<any>('SELECT name, timezone, settings, is_demo FROM schools WHERE id=$1', [u.schoolId]);
    return { user: { id: u.id, name: u.displayName, email: u.email, role: u.role, grade: u.grade, isDemo: u.isDemo, preferences: u.preferences }, csrf: u.csrf, school };
  });

  app.put('/api/me/preferences', async (req) => {
    const u = requireUser(req);
    const body = z.object({ theme: z.enum(['light', 'dark', 'system']).optional(), textSize: z.enum(['normal', 'large', 'xlarge']).optional(), reducedMotion: z.boolean().optional(), seenPrep: z.string().max(20).optional() }).parse(req.body);
    await q(`UPDATE users SET preferences = preferences || $2::jsonb WHERE id=$1`, [u.id, JSON.stringify(body)]);
    return { ok: true };
  });

  // ---------------- Microsoft Entra ID (OIDC, authorization code + PKCE) ----------------
  // Accounts must be pre-provisioned by an administrator (no self-assigned roles).
  // Matching: Entra object id (oid) if linked, otherwise the verified email/UPN, which is then linked.
  // NOTE: implemented against the openid-client library but NOT tested against a real tenant in this build.
  if (entraEnabled()) {
    const { Issuer, generators } = await import('openid-client');
    let clientPromise: Promise<any> | null = null;
    const getClient = () => (clientPromise ??= Issuer.discover(`https://login.microsoftonline.com/${config.entra.tenantId}/v2.0`).then((issuer) =>
      new issuer.Client({ client_id: config.entra.clientId, client_secret: config.entra.clientSecret, redirect_uris: [config.entra.redirectUri], response_types: ['code'] })));

    app.get('/api/auth/entra/start', async (_req, reply) => {
      const client = await getClient();
      const state = randomBytes(16).toString('base64url');
      const nonce = randomBytes(16).toString('base64url');
      const verifier = generators.codeVerifier();
      reply.setCookie('hr_oidc', JSON.stringify({ state, nonce, verifier }), { path: '/api/auth/entra', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: 600 });
      const url = client.authorizationUrl({ scope: 'openid profile email', state, nonce, code_challenge: generators.codeChallenge(verifier), code_challenge_method: 'S256' });
      return reply.redirect(url);
    });

    app.get('/api/auth/entra/callback', async (req, reply) => {
      const client = await getClient();
      const saved = JSON.parse(req.cookies['hr_oidc'] ?? '{}');
      reply.clearCookie('hr_oidc', { path: '/api/auth/entra' });
      const params = client.callbackParams(req.raw);
      const tokens = await client.callback(config.entra.redirectUri, params, { state: saved.state, nonce: saved.nonce, code_verifier: saved.verifier });
      const claims = tokens.claims();
      if (claims.tid !== config.entra.tenantId) throw new HttpError(403, 'This Microsoft account is not from the school tenant.');
      const email = String(claims.email ?? claims.preferred_username ?? '').toLowerCase();
      if (config.entra.allowedDomains.length && !config.entra.allowedDomains.some((d) => email.endsWith('@' + d))) throw new HttpError(403, 'This account domain is not allowed.');
      let user = await one<any>('SELECT id, active FROM users WHERE external_id=$1', [claims.oid]);
      if (!user) {
        user = await one<any>('SELECT id, active FROM users WHERE lower(email)=$1 AND external_id IS NULL', [email]);
        if (user) await q('UPDATE users SET external_id=$2 WHERE id=$1', [user.id, claims.oid]);
      }
      if (!user || !user.active) return reply.redirect('/?signin=not-provisioned');
      await createSession(reply, user.id, req.headers['user-agent']);
      return reply.redirect('/');
    });
  }
}
