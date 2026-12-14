import type { CharKeyInfo, Finger, KeyDef, KeyboardLayout } from './types.js';
import { handOf } from './types.js';

const k = (code: string, base: string | null, shift: string | null, finger: Finger, row: KeyDef['row'], extra: Partial<KeyDef> = {}): KeyDef => ({
  code, base, shift, finger, row, width: 1, ...extra,
});

/**
 * US QWERTY (ANSI) with standard touch-typing finger assignments.
 * 1, Q, A, Z, ` → left little; 2 W S X → left ring; 3 E D C → left middle;
 * 4 5 R T F G V B → left index; 6 7 Y U H J N M → right index;
 * 8 I K , → right middle; 9 O L . → right ring; 0 - = P [ ] \ ; ' / → right little.
 */
export const US_QWERTY: KeyboardLayout = {
  id: 'us-qwerty',
  name: 'US English (QWERTY)',
  language: 'en',
  direction: 'ltr',
  rows: [
    [
      k('Backquote', '`', '~', 'L-pinky', 'number'),
      k('Digit1', '1', '!', 'L-pinky', 'number'),
      k('Digit2', '2', '@', 'L-ring', 'number'),
      k('Digit3', '3', '#', 'L-middle', 'number'),
      k('Digit4', '4', '$', 'L-index', 'number'),
      k('Digit5', '5', '%', 'L-index', 'number'),
      k('Digit6', '6', '^', 'R-index', 'number'),
      k('Digit7', '7', '&', 'R-index', 'number'),
      k('Digit8', '8', '*', 'R-middle', 'number'),
      k('Digit9', '9', '(', 'R-ring', 'number'),
      k('Digit0', '0', ')', 'R-pinky', 'number'),
      k('Minus', '-', '_', 'R-pinky', 'number'),
      k('Equal', '=', '+', 'R-pinky', 'number'),
      k('Backspace', null, null, 'R-pinky', 'number', { label: 'Backspace', macLabel: 'delete', width: 2, control: true }),
    ],
    [
      k('Tab', null, null, 'L-pinky', 'top', { label: 'Tab', width: 1.5, control: true }),
      k('KeyQ', 'q', 'Q', 'L-pinky', 'top'),
      k('KeyW', 'w', 'W', 'L-ring', 'top'),
      k('KeyE', 'e', 'E', 'L-middle', 'top'),
      k('KeyR', 'r', 'R', 'L-index', 'top'),
      k('KeyT', 't', 'T', 'L-index', 'top'),
      k('KeyY', 'y', 'Y', 'R-index', 'top'),
      k('KeyU', 'u', 'U', 'R-index', 'top'),
      k('KeyI', 'i', 'I', 'R-middle', 'top'),
      k('KeyO', 'o', 'O', 'R-ring', 'top'),
      k('KeyP', 'p', 'P', 'R-pinky', 'top'),
      k('BracketLeft', '[', '{', 'R-pinky', 'top'),
      k('BracketRight', ']', '}', 'R-pinky', 'top'),
      k('Backslash', '\\', '|', 'R-pinky', 'top', { width: 1.5 }),
    ],
    [
      k('CapsLock', null, null, 'L-pinky', 'home', { label: 'Caps Lock', macLabel: 'caps lock', width: 1.75, control: true }),
      k('KeyA', 'a', 'A', 'L-pinky', 'home', { home: true }),
      k('KeyS', 's', 'S', 'L-ring', 'home', { home: true }),
      k('KeyD', 'd', 'D', 'L-middle', 'home', { home: true }),
      k('KeyF', 'f', 'F', 'L-index', 'home', { home: true, homeBump: true }),
      k('KeyG', 'g', 'G', 'L-index', 'home'),
      k('KeyH', 'h', 'H', 'R-index', 'home'),
      k('KeyJ', 'j', 'J', 'R-index', 'home', { home: true, homeBump: true }),
      k('KeyK', 'k', 'K', 'R-middle', 'home', { home: true }),
      k('KeyL', 'l', 'L', 'R-ring', 'home', { home: true }),
      k('Semicolon', ';', ':', 'R-pinky', 'home', { home: true }),
      k('Quote', "'", '"', 'R-pinky', 'home'),
      k('Enter', '\n', null, 'R-pinky', 'home', { label: 'Enter', macLabel: 'return', width: 2.25, control: false }),
    ],
    [
      k('ShiftLeft', null, null, 'L-pinky', 'bottom', { label: 'Shift', macLabel: 'shift', width: 2.25, control: true }),
      k('KeyZ', 'z', 'Z', 'L-pinky', 'bottom'),
      k('KeyX', 'x', 'X', 'L-ring', 'bottom'),
      k('KeyC', 'c', 'C', 'L-middle', 'bottom'),
      k('KeyV', 'v', 'V', 'L-index', 'bottom'),
      k('KeyB', 'b', 'B', 'L-index', 'bottom'),
      k('KeyN', 'n', 'N', 'R-index', 'bottom'),
      k('KeyM', 'm', 'M', 'R-index', 'bottom'),
      k('Comma', ',', '<', 'R-middle', 'bottom'),
      k('Period', '.', '>', 'R-ring', 'bottom'),
      k('Slash', '/', '?', 'R-pinky', 'bottom'),
      k('ShiftRight', null, null, 'R-pinky', 'bottom', { label: 'Shift', macLabel: 'shift', width: 2.75, control: true }),
    ],
    [
      k('ControlLeft', null, null, 'L-pinky', 'space', { label: 'Ctrl', macLabel: 'control', width: 1.5, control: true }),
      k('MetaLeft', null, null, 'L-thumb', 'space', { label: 'Win', macLabel: '⌘', width: 1.25, control: true }),
      k('AltLeft', null, null, 'L-thumb', 'space', { label: 'Alt', macLabel: 'option', width: 1.25, control: true }),
      k('Space', ' ', null, 'R-thumb', 'space', { label: 'Space', width: 6.25 }),
      k('AltRight', null, null, 'R-thumb', 'space', { label: 'Alt', macLabel: 'option', width: 1.25, control: true }),
      k('MetaRight', null, null, 'R-thumb', 'space', { label: 'Win', macLabel: '⌘', width: 1.25, control: true }),
      k('ControlRight', null, null, 'R-pinky', 'space', { label: 'Ctrl', macLabel: 'control', width: 1.5, control: true }),
    ],
  ],
};

export function allKeys(layout: KeyboardLayout): KeyDef[] {
  return layout.rows.flat();
}

const charIndexCache = new WeakMap<KeyboardLayout, Map<string, CharKeyInfo>>();

/** Map a character to the key, Shift requirement and finger used to type it. */
export function charInfo(layout: KeyboardLayout, ch: string): CharKeyInfo | null {
  let idx = charIndexCache.get(layout);
  if (!idx) {
    idx = new Map();
    for (const key of allKeys(layout)) {
      if (key.base && !idx.has(key.base)) {
        idx.set(key.base, { char: key.base, key, needsShift: false, shiftCode: null, finger: key.finger, hand: handOf(key.finger) });
      }
      if (key.shift && !idx.has(key.shift)) {
        const hand = handOf(key.finger);
        idx.set(key.shift, {
          char: key.shift, key, needsShift: true,
          // Opposite-hand Shift rule
          shiftCode: hand === 'left' ? 'ShiftRight' : 'ShiftLeft',
          finger: key.finger, hand,
        });
      }
    }
    charIndexCache.set(layout, idx);
  }
  return idx.get(ch) ?? null;
}

/** Return the base (unshifted) character of the physical key that types `ch`. */
export function baseKeyChar(layout: KeyboardLayout, ch: string): string {
  const info = charInfo(layout, ch);
  return info?.key.base ?? ch;
}

/** Physical key code → expected character (used by the layout readiness check). */
export function expectedCharForCode(layout: KeyboardLayout, code: string, shift: boolean): string | null {
  const key = allKeys(layout).find((x) => x.code === code);
  if (!key) return null;
  return shift ? key.shift : key.base;
}

export const LAYOUTS: Record<string, KeyboardLayout> = { 'us-qwerty': US_QWERTY };
