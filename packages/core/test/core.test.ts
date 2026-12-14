import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  TypingEngine, computeMetrics, evaluateAttempt, DEFAULT_FOUNDATION_RULE, EXTENDED_PARAGRAPH_RULE, effectiveErrorLimit,
  cumulativeSets, validateText, normaliseText, cleanImportedText, charInfo, US_QWERTY, classifyLevel,
  generateDrill, computeCharStats, heatBand, recommend, AUTHORED_UNITS, authoredUnitSets, CLASS14, FOUNDATION_SET,
  type Keystroke, type CharEvent,
} from '../src/index.js';

const curriculum = JSON.parse(readFileSync(fileURLToPath(new URL('../../../content/english_foundation_curriculum.json', import.meta.url)), 'utf8'));

/** Simulate typing a reference with given error positions at a fixed interval. */
function simulate(reference: string, errorPositions: number[], msPerChar: number) {
  const e = new TypingEngine(reference);
  const ref = [...reference];
  let t = 1000;
  ref.forEach((c, i) => { e.typeChar(errorPositions.includes(i) ? (c === 'x' ? 'y' : 'x') : c, t); t += msPerChar; });
  return e;
}

describe('scoring rules', () => {
  it('99 characters with five errors fails (limit is four)', () => {
    const ref = 'a'.repeat(99);
    const e = simulate(ref, [1, 2, 3, 4, 5], 200);
    const m = computeMetrics(e.state.keystrokes, ref.length);
    expect(effectiveErrorLimit(DEFAULT_FOUNDATION_RULE, 99)).toBe(4);
    const ev = evaluateAttempt(m, DEFAULT_FOUNDATION_RULE);
    expect(m.accuracy).toBeLessThan(95);
    expect(ev.passed).toBe(false);
    expect(ev.reasons).toContain('errors');
  });
  it('100 characters with five errors meets accuracy and passes when speed is met', () => {
    const ref = 'a'.repeat(100);
    const e = simulate(ref, [10, 20, 30, 40, 50], 200); // 99 intervals * 200ms = 19.8s → ~60 WPM
    const m = computeMetrics(e.state.keystrokes, ref.length);
    expect(m.accuracy).toBe(95);
    const ev = evaluateAttempt(m, DEFAULT_FOUNDATION_RULE);
    expect(ev.errorLimit).toBe(5);
    expect(ev.passed).toBe(true);
  });
  it('100 characters with five errors fails when speed is below 15 WPM', () => {
    const ref = 'a'.repeat(100);
    const e = simulate(ref, [10, 20, 30, 40, 50], 1000); // 99 s → ~12 WPM
    const ev = evaluateAttempt(computeMetrics(e.state.keystrokes, 100), DEFAULT_FOUNDATION_RULE);
    expect(ev.passed).toBe(false);
    expect(ev.reasons).toEqual(['speed']);
  });
  it('uses first-to-last character elapsed time and labels gross vs correct-character WPM', () => {
    const ks: Keystroke[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ i, expected: 'a', actual: i < 9 ? 'a' : 'b', correct: i < 9, t: i * 1000 }));
    const m = computeMetrics(ks, 10);
    expect(m.elapsedMs).toBe(9000);
    expect(m.grossWpm).toBeCloseTo(10 / 5 / (9 / 60));
    expect(m.netWpm).toBeCloseTo(9 / 5 / (9 / 60));
  });
  it('extended paragraph rule uses the percentage requirement, not a fixed cap', () => {
    expect(effectiveErrorLimit(EXTENDED_PARAGRAPH_RULE, 400)).toBe(20);
    expect(effectiveErrorLimit(DEFAULT_FOUNDATION_RULE, 400)).toBe(5);
  });
  it('incomplete drills never pass', () => {
    const e = new TypingEngine('abcdef');
    e.typeText('abc', 0);
    const ev = evaluateAttempt(computeMetrics(e.state.keystrokes, 6), { ...DEFAULT_FOUNDATION_RULE, minWpm: 0 });
    expect(ev.reasons).toContain('incomplete');
  });
});

describe('typing engine', () => {
  it('advances one position on a wrong character and records it', () => {
    const e = new TypingEngine('fj dk');
    e.typeChar('f', 0); e.typeChar('k', 100); e.typeChar(' ', 200);
    expect(e.state.position).toBe(3);
    expect(e.state.keystrokes.map((k) => k.correct)).toEqual([true, false, true]);
    expect(e.errors).toBe(1);
  });
  it('blocks Backspace in drills but allows it when corrections are permitted', () => {
    const d = new TypingEngine('abc'); d.typeChar('x', 0);
    expect(d.attemptCorrection()).toBe(false);
    expect(d.state.position).toBe(1);
    const f = new TypingEngine('abc', { allowCorrections: true }); f.typeChar('x', 0);
    expect(f.attemptCorrection()).toBe(true);
    expect(f.state.position).toBe(0);
  });
  it('counts spaces, capitals and newlines as reference characters and never changes case', () => {
    const e = new TypingEngine('A b\nC');
    expect(e.length).toBe(5);
    e.typeText('a b\nC', 0);
    expect(e.state.keystrokes.map((k) => k.correct)).toEqual([false, true, true, true, true]);
  });
  it('normalises CRLF to LF', () => {
    expect(normaliseText('a\r\nb\rc')).toBe('a\nb\nc');
    const e = new TypingEngine('a\r\nb');
    expect(e.length).toBe(3);
  });
  it('excludes paused time from elapsed time', () => {
    const e = new TypingEngine('abc');
    e.typeChar('a', 0); e.pause(500); e.resume(10500); e.typeChar('b', 11000); e.typeChar('c', 11500);
    expect(e.state.pausedMs).toBe(10000);
    expect(e.state.keystrokes[2].t).toBe(1500);
  });
  it('cleans imported text: trailing whitespace removed, intentional newlines kept', () => {
    expect(cleanImportedText('abc  \ndef \n\n')).toBe('abc\ndef');
  });
});

describe('keyboard finger map', () => {
  it('maps home keys and opposite-hand Shift', () => {
    expect(charInfo(US_QWERTY, 'f')!.finger).toBe('L-index');
    expect(charInfo(US_QWERTY, 'j')!.key.homeBump).toBe(true);
    expect(charInfo(US_QWERTY, ';')!.finger).toBe('R-pinky');
    expect(charInfo(US_QWERTY, 'A')!.shiftCode).toBe('ShiftRight');
    expect(charInfo(US_QWERTY, 'P')!.shiftCode).toBe('ShiftLeft');
    expect(charInfo(US_QWERTY, '\n')!.key.code).toBe('Enter');
    expect(charInfo(US_QWERTY, '+')!.shiftCode).toBe('ShiftLeft');
    expect(charInfo(US_QWERTY, '%')!.shiftCode).toBe('ShiftRight');
    expect(charInfo(US_QWERTY, ' ')!.key.code).toBe('Space');
  });
});

describe('curriculum content', () => {
  const units = curriculum.lessons.map((l: any) => ({ code: l.id, newKeys: l.new_keys }));
  const sets = cumulativeSets(units);
  it('has 13 lessons with exactly one lesson and two practices each (39 activities)', () => {
    expect(curriculum.lessons.length).toBe(13);
    const kinds = curriculum.lessons.flatMap((l: any) => l.activities.map((a: any) => a.type));
    expect(kinds.length).toBe(39);
    for (const l of curriculum.lessons) expect(l.activities.map((a: any) => a.type)).toEqual(['lesson', 'practice1', 'practice2']);
  });
  it('every foundation activity uses only introduced characters', () => {
    for (const l of curriculum.lessons) for (const a of l.activities) {
      const r = validateText(a.text, sets.get(l.id)!);
      expect(r.ok, `${l.id} ${a.type}: ${JSON.stringify(r.issues)}`).toBe(true);
      expect(r.length).toBe(a.character_count);
      expect(effectiveErrorLimit(DEFAULT_FOUNDATION_RULE, r.length)).toBe(a.maximum_errors_for_95_percent);
    }
  });
  it('all 26 letters are introduced by Lesson 10', () => {
    const s = sets.get('L10')!;
    for (const c of 'abcdefghijklmnopqrstuvwxyz') expect(s.has(c)).toBe(true);
    expect(s.has('A')).toBe(false);
  });
  it('every authored activity is valid for its permitted set', () => {
    const asets = authoredUnitSets();
    for (const u of AUTHORED_UNITS) for (const a of u.activities) {
      if (a.kind === 'response') continue;
      const r = validateText(a.text, asets.get(u.code)!);
      expect(r.ok, `${a.code}: ${JSON.stringify(r.issues)}`).toBe(true);
    }
  });
  it('maths modules never use digits before they are introduced', () => {
    const asets = authoredUnitSets();
    expect(asets.get('M1')!.has('3')).toBe(false);
    expect(asets.get('M1')!.has('+')).toBe(false);
    expect(asets.get('M4')!.has('+')).toBe(false);
    expect(asets.get('M5')!.has('+')).toBe(true);
  });
  it('Class 14 material collectively covers all letters', () => {
    const all = CLASS14.activities.map((a) => a.text).join('').toLowerCase();
    for (const c of 'abcdefghijklmnopqrstuvwxyz') expect(all.includes(c), c).toBe(true);
  });
  it('assessment passages are long enough for fast students (>= 1250 chars for 5 minutes at 50 WPM)', () => {
    for (const a of CLASS14.activities.filter((x) => x.kind === 'assessment')) expect(a.text.length).toBeGreaterThanOrEqual(1250);
  });
});

describe('levels', () => {
  it('classifies by WPM with the 95% accuracy requirement', () => {
    expect(classifyLevel(null).label).toBe('Not Yet Assessed');
    expect(classifyLevel({ wpm: 45, accuracy: 90 }).label).toBe('Needs Improvement');
    expect(classifyLevel({ wpm: 14.9, accuracy: 99 }).label).toBe('Needs Improvement');
    expect(classifyLevel({ wpm: 15, accuracy: 95 }).label).toBe('Foundation');
    expect(classifyLevel({ wpm: 24.9, accuracy: 96 }).label).toBe('Developing');
    expect(classifyLevel({ wpm: 25, accuracy: 96 }).label).toBe('Proficient');
    expect(classifyLevel({ wpm: 39, accuracy: 96 }).label).toBe('Advanced');
    expect(classifyLevel({ wpm: 50, accuracy: 96 }).label).toBe('Highly Fluent');
  });
});

describe('generated drills', () => {
  const units = curriculum.lessons.map((l: any) => ({ code: l.id, newKeys: l.new_keys }));
  const sets = cumulativeSets(units);
  it('never include unintroduced keys at any stage of the course', () => {
    for (const [code, set] of sets) {
      const letters = [...set].filter((c) => /[a-z;]/.test(c));
      for (let s = 0; s < 15; s++) {
        const targets = [letters[s % letters.length], letters[(s * 7) % letters.length]];
        for (const stage of ['patterns', 'words', 'mixed', 'sentences'] as const) {
          const d = generateDrill({ targets, allowed: set, seed: `${code}-${s}`, stage });
          expect(d.valid, `${code} ${stage}`).toBe(true);
          for (const ch of d.text) expect(set.has(ch), `${code} ${stage} '${ch}' in "${d.text}"`).toBe(true);
          expect(d.text.length).toBeGreaterThan(60);
        }
      }
    }
  });
  it('is deterministic for the same seed', () => {
    const set = sets.get('L10')!;
    const a = generateDrill({ targets: ['q', 'p'], allowed: set, seed: 'x' });
    const b = generateDrill({ targets: ['q', 'p'], allowed: set, seed: 'x' });
    expect(a.text).toBe(b.text);
    expect(a.text).toMatch(/[qp]/);
  });
});

describe('analytics and recommendations', () => {
  const layout = US_QWERTY;
  const events = (char: string, attempts: number, perAttempt: number, wrongEvery: number): CharEvent[] => {
    const out: CharEvent[] = [];
    for (let a = 0; a < attempts; a++) for (let i = 0; i < perAttempt; i++) {
      const wrong = wrongEvery > 0 && i % wrongEvery === 0;
      out.push({ attemptSeq: a, expected: char, actual: wrong ? 'o' : char, correct: !wrong, latencyMs: 250 });
    }
    return out;
  };
  const base = (stats: any, prev = new Set<string>()) => recommend({
    stats, introduced: new Set([...'abcdefghijklmnopqrstuvwxyz ']), layout, previouslyWeak: prev,
    recentAttempts: [], nextFoundation: null, foundationComplete: false, lessonForChar: () => ({ activityId: 'x', title: 'L07' }),
    latestAssessment: null, fluencyNext: null,
  });
  it('does not flag a weakness without sufficient evidence', () => {
    const stats = computeCharStats(events('p', 2, 20, 2)); // 2 attempts only
    expect(stats.get('p')!.sufficient).toBe(false);
    expect(base(stats).weak).toEqual([]);
    expect(heatBand(stats.get('p'), true)).toBe('grey');
  });
  it('flags a weakness with sufficient evidence and keeps it until clearly fixed (hysteresis)', () => {
    const weakStats = computeCharStats(events('p', 4, 10, 3)); // ~60% acc
    expect(base(weakStats).weak).toEqual(['p']);
    const middling = computeCharStats(events('p', 4, 10, 10)); // 90% acc: between thresholds
    expect(base(middling).weak).toEqual([]); // not newly flagged at 90%
    expect(base(middling, new Set(['p'])).weak).toEqual(['p']); // but kept if already flagged
    const good = computeCharStats(events('p', 4, 10, 0));
    expect(base(good, new Set(['p'])).cleared).toEqual(['p']);
  });
  it('never colours unintroduced keys', () => {
    const stats = computeCharStats(events('z', 5, 10, 0));
    expect(heatBand(stats.get('z'), false)).toBe('grey');
    expect(heatBand(stats.get('z'), true)).toBe('green');
  });
  it('recommends accuracy before speed when accuracy is low', () => {
    const r = recommend({
      stats: new Map(), introduced: new Set(FOUNDATION_SET), layout, previouslyWeak: new Set(),
      recentAttempts: [{ accuracy: 90, grossWpm: 35 }, { accuracy: 91, grossWpm: 34 }, { accuracy: 89, grossWpm: 36 }],
      nextFoundation: null, foundationComplete: true, lessonForChar: () => null, latestAssessment: null, fluencyNext: { activityId: 'f', title: 'F1' },
    });
    expect(r.candidates.map((c) => c.kind)).toEqual(['accuracy']);
  });
});
