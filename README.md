# HomeRow: touch-typing tutor (Grades 7–8)

**Correct technique today. Effortless typing tomorrow.**

A browser-based, mastery-driven touch-typing course. English (US QWERTY) is implemented; the architecture is ready for the Arabic course (Phase 2).

| Folder | Contents |
|---|---|
| `packages/core` | Pure TypeScript: keyboard layouts and finger map, typing engine, scoring/mastery rules, character validation, analytics, recommendations, drill generator, all non-foundation course content |
| `server` | Fastify API, PostgreSQL migrations, seed importer, auth (local + Microsoft Entra ID), services, integration tests |
| `web` | React + Vite app: student, teacher and admin interfaces |
| `content` | Supplied curriculum JSON (authoritative seed) and the original RapidTyping records |
| `docs` | Architecture, setup, deployment, testing, decisions, Arabic plan, privacy |
| `tests/e2e` | Browser (Playwright) scripts used to verify real keyboard input |

## Quick start (development)

Requirements: Node 20+, PostgreSQL 14+ (or `docker compose up -d`).

```bash
npm install
export DATABASE_URL=postgres://postgres:devpassword@localhost:5432/typing_dev
npm run db:seed:demo                      # migrations + curriculum + demo accounts
npm run seed:demo-activity -w server      # optional: simulated demo practice data
npm run build -w web
npm start                                 # http://localhost:3000
```

For live front-end development run `npm run dev:server` and `npm run dev:web` (http://localhost:5173).

Demo accounts (development only, password `practice123`): `student1..4@homerow.demo`, `teacher@homerow.demo` (Demo 7A), `teacher2@homerow.demo` (Demo 8B), `admin@homerow.demo`.

## Tests
```bash
npm test                                   # core unit tests + server integration tests
TEST_DATABASE_URL=postgres://... npm test -w server
python3 tests/e2e/student_flow.py          # browser tests (server running, Playwright installed)
```
See `docs/TESTING.md` for results and the device test matrix.
