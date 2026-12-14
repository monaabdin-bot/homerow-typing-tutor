/**
 * Language-independent keyboard layout model.
 * A layout describes physical keys (by KeyboardEvent.code), what they produce
 * with and without Shift, and which finger is assigned. The English course uses
 * US QWERTY; the Arabic course (Phase 2) will add a layout file with the same shape
 * once the school confirms its physical Arabic layout (e.g. Arabic 101).
 */
export type Hand = 'left' | 'right';
export type FingerName = 'pinky' | 'ring' | 'middle' | 'index' | 'thumb';
export type Finger =
  | 'L-pinky' | 'L-ring' | 'L-middle' | 'L-index' | 'L-thumb'
  | 'R-thumb' | 'R-index' | 'R-middle' | 'R-ring' | 'R-pinky';

export type Row = 'number' | 'top' | 'home' | 'bottom' | 'space';

export interface KeyDef {
  /** KeyboardEvent.code, e.g. "KeyF" */
  code: string;
  /** Character produced without Shift (null for modifier/control keys) */
  base: string | null;
  /** Character produced with Shift */
  shift: string | null;
  /** Label printed on the key cap (top-level). If omitted, derived from base/shift. */
  label?: string;
  /** Mac-specific label override */
  macLabel?: string;
  /** Relative width in key units (1 = standard letter key) */
  width: number;
  finger: Finger;
  row: Row;
  /** true for F and J (tactile bumps) */
  homeBump?: boolean;
  /** Home-row anchor key for the finger */
  home?: boolean;
  /** Modifier / control key */
  control?: boolean;
}

export interface KeyboardLayout {
  id: string;
  name: string;
  language: string;
  direction: 'ltr' | 'rtl';
  rows: KeyDef[][];
}

export interface CharKeyInfo {
  char: string;
  key: KeyDef;
  needsShift: boolean;
  /** Code of the Shift key to use (opposite hand) when needsShift */
  shiftCode: string | null;
  finger: Finger;
  hand: Hand;
}

export const handOf = (f: Finger): Hand => (f.startsWith('L') ? 'left' : 'right');
export const fingerNameOf = (f: Finger): FingerName => f.split('-')[1] as FingerName;
