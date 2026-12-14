import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { ZodError } from 'zod';
import { config } from './config.js';
import { loadUser, checkCsrf, HttpError } from './auth/session.js';
import { authRoutes } from './routes/auth.js';
import { studentRoutes } from './routes/student.js';
import { teacherRoutes } from './routes/teacher.js';
import { adminRoutes } from './routes/admin.js';

export async function buildApp(opts: { logger?: boolean; serveWeb?: boolean; spaIndexHtml?: string } = {}) {
  const app = Fastify({
    logger: opts.logger ? { level: config.logLevel, redact: ['req.headers.cookie', 'req.headers["x-csrf-token"]'] } : false,
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: true,
  });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'", 'data:'], connectSrc: ["'self'"], frameAncestors: ["'none'"], formAction: ["'self'", 'https://login.microsoftonline.com'],
      },
    },
  });
  await app.register(cookie);
  // Classrooms share one public IP (school NAT), so limits are keyed per session where possible.
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute', keyGenerator: (req) => (req.cookies?.hr_session ? 's:' + req.cookies.hr_session.slice(0, 16) : 'ip:' + req.ip) });
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    await loadUser(req);
    checkCsrf(req);
    // Unauthenticated state-changing requests must come from our own origin
    if (!req.user && req.method === 'POST' && req.headers.origin && config.isProd) {
      const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
      let originHost = '';
      try { originHost = new URL(String(req.headers.origin)).host; } catch { /* invalid origin */ }
      if (originHost !== host && req.headers.origin !== config.appOrigin) throw new HttpError(403, 'Bad origin');
    }
  });
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });
  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message, code: err.code });
    if (err instanceof ZodError) return reply.status(400).send({ error: 'Some of the information sent was not valid.', details: err.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message });
    req.log.error(err);
    return reply.status(500).send({ error: 'Something went wrong on the server. Please try again.' });
  });

  await app.register(authRoutes);
  await app.register(studentRoutes);
  await app.register(teacherRoutes);
  await app.register(adminRoutes);
  app.get('/api/health', async () => ({ ok: true }));

  if (opts.serveWeb !== false && existsSync(config.webDist)) {
    await app.register(fastifyStatic, {
      root: config.webDist, wildcard: true, index: 'index.html',
      setHeaders: (res: any, path: string) => {
        // Hashed build assets can be cached forever; the HTML shell must always revalidate.
        const v = path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
        if (typeof res.setHeader === 'function') res.setHeader('Cache-Control', v); else res.header('Cache-Control', v);
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/assets/')) return reply.status(404).send({ error: 'Not found' });
      reply.header('Cache-Control', 'no-cache');
      return reply.sendFile('index.html');
    });
  }
  if (opts.spaIndexHtml) {
    const html = opts.spaIndexHtml;
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/assets/')) return reply.status(404).send({ error: 'Not found' });
      return reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').send(html);
    });
  }
  return app;
}
