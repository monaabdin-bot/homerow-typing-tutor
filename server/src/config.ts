/** Runtime configuration from environment variables (see .env.example). Never hardcode secrets. */
const env = process.env;
const isProd = env.NODE_ENV === 'production' || env.NETLIFY === 'true' || !!env.NETLIFY_DB_URL;

export const config = {
  isProd,
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? '0.0.0.0',
  databaseUrl: env.DATABASE_URL ?? env.NETLIFY_DB_URL ?? 'postgres://postgres@localhost:5432/typing_dev',
  /** Hosted trial: allows clearly-labelled demo accounts on a deployed site. Never enable for real student data. */
  demoMode: env.DEMO_MODE === 'true',
  appOrigin: env.APP_ORIGIN ?? 'http://localhost:5173',
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProd,
  sessionHours: Number(env.SESSION_HOURS ?? 12),
  /** Local username/password sign-in. Default ON in development, OFF in production unless explicitly enabled. */
  allowLocalLogin: env.ALLOW_LOCAL_LOGIN ? env.ALLOW_LOCAL_LOGIN === 'true' : !isProd,
  entra: {
    tenantId: env.ENTRA_TENANT_ID ?? '',
    clientId: env.ENTRA_CLIENT_ID ?? '',
    clientSecret: env.ENTRA_CLIENT_SECRET ?? '',
    redirectUri: env.ENTRA_REDIRECT_URI ?? '',
    /** Optional: restrict to these email domains (comma-separated) */
    allowedDomains: (env.ENTRA_ALLOWED_DOMAINS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  },
  webDist: env.WEB_DIST ?? new URL('../../web/dist', import.meta.url).pathname,
  logLevel: env.LOG_LEVEL ?? (isProd ? 'info' : 'warn'),
};

export const entraEnabled = () => Boolean(config.entra.tenantId && config.entra.clientId && config.entra.clientSecret && config.entra.redirectUri);
