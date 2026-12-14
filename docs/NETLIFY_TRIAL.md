# Hosted trial on Netlify (demo accounts only)

This configuration runs a **trial** of HomeRow on Netlify so the app can be explored in a browser. It is **not** for real student data.

- Static web app: `web/dist`. API: one Netlify Function (`netlify/functions/api.mjs`, path `/api/*`) running the same Fastify app.
- Database: Netlify Database (Postgres), provisioned because `@netlify/database` is a dependency. The connection comes from `NETLIFY_DB_URL`.
- On first start the server applies the schema, loads the curriculum, creates the demo accounts and adds sample practice for the demo students.

Required environment variables (Netlify → Project configuration → Environment variables, scope: all):
- `DEMO_MODE=true`: allows the labelled demo accounts on a hosted site.
- `ALLOW_LOCAL_LOGIN=true`: password sign-in for the demo accounts.

Demo sign-ins (password `practice123`): `student1@homerow.demo` … `student4@homerow.demo`, `teacher@homerow.demo`, `admin@homerow.demo`.

For the real school deployment follow `docs/DEPLOYMENT.md` (school hosting, Microsoft sign-in, no demo mode).
