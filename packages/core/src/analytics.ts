/**
 * Per-character analytics used by the heatmap, reports and recommendations.
 * Denominator = number of times a character was EXPECTED (opportunities),
 * not how often a wrong key was pressed.
 */
import type { KeyboardLayout, Finger } from './layouts/types.js';
import { charInfo } from './layouts/usQwerty.js';

export interface CharEvent {
  attemptSeq: number; // chronological index of the attempt (higher = more recent)
  expected: string;
  actual: string;
  correct: boolean;
  latencyMs: number | null; // time since previous keystroke; null for first keystroke
}

export interface AnalyticsConfig {
  /** Latencies above this are idle gaps, excluded from latency summaries (documented rule). */
  idleGapMs: number;
  /** Minimum opportunities before a key gets a colour / weakness label. */
  minOpportunities: number;
  /** Minimum distinct completed attempts containing the key. */
  minAttempts: number;
  /** Recent window: number of most recent attempts used for "recent" stats. */
  recentAttempts: number;
  greenAt: number; // >= green
  amberAt: number; // >= amber (else red)
  weakBelow: number; // add weakness when recent accuracy below this
  clearAt: number; // clear weakness when recent accuracy reaches this
}

export const DEFAULT_ANALYTICS: AnalyticsConfig = {
  idleGapMs: 3000,
  minOpportunities: 20,
  minAttempts: 3,
  recentAttempts: 8,
  greenAt: 95,
  amberAt: 80,
  weakBelow: 90,
  clearAt: 95,
};

export interface CharStat {
  char: string;
  opportunities: number;
  correct: number;
  incorrect: number;
  accuracy: number | null;
  attempts: number;
  meanLatencyMs: number | null;
  confusions: { actual: string; count: number }[];
  recent: { opportunities: number; accuracy: number | null; attempts: number };
  sufficient: boolean;
}

export function computeCharStats(events: CharEvent[], cfg: AnalyticsConfig = DEFAULT_ANALYTICS): Map<string, CharStat> {
  const seqs = [...new Set(events.map((e) => e.attemptSeq))].sort((a, b) => a - b);
  const recentSet = new Set(seqs.slice(-cfg.recentAttempts));
  const acc = new Map<string, { o: number; c: number; att: Set<number>; lat: number[]; conf: Map<string, number>; ro: number; rc: number; ratt: Set<number> }>();
  for (const e of events) {
    let s = acc.get(e.expected);
    if (!s) { s = { o: 0, c: 0, att: new Set(), lat: [], conf: new Map(), ro: 0, rc: 0, ratt: new Set() }; acc.set(e.expected, s); }
    s.o++; if (e.correct) s.c++; else s.conf.set(e.actual, (s.conf.get(e.actual) ?? 0) + 1);
    s.att.add(e.attemptSeq);
    if (e.correct && e.latencyMs != null && e.latencyMs > 0 && e.latencyMs <= cfg.idleGapMs) s.lat.push(e.latencyMs);
    if (recentSet.has(e.attemptSeq)) { s.ro++; if (e.correct) s.rc++; s.ratt.add(e.attemptSeq); }
  }
  const out = new Map<string, CharStat>();
  for (const [ch, s] of acc) {
    out.set(ch, {
      char: ch,
      opportunities: s.o, correct: s.c, incorrect: s.o - s.c,
      accuracy: s.o ? (s.c / s.o) * 100 : null,
      attempts: s.att.size,
      meanLatencyMs: s.lat.length >= 5 ? s.lat.reduce((a, b) => a + b, 0) / s.lat.length : null,
      confusions: [...s.conf.entries()].map(([actual, count]) => ({ actual, count })).sort((a, b) => b.count - a.count).slice(0, 5),
      recent: { opportunities: s.ro, accuracy: s.ro ? (s.rc / s.ro) * 100 : null, attempts: s.ratt.size },
      sufficient: s.o >= cfg.minOpportunities && s.att.size >= cfg.minAttempts,
    });
  }
  return out;
}

export type HeatBand = 'green' | 'amber' | 'red' | 'grey';

export function heatBand(stat: { accuracy: number | null; sufficient: boolean } | undefined, introduced: boolean, cfg: AnalyticsConfig = DEFAULT_ANALYTICS): HeatBand {
  if (!introduced || !stat || !stat.sufficient || stat.accuracy == null) return 'grey';
  if (stat.accuracy >= cfg.greenAt) return 'green';
  if (stat.accuracy >= cfg.amberAt) return 'amber';
  return 'red';
}

/** Aggregate stats for a group of characters (row, finger, hand, case...). */
export function groupStat(stats: Map<string, CharStat>, chars: string[], cfg: AnalyticsConfig = DEFAULT_ANALYTICS) {
  let o = 0, c = 0, att = 0;
  for (const ch of chars) { const s = stats.get(ch); if (s) { o += s.opportunities; c += s.correct; att = Math.max(att, s.attempts); } }
  return { opportunities: o, correct: c, accuracy: o ? (c / o) * 100 : null, sufficient: o >= cfg.minOpportunities && att >= cfg.minAttempts };
}

export interface CharGroup { id: string; label: string; chars: string[]; kind: 'row' | 'finger' | 'hand' | 'case' | 'punctuation' | 'digits' | 'maths' | 'space'; }

const FINGER_LABEL: Record<Finger, string> = {
  'L-pinky': 'Left little finger', 'L-ring': 'Left ring finger', 'L-middle': 'Left middle finger', 'L-index': 'Left index finger', 'L-thumb': 'Left thumb',
  'R-thumb': 'Right thumb', 'R-index': 'Right index finger', 'R-middle': 'Right middle finger', 'R-ring': 'Right ring finger', 'R-pinky': 'Right little finger',
};
export const fingerLabel = (f: Finger) => FINGER_LABEL[f];

/** Build analytic groups from a layout, limited to a universe of characters. */
export function buildGroups(layout: KeyboardLayout, universe: string[]): CharGroup[] {
  const groups: CharGroup[] = [];
  const by = (pred: (ch: string) => boolean) => universe.filter(pred);
  const info = (ch: string) => charInfo(layout, ch);
  const rows: [string, string][] = [['number', 'Number row'], ['top', 'Top row'], ['home', 'Home row'], ['bottom', 'Bottom row']];
  for (const [r, label] of rows) {
    const chars = by((ch) => info(ch)?.key.row === r && !/[A-Z]/.test(ch) && ch !== '\n');
    if (chars.length) groups.push({ id: `row:${r}`, label, chars, kind: 'row' });
  }
  const fingers: Finger[] = ['L-pinky', 'L-ring', 'L-middle', 'L-index', 'R-index', 'R-middle', 'R-ring', 'R-pinky'];
  for (const f of fingers) {
    const chars = by((ch) => info(ch)?.finger === f && ch !== '\n');
    if (chars.length) groups.push({ id: `finger:${f}`, label: FINGER_LABEL[f], chars, kind: 'finger' });
  }
  for (const h of ['left', 'right'] as const) {
    const chars = by((ch) => info(ch)?.hand === h && ch !== ' ' && ch !== '\n');
    if (chars.length) groups.push({ id: `hand:${h}`, label: h === 'left' ? 'Left-hand keys' : 'Right-hand keys', chars, kind: 'hand' });
  }
  const upper = by((ch) => /[A-Z]/.test(ch));
  if (upper.length) groups.push({ id: 'case:upper', label: 'Capital letters', chars: upper, kind: 'case' });
  const lower = by((ch) => /[a-z]/.test(ch));
  if (lower.length) groups.push({ id: 'case:lower', label: 'Lower-case letters', chars: lower, kind: 'case' });
  const punct = by((ch) => /[,.;:'"?!\-]/.test(ch));
  if (punct.length) groups.push({ id: 'punctuation', label: 'Punctuation', chars: punct, kind: 'punctuation' });
  const digits = by((ch) => /[0-9]/.test(ch));
  if (digits.length) groups.push({ id: 'digits', label: 'Numbers', chars: digits, kind: 'digits' });
  const maths = by((ch) => /[+\-*/=%()]/.test(ch));
  if (maths.length) groups.push({ id: 'maths', label: 'Maths symbols', chars: maths, kind: 'maths' });
  if (universe.includes(' ')) groups.push({ id: 'space', label: 'Space bar', chars: [' '], kind: 'space' });
  if (universe.includes('\n')) groups.push({ id: 'enter', label: 'Enter', chars: ['\n'], kind: 'space' });
  return groups;
}
