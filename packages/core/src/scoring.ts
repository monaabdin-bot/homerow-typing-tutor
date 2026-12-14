/**
 * Scoring and mastery rules.
 *
 * Definitions (master prompt §6):
 *  - Elapsed time: first assessed character → last assessed character, using a
 *    monotonic clock (performance.now()). Paused time (window hidden/blurred in a
 *    drill) is excluded and recorded transparently as pausedMs.
 *    Fixed-duration assessments use the declared active duration instead.
 *  - Gross WPM = assessed characters entered / 5 / elapsed minutes   (used for the 15 WPM rule)
 *  - Correct-character WPM = correct characters / 5 / elapsed minutes (reported, labelled)
 *  - Accuracy = correct assessed characters / total assessed keystrokes × 100
 *  - Errors = number of incorrect assessed positions
 *  - Effective error limit (foundation) = min(maxErrors, floor(0.05 × assessed characters))
 *  - Pass/fail uses unrounded values. Rounding is for display only.
 */

export interface MasteryRule {
  /** Minimum accuracy percentage (inclusive) */
  minAccuracy: number;
  /** Minimum gross WPM (inclusive) */
  minWpm: number;
  /** Fixed cap on errors; null = percentage rule only (extended paragraphs) */
  maxErrors: number | null;
  /** Successful attempts required to complete the activity (cumulative) */
  requiredSuccesses: number;
  /** Must the full reference be completed? */
  requireCompletion: boolean;
  /** Are Backspace corrections disallowed? */
  noCorrections: boolean;
  /** Which WPM figure the speed rule uses */
  speedMeasure: 'gross' | 'net';
}

export const DEFAULT_FOUNDATION_RULE: MasteryRule = {
  minAccuracy: 95,
  minWpm: 15,
  maxErrors: 5,
  requiredSuccesses: 3,
  requireCompletion: true,
  noCorrections: true,
  speedMeasure: 'gross',
};

export const EXTENDED_PARAGRAPH_RULE: MasteryRule = {
  ...DEFAULT_FOUNDATION_RULE,
  maxErrors: null,
  requiredSuccesses: 1,
};

export interface Keystroke {
  /** index in reference */
  i: number;
  expected: string;
  actual: string;
  correct: boolean;
  /** ms since attempt start (monotonic, paused time removed) */
  t: number;
}

export interface AttemptMetrics {
  referenceLength: number;
  assessedChars: number;
  correctChars: number;
  incorrectChars: number;
  errors: number;
  accuracy: number; // unrounded
  elapsedMs: number;
  grossWpm: number; // unrounded
  netWpm: number; // unrounded (correct-character WPM)
  completed: boolean;
  coverage: number; // 0..1 fraction of reference attempted
}

export function computeMetrics(
  keystrokes: Keystroke[],
  referenceLength: number,
  opts: { fixedDurationMs?: number } = {},
): AttemptMetrics {
  const assessed = keystrokes.length;
  const correct = keystrokes.filter((k) => k.correct).length;
  let elapsedMs: number;
  if (opts.fixedDurationMs != null) elapsedMs = opts.fixedDurationMs;
  else if (assessed >= 2) elapsedMs = Math.max(0, keystrokes[assessed - 1].t - keystrokes[0].t);
  else elapsedMs = 0;
  const minutes = elapsedMs / 60000;
  const grossWpm = minutes > 0 ? assessed / 5 / minutes : 0;
  const netWpm = minutes > 0 ? correct / 5 / minutes : 0;
  return {
    referenceLength,
    assessedChars: assessed,
    correctChars: correct,
    incorrectChars: assessed - correct,
    errors: assessed - correct,
    accuracy: assessed > 0 ? (correct / assessed) * 100 : 0,
    elapsedMs,
    grossWpm,
    netWpm,
    completed: assessed >= referenceLength && referenceLength > 0,
    coverage: referenceLength > 0 ? Math.min(1, assessed / referenceLength) : 0,
  };
}

export function effectiveErrorLimit(rule: MasteryRule, assessedChars: number): number {
  const pct = Math.floor(((100 - rule.minAccuracy) / 100) * assessedChars + 1e-9);
  return rule.maxErrors == null ? pct : Math.min(rule.maxErrors, pct);
}

export type FailReason = 'incomplete' | 'accuracy' | 'speed' | 'errors' | 'corrections' | 'invalid';

export interface Evaluation {
  passed: boolean;
  reasons: FailReason[];
  errorLimit: number;
  explanation: string[];
}

export function evaluateAttempt(m: AttemptMetrics, rule: MasteryRule, corrections = 0): Evaluation {
  const reasons: FailReason[] = [];
  const explanation: string[] = [];
  const errorLimit = effectiveErrorLimit(rule, m.assessedChars);
  const wpm = rule.speedMeasure === 'gross' ? m.grossWpm : m.netWpm;
  if (rule.requireCompletion && !m.completed) {
    reasons.push('incomplete');
    explanation.push('The exercise was not completed.');
  }
  if (m.accuracy < rule.minAccuracy) {
    reasons.push('accuracy');
    explanation.push(`Accuracy ${fmt1(m.accuracy)}% is below the ${rule.minAccuracy}% target.`);
  }
  if (wpm < rule.minWpm) {
    reasons.push('speed');
    explanation.push(`Speed ${fmt1(wpm)} WPM is below the ${rule.minWpm} WPM target.`);
  }
  if (m.errors > errorLimit) {
    reasons.push('errors');
    explanation.push(`${m.errors} errors — the limit for ${m.assessedChars} characters is ${errorLimit}.`);
  }
  if (rule.noCorrections && corrections > 0) {
    reasons.push('corrections');
    explanation.push('Corrections are not allowed in this drill.');
  }
  if (!reasons.length) explanation.push('All targets met.');
  return { passed: reasons.length === 0, reasons, errorLimit, explanation };
}

export const fmt1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
export const fmt0 = (n: number) => String(Math.round(n));

/** Merge an accommodation/individual target over a base rule. */
export function applyAccommodation(rule: MasteryRule, acc: Partial<MasteryRule> | null | undefined): MasteryRule {
  if (!acc) return rule;
  const out = { ...rule };
  for (const [k, v] of Object.entries(acc)) if (v !== undefined && v !== null && k in out) (out as any)[k] = v;
  return out;
}

/** Output rate for original writing (not transcription WPM): words per minute of produced text. */
export function outputRate(text: string, durationMs: number): { words: number; chars: number; wordsPerMinute: number } {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const minutes = durationMs / 60000;
  return { words, chars: [...text].length, wordsPerMinute: minutes > 0 ? words / minutes : 0 };
}
