# Testing

## Results of this build (14 Dec 2026, Linux, PostgreSQL 16, headless Chromium)
| Suite | Result |
|---|---|
| Core unit tests (`packages/core`) | **27/27 passed** |
| Server integration tests on real PostgreSQL (`server/test`) | **24/24 passed** |
| TypeScript typecheck (core, server, web) | passed |
| Browser tests (`tests/e2e`, Playwright Chromium) | student flow, teacher flow, assessment and writing: passed, no page errors |

The only console message is an expected 401 from `/api/me` before sign-in.

## Acceptance criteria covered by automated tests
- 39 foundation activities imported, 13 lessons × (lesson + 2 practices), every text character-validated; seed is idempotent.
- Original records preserved (22 English, 34 Arabic).
- Finger map, opposite-hand Shift, Enter and Space mapping.
- 95% / 15 WPM / error limit all required; 99 chars with 5 errors fails (limit 4); 100 chars with 5 errors passes when speed is met.
- 3 cumulative successes unlock exactly one next activity; failures don't reset successes; incomplete drills are never counted.
- Duplicate finalisation does not double count; tampered or implausible keystroke data is rejected or invalidated; CSRF is enforced.
- Wrong characters advance and are recorded; spaces, capitals and newlines count; CRLF is normalised; paused time is excluded.
- Backspace is blocked in drills and allowed in original responses (output rate, no accuracy).
- Classes 14–16 are teacher-controlled regardless of foundation progress; fluency does not require maths.
- Timed assessment uses the declared duration, counts only attempted positions, and is stored separately.
- Teachers see only their classes; students only themselves; staff and admin routes are protected server-side.
- Heatmap greys unintroduced keys and keys with insufficient evidence; recommendations require evidence; generated and assigned content never includes unintroduced keys; teacher suppression persists.
- Reports show "Not Yet Assessed", list missing data, and label the baseline honestly. Excel export works.

## Responsive layout (measured in Chromium)
Practice screen with no horizontal or vertical overflow at 1920×1080, 1366×768, 1280×720 and 1024×768 (iPad landscape).

## Physical-keyboard device matrix: NOT YET TESTED ON REAL HARDWARE
Browser tests used simulated key events in Chromium on Linux. The real devices below must be checked during the pilot.

| Platform | Browser | Keyboard | Status |
|---|---|---|---|
| Windows 10/11 | Chrome, Edge, Firefox | Built-in / USB | ☐ untested |
| macOS | Safari, Chrome | Built-in / Bluetooth | ☐ untested |
| ChromeOS (Chromebook) | Chrome | Built-in | ☐ untested |
| iPadOS | Safari | Magic / Bluetooth keyboard | ☐ untested |
| Android tablet | Chrome | Bluetooth / USB | ☐ untested |
| Linux | Chromium (headless, simulated keys) | – | ✔ automated |

For each device, check that:
1. The keyboard check (`/ready`) passes, and an AZERTY or Arabic layout triggers the warning.
2. L01: every key counts once (no doubles), holding a key does not repeat, Backspace shows the "corrections are switched off" notice, and paste is blocked.
3. L11–L13: capitals with Shift, comma and full stop, and Enter at line ends all register correctly.
4. Switch tabs mid-drill: it pauses and resumes. In an assessment: the timer continues and more than 15 s invalidates it.
5. Disconnect Wi-Fi before finishing: the result is saved after reconnecting, with no duplicate success.
6. iPad: the on-screen keyboard does not appear when a hardware keyboard is attached, and focus mode degrades gracefully.
