/** Internal, configurable proficiency benchmarks (not external exam standards). */
export interface LevelBand { code: string; label: string; minWpm: number; maxWpm: number | null; }

export const DEFAULT_LEVELS: LevelBand[] = [
  { code: 'foundation', label: 'Foundation', minWpm: 15, maxWpm: 20 },
  { code: 'developing', label: 'Developing', minWpm: 20, maxWpm: 25 },
  { code: 'proficient', label: 'Proficient', minWpm: 25, maxWpm: 30 },
  { code: 'advanced', label: 'Advanced', minWpm: 30, maxWpm: 40 },
  { code: 'fluent', label: 'Fluent', minWpm: 40, maxWpm: 50 },
  { code: 'highly-fluent', label: 'Highly Fluent', minWpm: 50, maxWpm: null },
];

export const MILESTONES = [15, 20, 25, 30, 40, 50];

export interface LevelResult { code: string; label: string; nextGoal: string; nextWpm: number | null; focus: 'accuracy' | 'speed' | 'assess'; }

export function classifyLevel(
  assessment: { wpm: number; accuracy: number } | null,
  opts: { minAccuracy?: number; levels?: LevelBand[] } = {},
): LevelResult {
  const minAcc = opts.minAccuracy ?? 95;
  const levels = opts.levels ?? DEFAULT_LEVELS;
  if (!assessment) return { code: 'not-assessed', label: 'Not Yet Assessed', nextGoal: 'Complete an independent typing assessment when your teacher opens it.', nextWpm: null, focus: 'assess' };
  const { wpm, accuracy } = assessment;
  if (accuracy < minAcc) {
    return {
      code: 'needs-improvement', label: 'Needs Improvement',
      nextGoal: `Bring accuracy up to at least ${minAcc}% before working on speed.`, nextWpm: null, focus: 'accuracy',
    };
  }
  if (wpm < levels[0].minWpm) {
    return { code: 'needs-improvement', label: 'Needs Improvement', nextGoal: `Reach ${levels[0].minWpm} WPM while keeping ${minAcc}% accuracy.`, nextWpm: levels[0].minWpm, focus: 'speed' };
  }
  const band = [...levels].reverse().find((b) => wpm >= b.minWpm)!;
  const next = levels.find((b) => b.minWpm > wpm);
  return {
    code: band.code, label: band.label,
    nextGoal: next ? `Reach ${next.minWpm} WPM with at least ${minAcc}% accuracy.` : `Maintain over ${band.minWpm} WPM with ${minAcc}%+ accuracy across longer passages.`,
    nextWpm: next?.minWpm ?? null, focus: 'speed',
  };
}
