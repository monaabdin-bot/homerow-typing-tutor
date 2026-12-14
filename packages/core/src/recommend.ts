/**
 * Transparent, rule-based recommendation engine.
 * Produces candidate recommendations with a stable `signature` so the server can
 * update rather than recreate them (avoids flicker), respect teacher suppressions
 * and keep a history of completed recommendations.
 *
 * Weakness hysteresis:
 *   add a weakness when recent accuracy < weakBelow AND evidence is sufficient
 *   (>= minOpportunities across >= minAttempts completed attempts);
 *   clear it only when recent accuracy >= clearAt over >= minOpportunities recent
 *   opportunities. Between the two thresholds the previous state is kept.
 */
import type { AnalyticsConfig, CharStat } from './analytics.js';
import { DEFAULT_ANALYTICS } from './analytics.js';
import type { KeyboardLayout } from './layouts/types.js';
import { charInfo } from './layouts/usQwerty.js';
import { fingerLabel } from './analytics.js';
import { describeChar } from './charset.js';

export interface RecInput {
  stats: Map<string, CharStat>;
  introduced: Set<string>;
  layout: KeyboardLayout;
  previouslyWeak: Set<string>; // chars flagged weak in active recs
  recentAttempts: { accuracy: number; grossWpm: number }[]; // most recent first, completed drills
  nextFoundation: { activityId: string; title: string } | null;
  foundationComplete: boolean;
  lessonForChar: (ch: string) => { activityId: string; title: string } | null;
  latestAssessment: { wpm: number; accuracy: number } | null;
  fluencyNext: { activityId: string; title: string } | null;
  cfg?: AnalyticsConfig;
}

export interface RecCandidate {
  signature: string;
  kind: 'continue' | 'weak-keys' | 'confusion' | 'accuracy' | 'fluency';
  title: string;
  reason: string;
  targetKeys: string[];
  area: string;
  priority: 1 | 2 | 3; // 1 = high
  existingActivityId: string | null;
  generate: boolean; // generate targeted drills
  exerciseCount: number;
  estimatedMinutes: number;
  target: { minAccuracy: number; minWpm: number };
  evidence: Record<string, unknown>;
}

export interface RecOutput { candidates: RecCandidate[]; weak: string[]; cleared: string[]; }

/** Readable key name: letters as capitals ("L key" is clearer than "l", which looks like I). */
const keyName = (c: string) => (/[a-z]/.test(c) ? `${c.toUpperCase()} key` : /[A-Z]/.test(c) ? `capital ${c}` : describeChar(c));
const pct = (n: number | null) => (n == null ? "—" : `${Math.floor(n)}%`); // floor: never display a value as meeting a threshold it has not met

export function recommend(input: RecInput): RecOutput {
  const cfg = input.cfg ?? DEFAULT_ANALYTICS;
  const out: RecCandidate[] = [];

  // 1) Continue foundation
  if (input.nextFoundation) {
    out.push({
      signature: `continue:${input.nextFoundation.activityId}`,
      kind: 'continue', title: `Continue: ${input.nextFoundation.title}`,
      reason: 'This is your next required activity in Touch-Typing Essentials.',
      targetKeys: [], area: 'Foundation', priority: 1,
      existingActivityId: input.nextFoundation.activityId, generate: false,
      exerciseCount: 1, estimatedMinutes: 10, target: { minAccuracy: 95, minWpm: 15 }, evidence: {},
    });
  }

  // 2) Weak keys with hysteresis
  const weak: string[] = [];
  const cleared: string[] = [];
  for (const [ch, s] of input.stats) {
    if (!input.introduced.has(ch) || ch === '\n') continue;
    const recentAcc = s.recent.accuracy;
    const enough = s.sufficient && s.recent.opportunities >= Math.min(cfg.minOpportunities, 10);
    const was = input.previouslyWeak.has(ch);
    if (!was && enough && recentAcc != null && recentAcc < cfg.weakBelow) weak.push(ch);
    else if (was) {
      if (s.recent.opportunities >= cfg.minOpportunities && recentAcc != null && recentAcc >= cfg.clearAt) cleared.push(ch);
      else weak.push(ch);
    }
  }
  // Group weak keys by finger so related keys are practised together
  const byFinger = new Map<string, string[]>();
  for (const ch of weak) {
    const f = ch === ' ' ? 'thumb' : charInfo(input.layout, ch)?.finger ?? 'other';
    const arr = byFinger.get(f) ?? []; arr.push(ch); byFinger.set(f, arr);
  }
  const groups = [...byFinger.entries()]
    .map(([f, chars]) => ({ f, chars: chars.sort(), worst: Math.min(...chars.map((c) => input.stats.get(c)?.recent.accuracy ?? 100)) }))
    .sort((a, b) => a.worst - b.worst)
    .slice(0, 3);
  for (const g of groups) {
    const keys = g.chars;
    const area = g.f === 'thumb' ? 'Space bar' : g.f === 'other' ? 'Other keys' : fingerLabel(g.f as any);
    const lesson = input.lessonForChar(keys[0]);
    const evidence = Object.fromEntries(keys.map((k) => {
      const s = input.stats.get(k)!;
      return [k, { opportunities: s.opportunities, accuracy: s.accuracy, recentAccuracy: s.recent.accuracy, attempts: s.attempts, confusions: s.confusions.slice(0, 3) }];
    }));
    out.push({
      signature: `weak:${keys.join('')}`,
      kind: 'weak-keys',
      title: `Strengthen ${keys.map(keyName).join(', ')} (${area.toLowerCase()})`,
      reason: keys.every((k) => input.previouslyWeak.has(k))
        ? `Recent accuracy on ${keys.map((k) => `${keyName(k)}: ${pct(input.stats.get(k)!.recent.accuracy)}`).join(', ')}. Keep practising until it reaches ${cfg.clearAt}% over ${cfg.minOpportunities} recent opportunities.`
        : `Recent accuracy on ${keys.map((k) => `${keyName(k)}: ${pct(input.stats.get(k)!.recent.accuracy)}`).join(', ')} is below ${cfg.weakBelow}%, based on at least ${cfg.minOpportunities} opportunities in ${cfg.minAttempts}+ completed attempts.`,
      targetKeys: keys, area, priority: g.worst < cfg.amberAt ? 1 : 2,
      existingActivityId: lesson?.activityId ?? null, generate: true,
      exerciseCount: lesson ? 3 : 2, estimatedMinutes: 10,
      target: { minAccuracy: 95, minWpm: 15 }, evidence,
    });
  }

  // 3) Recurring confusion pairs
  const confs: { exp: string; act: string; n: number; share: number }[] = [];
  for (const [ch, s] of input.stats) {
    if (!input.introduced.has(ch) || !s.sufficient || s.incorrect < 4) continue;
    const top = s.confusions[0];
    if (top && top.count >= 4 && top.count / s.incorrect >= 0.4 && !weak.includes(ch)) confs.push({ exp: ch, act: top.actual, n: top.count, share: top.count / s.incorrect });
  }
  confs.sort((a, b) => b.n - a.n);
  for (const c of confs.slice(0, 1)) {
    const keys = [c.exp, c.act].filter((k) => input.introduced.has(k) && k !== '\n');
    out.push({
      signature: `confusion:${c.exp}>${c.act}`, kind: 'confusion',
      title: `Separate ${keyName(c.exp)} and ${keyName(c.act)}`,
      reason: `${keyName(c.act)} was typed instead of ${keyName(c.exp)} ${c.n} times (${Math.round(c.share * 100)}% of the errors on that key).`,
      targetKeys: keys, area: 'Commonly confused keys', priority: 2,
      existingActivityId: null, generate: true, exerciseCount: 2, estimatedMinutes: 6,
      target: { minAccuracy: 95, minWpm: 15 }, evidence: { expected: c.exp, actual: c.act, count: c.n },
    });
  }

  // 4) Accuracy vs speed balance (needs >= 3 completed attempts)
  const recent = input.recentAttempts.slice(0, 5);
  if (recent.length >= 3) {
    const avgAcc = recent.reduce((a, b) => a + b.accuracy, 0) / recent.length;
    const avgWpm = recent.reduce((a, b) => a + b.grossWpm, 0) / recent.length;
    if (avgAcc < 95) {
      out.push({
        signature: 'accuracy:focus', kind: 'accuracy',
        title: 'Accuracy first: steady, careful rhythm',
        reason: `Your last ${recent.length} completed attempts average ${Math.round(avgAcc)}% accuracy at ${Math.round(avgWpm)} WPM. Slow down slightly until accuracy is 95% or higher.`,
        targetKeys: [], area: 'Accuracy', priority: avgWpm >= 20 ? 1 : 2,
        existingActivityId: null, generate: true, exerciseCount: 2, estimatedMinutes: 8,
        target: { minAccuracy: 95, minWpm: Math.max(10, Math.floor(avgWpm * 0.85)) }, evidence: { avgAccuracy: avgAcc, avgWpm, attempts: recent.length },
      });
    } else if (input.foundationComplete && input.fluencyNext) {
      const base = input.latestAssessment?.wpm ?? avgWpm;
      const goal = [15, 20, 25, 30, 40, 50].find((m) => m > base) ?? Math.ceil(base / 5) * 5 + 5;
      out.push({
        signature: `fluency:${goal}`, kind: 'fluency',
        title: `Fluency goal: ${goal} WPM`,
        reason: `You are averaging ${Math.round(avgWpm)} WPM at ${Math.round(avgAcc)}% accuracy. Keep accuracy at 95%+ while building towards ${goal} WPM.`,
        targetKeys: [], area: 'Fluency', priority: 3,
        existingActivityId: input.fluencyNext.activityId, generate: false, exerciseCount: 3, estimatedMinutes: 15,
        target: { minAccuracy: 95, minWpm: goal }, evidence: { avgAccuracy: avgAcc, avgWpm, assessment: input.latestAssessment },
      });
    }
  }
  return { candidates: out, weak, cleared };
}
