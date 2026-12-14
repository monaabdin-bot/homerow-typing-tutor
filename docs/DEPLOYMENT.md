# Deployment guide

**Not yet deployed.** This build has been run and tested only in a development environment. The steps below are for the school's IT team.

## 1. Hosting (school-approved)
Any host that runs Node 20+ behind HTTPS with a managed PostgreSQL works, for example Azure App Service with Azure Database for PostgreSQL (this fits with Microsoft 365) or a school server or VM with a reverse proxy such as nginx or Caddy.

Approximate cost: a small Azure App Service plan plus a Burstable PostgreSQL Flexible Server, typically a few tens of USD per month. Confirm current pricing with the provider. **No paid AI service is required.**

## 2. Build and run
```bash
npm ci
npm run build -w web
NODE_ENV=production DATABASE_URL=... npm run db:seed      # migrations, curriculum and school; never demo data
NODE_ENV=production npm start                              # serves the API and web/dist on PORT
```
Put it behind HTTPS and set `COOKIE_SECURE=true` and `APP_ORIGIN`. Restart the server after each deploy.

## 3. Microsoft Entra ID sign-in (needs school administrator approval)
1. Entra admin center → App registrations → New registration: single tenant, redirect URI (Web) `https://<host>/api/auth/entra/callback`.
2. Create a client secret and store it in the host's secret store, not in the repository.
3. API permissions: `openid`, `profile`, `email` (Microsoft Graph, delegated).
4. Set `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_REDIRECT_URI` and optionally `ENTRA_ALLOWED_DOMAINS`.
5. Provision users first (Admin → Users → Import CSV). On first sign-in the account is linked by the Entra object id. Unknown accounts are refused, and roles are never self-assigned.

The Entra flow (OIDC authorization code with PKCE) is implemented but **has not been tested against a real tenant**. Test it on staging first.

Once Entra works, set `ALLOW_LOCAL_LOGIN=false`.

## 4. Backups and recovery
Enable automated daily PostgreSQL backups with point-in-time restore. Test a restore every term. Retention of student data is set in Admin → Settings and data.

## 5. Before production
- Have the school confirm its privacy, legal and retention requirements. This app does not claim compliance with any law.
- Review the privacy notice page (`/privacy`).
- Run the device test matrix (`docs/TESTING.md`) on real school hardware.
