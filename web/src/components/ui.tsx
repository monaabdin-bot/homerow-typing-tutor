import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { ApiError } from '../lib/api';

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async () => {
    setLoading(true);
    try { setData(await fnRef.current()); setError(null); } catch (e) { setError(e instanceof ApiError ? e.message : String(e)); }
    setLoading(false);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, deps);
  return { data, error, loading, reload, setData };
}

export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <div className="center" role="status"><div className="row"><div className="spinner" /><span className="muted">{label}…</span></div></div>
);
export const ErrorBox = ({ error, onRetry }: { error: string; onRetry?: () => void }) => (
  <div className="notice err" role="alert"><Icon name="alert" /><div className="grow">{error}</div>{onRetry && <button className="btn sm" onClick={onRetry}>Try again</button>}</div>
);

export function Stat({ label, value, unit, hint }: { label: string; value: ReactNode; unit?: string; hint?: ReactNode }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="value">{value}{unit && <small>{unit}</small>}</span>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Ring({ value, size = 112, stroke = 10, label, sub, color = 'var(--accent)', track = 'var(--surface-3)' }: { value: number; size?: number; stroke?: number; label?: ReactNode; sub?: ReactNode; color?: string; track?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={`${Math.round(v)} percent`}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} />
      </svg>
      <div className="ring-label"><b>{label ?? `${Math.round(v)}%`}</b>{sub && <span className="subtle">{sub}</span>}</div>
    </div>
  );
}

export const Bar = ({ value, label }: { value: number; label?: string }) => (
  <div className="bar" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} aria-label={label}><span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
);

export function Dots({ n, of, label }: { n: number; of: number; label?: string }) {
  return (
    <span className="dots" role="img" aria-label={label ?? `${Math.min(n, of)} of ${of} successful attempts`}>
      {Array.from({ length: of }, (_, i) => <span key={i} className={`dot ${i < n ? 'on' : ''}`} />)}
    </span>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="row between" style={{ marginBottom: 16 }}>
          <h2>{title}</h2>
          <button className="btn ghost icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>{t.label}</button>)}
    </div>
  );
}

export function Seg<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.id} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  );
}

/** Accessible two-series line chart with a data table for screen readers. */
export function LineChart({ points, height = 180, aLabel = 'Speed (WPM)', bLabel = 'Accuracy (%)' }: { points: { x: string; a: number | null; b?: number | null }[]; height?: number; aLabel?: string; bLabel?: string }) {
  if (points.length < 2) return <div className="empty">Complete a few more attempts to see your trend.</div>;
  const W = 640, H = height, pl = 34, pr = 34, pt = 10, pb = 24;
  const as = points.map((p) => p.a ?? 0);
  const amax = Math.max(20, Math.ceil(Math.max(...as) / 10) * 10);
  const bmin = 50, bmax = 100;
  const x = (i: number) => pl + (i * (W - pl - pr)) / (points.length - 1);
  const ya = (v: number) => pt + (1 - v / amax) * (H - pt - pb);
  const yb = (v: number) => pt + (1 - (Math.max(bmin, v) - bmin) / (bmax - bmin)) * (H - pt - pb);
  const pathA = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${ya(p.a ?? 0)}`).join(' ');
  const hasB = points.some((p) => p.b != null);
  const pathB = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${yb(p.b ?? bmin)}`).join(' ');
  const every = Math.ceil(points.length / 6);
  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${aLabel}${hasB ? ` and ${bLabel}` : ''} over time`}>
        {[0, 0.5, 1].map((f) => <line key={f} className="gridl" x1={pl} x2={W - pr} y1={pt + f * (H - pt - pb)} y2={pt + f * (H - pt - pb)} />)}
        <text x={4} y={pt + 4}>{amax}</text><text x={4} y={H - pb}>0</text>
        {hasB && <><text x={W - pr + 4} y={pt + 4}>100%</text><text x={W - pr + 4} y={H - pb}>50%</text></>}
        <path className="l1" d={pathA} />
        {hasB && <path className="l2" d={pathB} />}
        {points.map((p, i) => <circle key={i} className="p1" cx={x(i)} cy={ya(p.a ?? 0)} r={3} />)}
        {points.map((p, i) => (i % every === 0 || i === points.length - 1) && <text key={`t${i}`} x={x(i)} y={H - 6} textAnchor="middle">{p.x}</text>)}
      </svg>
      <figcaption className="legend" style={{ marginTop: 6 }}>
        <span><i style={{ background: 'var(--brand)' }} />{aLabel}</span>
        {hasB && <span><i style={{ background: 'var(--accent)' }} />{bLabel} (dashed)</span>}
      </figcaption>
      <table className="sr-only"><caption>{aLabel} over time</caption><thead><tr><th>Date</th><th>{aLabel}</th>{hasB && <th>{bLabel}</th>}</tr></thead>
        <tbody>{points.map((p, i) => <tr key={i}><td>{p.x}</td><td>{p.a == null ? '—' : Math.round(p.a)}</td>{hasB && <td>{p.b == null ? '—' : Math.round(p.b)}</td>}</tr>)}</tbody></table>
    </figure>
  );
}

export function Toast({ children, onDone, ms = 6000 }: { children: ReactNode; onDone: () => void; ms?: number }) {
  useEffect(() => { const t = setTimeout(onDone, ms); return () => clearTimeout(t); }, [onDone, ms]);
  return <div className="toast" role="status">{children}</div>;
}

export const PRIORITY_LABEL: Record<number, string> = { 1: 'High priority', 2: 'Recommended', 3: 'When you are ready' };
