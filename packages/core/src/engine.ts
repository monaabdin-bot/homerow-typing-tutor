/**
 * Typing engine — a pure, framework-independent state machine.
 *
 * The browser layer translates DOM events into engine calls:
 *   - typeChar(ch, now)  for each character the user produced (from beforeinput/input)
 *   - attemptCorrection(now) when Backspace/Delete is pressed
 * The engine never changes case, accents or punctuation of the input.
 * A wrong character advances one position and stays recorded (drill mode).
 * In 'free' mode (original writing) the engine is not used.
 */
import { normaliseText } from './charset.js';
import type { Keystroke } from './scoring.js';

export interface EngineOptions {
  allowCorrections: boolean;
}

export interface EngineState {
  reference: string[]; // code points
  position: number;
  keystrokes: Keystroke[];
  /** Per position the typed char (or undefined) */
  typed: (string | undefined)[];
  correctionsAttempted: number;
  correctionsMade: number;
  startedAt: number | null; // first keystroke (ms, monotonic, pause-adjusted)
  finishedAt: number | null;
  pausedMs: number;
  pauseStartedAt: number | null;
}

export class TypingEngine {
  readonly opts: EngineOptions;
  state: EngineState;

  constructor(reference: string, opts: Partial<EngineOptions> = {}) {
    this.opts = { allowCorrections: false, ...opts };
    const ref = [...normaliseText(reference)];
    this.state = {
      reference: ref,
      position: 0,
      keystrokes: [],
      typed: new Array(ref.length).fill(undefined),
      correctionsAttempted: 0,
      correctionsMade: 0,
      startedAt: null,
      finishedAt: null,
      pausedMs: 0,
      pauseStartedAt: null,
    };
  }

  get done(): boolean { return this.state.position >= this.state.reference.length; }
  get expected(): string | undefined { return this.state.reference[this.state.position]; }
  get length(): number { return this.state.reference.length; }

  private clock(now: number): number { return now - this.state.pausedMs; }

  /** Feed one or more characters. Returns the keystrokes recorded. */
  typeText(text: string, now: number): Keystroke[] {
    const out: Keystroke[] = [];
    for (const ch of [...normaliseText(text)]) {
      const k = this.typeChar(ch, now);
      if (k) out.push(k);
    }
    return out;
  }

  typeChar(ch: string, now: number): Keystroke | null {
    if (this.done) return null;
    if (this.state.pauseStartedAt != null) this.resume(now);
    const i = this.state.position;
    const expected = this.state.reference[i];
    const t = this.clock(now);
    if (this.state.startedAt == null) this.state.startedAt = t;
    const k: Keystroke = { i, expected, actual: ch, correct: ch === expected, t: t - this.state.startedAt };
    this.state.keystrokes.push(k);
    this.state.typed[i] = ch;
    this.state.position += 1;
    if (this.done) this.state.finishedAt = t;
    return k;
  }

  /** Backspace. In drills it is blocked (counted as an attempt only, for information). */
  attemptCorrection(): boolean {
    this.state.correctionsAttempted += 1;
    if (!this.opts.allowCorrections || this.state.position === 0) return false;
    this.state.position -= 1;
    this.state.typed[this.state.position] = undefined;
    // Keep the history of keystrokes for analytics but mark correction
    this.state.correctionsMade += 1;
    return true;
  }

  pause(now: number) {
    if (this.state.pauseStartedAt == null && this.state.startedAt != null && !this.done) this.state.pauseStartedAt = now;
  }

  resume(now: number) {
    if (this.state.pauseStartedAt != null) {
      this.state.pausedMs += now - this.state.pauseStartedAt;
      this.state.pauseStartedAt = null;
    }
  }

  get errors(): number { return this.state.keystrokes.filter((k) => !k.correct).length; }
  get correctCount(): number { return this.state.keystrokes.filter((k) => k.correct).length; }

  /** Elapsed time (first → last assessed char), or up to `now` while active. */
  elapsed(now?: number): number {
    const ks = this.state.keystrokes;
    if (!ks.length) return 0;
    if (this.done || now == null) return ks[ks.length - 1].t;
    const paused = this.state.pauseStartedAt != null ? now - this.state.pauseStartedAt : 0;
    return Math.max(ks[ks.length - 1].t, this.clock(now) - paused - (this.state.startedAt ?? 0));
  }
}

/**
 * Key-repeat filter: decides whether a keydown should be suppressed.
 * Auto-repeat (holding a key) produces keydown events with `repeat: true`;
 * deliberate double letters ("ll") produce separate presses with repeat=false.
 */
export function isAutoRepeat(e: { repeat: boolean }): boolean {
  return e.repeat === true;
}

/** Keys that never count as typed characters. */
export const NON_CHAR_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'ContextMenu', 'Fn', 'AltGraph', 'NumLock', 'ScrollLock', 'Dead', 'Unidentified',
]);
