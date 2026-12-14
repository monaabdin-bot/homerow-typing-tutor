/**
 * Deterministic targeted-drill generator (no AI service required).
 * Produces ~100-character exercises that mix weak keys with already-mastered
 * keys, progressing from key patterns to real words (and short phrases when
 * capitals/punctuation are permitted). Output is ALWAYS validated against the
 * permitted character set; characters outside it are never emitted.
 */
import { ALL_WORDS } from './wordbank.js';

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export interface GenerateOptions {
  targets: string[]; // weak characters (case-sensitive)
  allowed: Set<string>; // permitted characters (cumulative introduced set)
  seed: string;
  length?: number; // approximate target length (default 100)
  stage?: 'patterns' | 'words' | 'mixed' | 'sentences';
  wordBank?: string[];
}

export interface GeneratedDrill { text: string; targets: string[]; usedWords: string[]; valid: boolean; }

const pick = <T,>(rng: () => number, arr: T[]): T => arr[Math.floor(rng() * arr.length)];

export function generateDrill(opts: GenerateOptions): GeneratedDrill {
  const rng = mulberry32(hashSeed(opts.seed + '|' + opts.targets.join('')));
  const L = opts.length ?? 100;
  const allowed = opts.allowed;
  const stage = opts.stage ?? 'mixed';
  const targets = opts.targets.filter((c) => allowed.has(c) && c !== ' ' && c !== '\n');
  if (!targets.length || !allowed.has(' ')) return { text: '', targets: [], usedWords: [], valid: false };

  const lowerTargets = [...new Set(targets.map((c) => (/[A-Z]/.test(c) ? c.toLowerCase() : c)).filter((c) => /[a-z;]/.test(c) && allowed.has(c)))];
  const upperTargets = targets.filter((c) => /[A-Z]/.test(c));
  const digitTargets = targets.filter((c) => /[0-9]/.test(c));
  const symbolTargets = targets.filter((c) => /[^a-zA-Z0-9]/.test(c));

  const companions = [...allowed].filter((c) => /[a-z]/.test(c) && !lowerTargets.includes(c));
  const homeCompanions = companions.filter((c) => 'asdfjkl'.includes(c));
  const comp = homeCompanions.length ? homeCompanions : companions.length ? companions : lowerTargets;

  const tokens: string[] = [];
  let len = 0;
  const push = (tok: string) => { tokens.push(tok); len += tok.length + 1; };
  const patternBudget = stage === 'patterns' ? L : stage === 'words' || stage === 'sentences' ? Math.round(L * 0.15) : Math.round(L * 0.4);

  // 1) Key patterns (weak key + mastered companion keys)
  const patternChars = [...lowerTargets, ...digitTargets, ...symbolTargets.filter((s) => s !== ',' && s !== '.')];
  while (len < patternBudget && patternChars.length) {
    const t = pick(rng, patternChars);
    const c = pick(rng, comp.length ? comp : [t]);
    const forms = [t + t, t + c, c + t, t + c + t, c + t + c, t + t + c, t];
    if (/[0-9]/.test(t)) {
      const d = pick(rng, digitTargets.length ? digitTargets : [t]);
      forms.splice(0, forms.length, t + d, d + t, t + t + d, t + d + t);
    }
    push(pick(rng, forms));
  }

  // 2) Real words containing weak keys, built only from permitted characters
  const bank = (opts.wordBank ?? ALL_WORDS).filter((w) => [...w].every((ch) => allowed.has(ch)));
  const withTargets = bank.filter((w) => lowerTargets.some((t) => w.includes(t)));
  const words = withTargets.length ? withTargets : [];
  const used: string[] = [];
  const canCap = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].some((c) => allowed.has(c));
  const canComma = allowed.has(',');
  const canStop = allowed.has('.');
  let sentenceStart = true;
  let guard = 0;
  const counts = new Map<string, number>();
  let last = '';
  const punctTarget = symbolTargets.some((t) => t === ',' || t === '.');
  while (len < L && words.length && guard++ < 200) {
    let w = pick(rng, words);
    if ((w === last || (counts.get(w) ?? 0) >= 2) && words.length > 3) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
    last = w;
    used.push(w);
    // Capitals: emphasise weak uppercase letters, else capitalise sentence starts when permitted
    const cap = w[0].toUpperCase();
    if (upperTargets.length && upperTargets.includes(cap) && allowed.has(cap) && rng() < 0.7) w = cap + w.slice(1);
    else if ((stage === 'sentences' || stage === 'mixed') && sentenceStart && canCap && canStop && allowed.has(cap)) w = cap + w.slice(1);
    sentenceStart = false;
    const pStop = symbolTargets.includes('.') ? 0.3 : 0.12;
    const pComma = symbolTargets.includes(',') ? 0.3 : 0.1;
    if ((stage !== 'patterns' || punctTarget) && canStop && rng() < pStop && len > 12) { w += '.'; sentenceStart = true; }
    else if ((stage !== 'patterns' || punctTarget) && canComma && rng() < pComma) w += ',';
    push(w);
  }
  // Fill with patterns if no words fit
  guard = 0;
  while (len < L && guard++ < 100) {
    const t = pick(rng, patternChars.length ? patternChars : lowerTargets.length ? lowerTargets : upperTargets);
    if (!t) break;
    const c = pick(rng, comp);
    push(/[A-Z]/.test(t) ? t + c : pick(rng, [t + c, c + t, t + t + c]));
  }
  // Upper-case drills without words
  for (const u of upperTargets) if (allowed.has(u) && !tokens.some((x) => x.includes(u))) tokens.push(u + pick(rng, comp));

  let text = tokens.join(' ').trim();
  // End cleanly with a full stop if sentences are in play
  if (canStop && (stage === 'sentences' || stage === 'mixed') && /[a-zA-Z]$/.test(text) && tokens.some((t) => t.endsWith('.'))) text += '.';
  text = text.replace(/[,]$/, '');
  const valid = [...text].every((ch) => allowed.has(ch)) && text.length > 0;
  return { text: valid ? text : '', targets, usedWords: [...new Set(used)], valid };
}
