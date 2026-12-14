# Phase 2: Arabic course (not started; preparation only)

There are no Arabic screens in this build, and nothing presents itself as a working Arabic course.

## Already prepared
- `courses` (language, layout, direction), per-course units and activities, and progress per activity, so English and Arabic progress cannot overwrite each other.
- The layout model is keyed by physical `KeyboardEvent.code`, with base and shift characters per finger. An Arabic layout is a new file in `packages/core/src/layouts`.
- Text normalisation (NFC, LF, invisible control marks stripped) is centralised in `charset.ts`.
- All 34 original Arabic records are preserved in `source_records`, including the empty Lesson 8A, and can be viewed in Curriculum → Original RapidTyping records.

## Steps once English is approved
1. Confirm the school's physical layout (Arabic 101 or another) on Windows, macOS and iPad, then map every key, Shift combination and finger.
2. Define counting: lam-alef (لا) is typed with one key (Shift+B on Arabic 101) but produces two code points. Decide whether it counts as one assessed unit and compare logically, not by glyph shape. Treat tatweel and diacritics explicitly. Decide whether Arabic-Indic or Western digits are accepted.
3. Review the source course: the empty 8A, uneven group sizes, characters used before they are taught (e.g. hamza forms), and punctuation (، .).
4. Propose a new Arabic sequence for teacher approval, then seed it.
5. Build the RTL interface: `dir="rtl"`, mirrored layout, a direction-aware caret, Arabic UI strings and RTL reports.
6. Test real Arabic typing on physical keyboards (Windows, macOS, iPad).
