import { memo } from 'react';
import { US_QWERTY, charInfo, type KeyDef, type Finger, type KeyboardLayout } from '@homerow/core';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

function keyLabel(k: KeyDef): { main: string; sub?: string } {
  if (k.control || k.code === 'Enter' || k.code === 'Space') return { main: (isMac && k.macLabel) || k.label || '' };
  if (k.base && /[a-z]/.test(k.base)) return { main: k.base.toUpperCase() };
  return { main: k.base ?? '', sub: k.shift ?? undefined };
}

export interface HeatInfo { band: 'green' | 'amber' | 'red' | 'grey'; filteredOut?: boolean; label?: string; }

interface Props {
  layout?: KeyboardLayout;
  nextChar?: string | null;
  pressed?: { code: string; wrong: boolean } | null;
  introduced?: Set<string> | null; // dim keys not yet introduced
  heat?: Record<string, HeatInfo> | null; // by key code
  selectedCode?: string | null;
  onSelect?: (code: string) => void;
  ariaLabel?: string;
}

const HEAT_ICON: Record<string, string> = { green: '✓', amber: '!', red: '✕', grey: '–' };
const HEAT_TEXT: Record<string, string> = { green: 'mastered (95%+)', amber: 'developing (80–94%)', red: 'needs practice (below 80%)', grey: 'not introduced or not enough practice yet' };

export const Keyboard = memo(function Keyboard({ layout = US_QWERTY, nextChar, pressed, introduced, heat, selectedCode, onSelect, ariaLabel }: Props) {
  const info = nextChar != null ? charInfo(layout, nextChar) : null;
  const heatMode = !!heat;
  return (
    <div className={`kb ${heatMode ? 'heat' : ''}`} role={heatMode ? 'group' : 'img'} aria-label={ariaLabel ?? (heatMode ? 'Keyboard mastery map' : 'Keyboard guide')}>
      {layout.rows.map((row, ri) => (
        <div className="kb-row" key={ri}>
          {row.map((k) => {
            const { main, sub } = keyLabel(k);
            const cls = ['kb-key'];
            if (!heatMode) cls.push(`f-${k.finger}`);
            if (k.control) cls.push('ctrl');
            if (k.homeBump) cls.push('bump');
            const isNext = info && info.key.code === k.code;
            const isShift = info?.needsShift && info.shiftCode === k.code;
            if (isNext) cls.push('next');
            if (isShift) cls.push('shift-next');
            if (pressed && pressed.code === k.code) cls.push('pressed', pressed.wrong ? 'wrong' : '');
            if (!heatMode && introduced && !isNext && !isShift) {
              const intro = (k.base && introduced.has(k.base)) || (k.shift && introduced.has(k.shift)) || (k.code.startsWith('Shift') && [...introduced].some((c) => /[A-Z]/.test(c)));
              if (!intro) cls.push('dim');
            }
            const h = heat?.[k.code];
            if (h) { cls.push(`h-${h.band}`); if (h.filteredOut) cls.push('filtered-out'); }
            if (heatMode && selectedCode === k.code) cls.push('selected');
            const style = { ['--w' as any]: k.width };
            if (heatMode && k.base && !k.control) {
              return (
                <button key={k.code} type="button" className={cls.join(' ')} style={style} onClick={() => onSelect?.(k.code)}
                  aria-label={`${main || k.label} — ${h ? HEAT_TEXT[h.band] : HEAT_TEXT.grey}`} aria-pressed={selectedCode === k.code}>
                  {sub && <span className="sub">{sub}</span>}
                  {main}
                  <span className="hicon" aria-hidden="true">{HEAT_ICON[h?.band ?? 'grey']}</span>
                </button>
              );
            }
            return (
              <div key={k.code} className={cls.join(' ')} style={style} aria-hidden="true">
                {sub && <span className="sub">{sub}</span>}
                {main}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
});

const FINGER_WORDS: Record<Finger, string> = {
  'L-pinky': 'left little finger', 'L-ring': 'left ring finger', 'L-middle': 'left middle finger', 'L-index': 'left index finger', 'L-thumb': 'thumb',
  'R-thumb': 'thumb', 'R-index': 'right index finger', 'R-middle': 'right middle finger', 'R-ring': 'right ring finger', 'R-pinky': 'right little finger',
};

export function fingerHint(ch: string | null | undefined, layout: KeyboardLayout = US_QWERTY): string {
  if (ch == null) return '';
  const info = charInfo(layout, ch);
  if (!info) return '';
  const keyName = ch === ' ' ? 'Space' : ch === '\n' ? (isMac ? 'Return' : 'Enter') : /[a-zA-Z]/.test(ch) ? ch.toUpperCase() : ch;
  const finger = ch === ' ' ? 'thumb' : FINGER_WORDS[info.finger];
  if (info.needsShift) {
    const shiftSide = info.shiftCode === 'ShiftLeft' ? 'left' : 'right';
    return `${keyName}: hold the ${shiftSide} Shift with your ${shiftSide} little finger, press with your ${finger}`;
  }
  return `${keyName}: ${finger}`;
}

/** Stylised hands; fingers coloured like the keyboard. */
export const Hands = memo(function Hands({ nextChar, layout = US_QWERTY }: { nextChar?: string | null; layout?: KeyboardLayout }) {
  const info = nextChar != null ? charInfo(layout, nextChar) : null;
  const active = new Set<string>();
  if (info) {
    if (nextChar === ' ') { active.add('L-thumb'); active.add('R-thumb'); }
    else active.add(info.finger);
    if (info.needsShift) active.add(info.shiftCode === 'ShiftLeft' ? 'L-pinky' : 'R-pinky');
  }
  return (
    <div className="hands" aria-hidden="true">
      <Hand side="L" active={active} />
      <Hand side="R" active={active} />
    </div>
  );
});

const FINGERS: { f: string; x: number; y: number; w: number; h: number; r: number; var: string }[] = [
  { f: 'pinky', x: 18, y: 52, w: 24, h: 64, r: -10, var: '--f-pinky' },
  { f: 'ring', x: 48, y: 24, w: 26, h: 86, r: -4, var: '--f-ring' },
  { f: 'middle', x: 80, y: 12, w: 27, h: 94, r: 0, var: '--f-middle' },
  { f: 'index', x: 113, y: 26, w: 26, h: 82, r: 5, var: '--f-index' },
  { f: 'thumb', x: 150, y: 92, w: 26, h: 60, r: 40, var: '--f-thumb' },
];

function Hand({ side, active }: { side: 'L' | 'R'; active: Set<string> }) {
  return (
    <div className="hand">
      <svg viewBox="0 0 200 175" role="presentation">
        <g transform={side === 'R' ? 'translate(200,0) scale(-1,1)' : undefined}>
          <path d="M16 104 Q14 168 70 172 L124 172 Q160 168 166 132 L170 104 Q120 96 16 104 Z" fill="var(--surface-3)" stroke="var(--border-strong)" strokeWidth="2" />
          {FINGERS.map((fg) => {
            const on = active.has(`${side}-${fg.f}`);
            return (
              <rect key={fg.f} className={`finger ${on ? 'active' : ''}`} x={fg.x} y={fg.y - (on ? 6 : 0)} width={fg.w} height={fg.h} rx={fg.w / 2}
                transform={`rotate(${fg.r} ${fg.x + fg.w / 2} ${fg.y + fg.h})`} fill={`var(${fg.var})`} stroke={on ? 'var(--brand)' : 'var(--border-strong)'} strokeWidth={on ? 4 : 2} />
            );
          })}
        </g>
      </svg>
      <div className="hand-label">{side === 'L' ? 'Left hand' : 'Right hand'}</div>
    </div>
  );
}
