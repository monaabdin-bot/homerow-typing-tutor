/**
 * Character-set utilities: normalisation, key-name mapping and validation of
 * exercise text against the cumulative set of introduced characters.
 *
 * Counting rule (documented): every Unicode code point of the NFC-normalised
 * reference text is one assessed character, including Space and intentional
 * line breaks (LF). CRLF/CR are normalised to LF. Invisible control/format marks
 * (e.g. zero-width joiners, BOM) are stripped and never counted. The Arabic
 * course will reuse this rule; Arabic-specific normalisation (e.g. lam-alef
 * entered as two keystrokes) is defined in docs/ARABIC_PLAN.md before seeding.
 */

const INVISIBLE = /[​-‏‪-‮⁠-⁤﻿­]/g;

export function normaliseText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE, '')
    .normalize('NFC');
}

/** Clean imported lesson text: normalise, remove trailing whitespace on each line
 * and at the end, but keep intentional internal newlines. */
export function cleanImportedText(raw: string): string {
  return normaliseText(raw)
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '')
    .replace(/^\s+/, '');
}

export const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Map a curriculum "new key" token to the characters it introduces. */
export function charsForKeyToken(token: string): string[] {
  switch (token) {
    case 'Space': return [' '];
    case 'Enter': return ['\n'];
    case 'Left Shift':
    case 'Right Shift':
      return UPPERCASE.split('');
    default:
      return token.length === 1 ? [token] : [];
  }
}

export interface ValidationIssue {
  kind: 'disallowed' | 'empty' | 'trailing-whitespace' | 'double-space' | 'length';
  message: string;
  chars?: string[];
  positions?: number[];
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
  length: number;
  newKeyExposure: Record<string, number>;
}

export function describeChar(c: string): string {
  if (c === ' ') return 'Space';
  if (c === '\n') return 'Enter (line break)';
  if (c === '\t') return 'Tab';
  return c;
}

export function validateText(
  text: string,
  allowed: Set<string>,
  opts: { newChars?: string[]; minLength?: number; maxLength?: number } = {},
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const t = text;
  if (!t.length) issues.push({ kind: 'empty', message: 'Text is empty.' });
  const bad = new Map<string, number[]>();
  [...t].forEach((c, i) => {
    if (!allowed.has(c)) {
      const arr = bad.get(c) ?? [];
      arr.push(i);
      bad.set(c, arr);
    }
  });
  if (bad.size) {
    issues.push({
      kind: 'disallowed',
      message: `Contains characters not yet introduced: ${[...bad.keys()].map(describeChar).join(', ')}.`,
      chars: [...bad.keys()],
      positions: [...bad.values()].flat().slice(0, 50),
    });
  }
  if (/[ \t]+$/.test(t) || /[ \t]+\n/.test(t)) {
    issues.push({ kind: 'trailing-whitespace', message: 'Trailing spaces at the end of a line would be hidden from students.' });
  }
  if (opts.minLength && t.length < opts.minLength) {
    issues.push({ kind: 'length', message: `Text is shorter than ${opts.minLength} characters (${t.length}).` });
  }
  if (opts.maxLength && t.length > opts.maxLength) {
    issues.push({ kind: 'length', message: `Text is longer than ${opts.maxLength} characters (${t.length}).` });
  }
  const exposure: Record<string, number> = {};
  for (const c of opts.newChars ?? []) exposure[c] = [...t].filter((x) => x === c).length;
  return { ok: issues.filter((i) => i.kind !== 'length').length === 0, issues, length: [...t].length, newKeyExposure: exposure };
}

/** Group a set of characters into readable categories (for UI chips). */
export function summariseSet(set: Iterable<string>): { lower: string[]; upper: string[]; digits: string[]; symbols: string[]; whitespace: string[] } {
  const out = { lower: [] as string[], upper: [] as string[], digits: [] as string[], symbols: [] as string[], whitespace: [] as string[] };
  for (const c of set) {
    if (/[a-z]/.test(c)) out.lower.push(c);
    else if (/[A-Z]/.test(c)) out.upper.push(c);
    else if (/[0-9]/.test(c)) out.digits.push(c);
    else if (c === ' ' || c === '\n') out.whitespace.push(c);
    else out.symbols.push(c);
  }
  for (const k of Object.keys(out) as (keyof typeof out)[]) out[k].sort();
  return out;
}
