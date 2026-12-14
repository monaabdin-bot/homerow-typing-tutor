# Architecture

## Stack
- **Front end:** React 18 + TypeScript + Vite. Plain CSS design system (`web/src/styles/app.css`), light and dark themes, three text sizes, reduced-motion support. No UI framework, so there are fewer dependencies to maintain.
- **API:** Node 20+, Fastify 5, Zod validation, Helmet security headers (strict CSP), rate limiting keyed per session (classrooms share one NAT IP).
- **Database:** PostgreSQL 14+ with plain SQL migrations (`server/src/db/migrations`) and parameterised queries (`pg`).
- **Shared core:** `packages/core` is pure TypeScript with no dependencies. The browser and the server use the *same* scoring, validation and layout code, and the server recomputes every result itself.

## Key design decisions
| Concern | Decision |
|---|---|
| Server-authoritative progression | The client sends raw keystrokes `{i, actual, t}`. The server takes expected characters from the stored reference snapshot, recomputes the metrics, applies the rule snapshot and decides pass or fail. Implausible data (WPM > 250, non-monotonic time, wrong indices) is rejected or invalidated. |
| Idempotency | The attempt id is generated on the client. Finalisation runs in a transaction with `SELECT … FOR UPDATE`, and a second finalisation returns the stored result, so successes never count twice. A device outbox (localStorage) re-sends results after lost connectivity. |
| Versioning | `activity_texts` holds immutable versions (draft, published, retired). Each attempt stores `reference_text`, `activity_text_id` and `rule_snapshot` (including accommodations), so historical results stay interpretable. `mastery_rules` are versioned rows. |
| Progress | Computed from attempts and active audited overrides, not stored as counters, so there is nothing to drift out of sync. |
| Access | Classes 14–16, maths and early fluency use `access_grants` (class or student), revocable and audited. |
| Language independence | Courses carry `language`, `layout_id` and `direction`. Layouts (`packages/core/src/layouts`) describe physical keys by `KeyboardEvent.code`, characters with and without Shift, and the finger. Arabic adds a layout and a course; progress is per activity, so English and Arabic never overwrite each other. |

## Typing input (browser)
A hidden, focused `<textarea>` receives input.
1. `keydown`: blocks Backspace/Delete (counted as attempts only), Tab, undo/paste shortcuts and auto-repeat (`event.repeat`). Deliberate double letters are separate key presses, so they are allowed. Enter is typed as `\n` here. Layout mismatch is detected by comparing `event.code` with `event.key`.
2. `beforeinput` (cancelled, so the textarea stays empty): `insertText` → typed characters. Paste, drop, autocorrect replacement and delete input types are blocked.
3. `compositionend` and `input` act as fallbacks for IMEs and browsers where `beforeinput` cannot be cancelled. A flag prevents double counting.
4. Timing uses `performance.now()` (monotonic). In drills, hiding or blurring the page pauses; paused time is excluded and stored as `paused_ms`. In assessments the timer keeps running and interruptions are recorded; more than 15 s in total invalidates the attempt.

## Scoring (see `packages/core/src/scoring.ts`)
- Elapsed time runs from the first to the last assessed character. Timed tests that run out use the declared duration; untyped text is not counted as errors.
- Gross WPM = chars / 5 / min (used for the 15 WPM rule). Correct-character WPM = correct / 5 / min (reported and labelled).
- Accuracy = correct / keystrokes × 100. Error limit = min(5, floor(5% × length)). Extended texts use the percentage only.
- Pass/fail uses unrounded values; values are rounded only for display.

## Data model (tables)
`schools, users, sessions, classes, class_teachers, enrolments, courses, curriculum_versions, mastery_rules, units, activities, activity_texts, source_records, access_grants, student_targets, progress_overrides, assignments, assignment_targets, recommendations, attempts, attempt_keystrokes, original_responses, teacher_observations, achievements, report_snapshots, audit_log`

## Analytics and recommendations
- Per-character stats use expected characters as the denominator. Latencies over 3 s are idle gaps and are excluded. A key is "sufficient" at 20 or more opportunities across 3 or more completed attempts; groups use the same rule.
- Heatmap: green ≥ 95%, amber 80–94%, red < 80%, grey = not introduced or insufficient. Each band also has an icon. The class heatmap averages per-student accuracies (one vote per student) to avoid over-weighting prolific students.
- Weakness hysteresis: a key is flagged below 90% recent accuracy and cleared at 95% over 20 recent opportunities. Signatures are stable, so recommendations update in place. Teacher edits and suppressions persist, and completed recommendations stay in the history.
- Drills come from a deterministic template generator with a curated word bank, validated against the introduced set. No AI service is used.
