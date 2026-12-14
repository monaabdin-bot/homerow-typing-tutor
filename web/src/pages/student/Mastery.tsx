import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { US_QWERTY, allKeys, describeChar, fingerLabel, type KeyDef } from '@homerow/core';
import { get, post, fmt0, fmt1, ApiError } from '../../lib/api';
import { useLoad, Loading, ErrorBox, Bar } from '../../components/ui';
import { Keyboard, type HeatInfo } from '../../components/Keyboard';
import { Icon } from '../../components/Icon';

type Filter = 'all' | 'home' | 'top' | 'bottom' | 'number' | 'left' | 'right' | 'capitals' | 'punctuation' | 'maths' | `finger:${string}`;

export default function Mastery() {
  return (
    <div className="stack lg">
      <div>
        <h1>My Keyboard Mastery</h1>
        <p className="muted">How accurately you type each key, based on the keys you were asked to type. A key gets a colour only after enough practice.</p>
      </div>
      <MasteryView />
    </div>
  );
}

export function MasteryView({ studentId, classId }: { studentId?: string; classId?: string }) {
  const { data, error, loading, reload } = useLoad(() => (classId ? get(`/api/teacher/classes/${classId}/heatmap`) : get(`/api/heatmap${studentId ? `?studentId=${studentId}` : ''}`)), [studentId, classId]);
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const navigate = useNavigate();
  const cfg = data?.config ?? { greenAt: 95, amberAt: 80, minOpportunities: 20 };

  const charMap = useMemo(() => new Map<string, any>((data?.keys ?? []).map((k: any) => [k.char, k])), [data]);

  const keyPass = (k: KeyDef): boolean => {
    switch (filter) {
      case 'all': return true;
      case 'home': case 'top': case 'bottom': case 'number': return k.row === filter;
      case 'left': return k.finger.startsWith('L');
      case 'right': return k.finger.startsWith('R');
      case 'capitals': return !!k.shift && /[A-Z]/.test(k.shift);
      case 'punctuation': return [',', '.', ';', "'", '/'].includes(k.base ?? '') ;
      case 'maths': return ['Equal', 'Minus', 'Slash', 'Digit5', 'Digit8', 'Digit9', 'Digit0', 'Period'].includes(k.code);
      default: return filter.startsWith('finger:') && k.finger === filter.slice(7);
    }
  };
  const charsForKey = (k: KeyDef) => {
    if (filter === 'capitals') return k.shift ? [k.shift] : [];
    return [k.base, k.shift].filter((c): c is string => !!c);
  };

  const heat = useMemo(() => {
    const out: Record<string, HeatInfo> = {};
    for (const k of allKeys(US_QWERTY)) {
      if (!k.base || k.control) continue;
      const chars = charsForKey(k);
      let o = 0, c = 0, introduced = false, suff = false, classAcc: number | null = null, classBand: string | null = null;
      for (const ch of chars) {
        const e = charMap.get(ch);
        if (!e) continue;
        if (classId) { if (e.band !== 'grey') { classBand = e.band; classAcc = e.meanStudentAccuracy; } introduced = true; continue; }
        introduced ||= e.introduced;
        if (e.stat) { o += e.stat.opportunities; c += e.stat.correct; suff ||= e.stat.sufficient; }
      }
      let band: HeatInfo['band'] = 'grey';
      if (classId) band = (classBand as any) ?? 'grey';
      else if (introduced && suff && o >= cfg.minOpportunities) { const acc = (c / o) * 100; band = acc >= cfg.greenAt ? 'green' : acc >= cfg.amberAt ? 'amber' : 'red'; }
      void classAcc;
      out[k.code] = { band, filteredOut: !keyPass(k) };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [charMap, filter, classId, cfg]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const selKey = sel ? allKeys(US_QWERTY).find((k) => k.code === sel) : null;
  const selChars = selKey ? [selKey.base, selKey.shift].filter((c): c is string => !!c) : [];
  const fingers = ['L-pinky', 'L-ring', 'L-middle', 'L-index', 'R-index', 'R-middle', 'R-ring', 'R-pinky'];
  const targetable = selChars.filter((c) => charMap.get(c)?.introduced && c !== '\n');

  const startTargeted = async (targets: string[], label: string) => {
    setBusy(true); setMsg(null);
    try {
      const r = await post('/api/practice/targeted', { targets, label });
      navigate(`/practice/${r.activityId}?ctx=rec:${r.recommendationId}`);
    } catch (e) { setMsg(e instanceof ApiError ? e.message : String(e)); }
    setBusy(false);
  };

  return (
    <div className="stack lg">
      {classId && <div className="notice"><Icon name="info" /><div>{data.method} Based on {data.students} students.</div></div>}
      <div className="row wrap between">
        <div className="seg" role="group" aria-label="Filter keys">
          {([['all', 'All keys'], ['home', 'Home row'], ['top', 'Top row'], ['bottom', 'Bottom row'], ['number', 'Number row'], ['left', 'Left hand'], ['right', 'Right hand'], ['capitals', 'Capitals'], ['punctuation', 'Punctuation'], ['maths', 'Maths']] as [Filter, string][]).map(([id, label]) => (
            <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>
        <select aria-label="Finger group" value={filter.startsWith('finger:') ? filter : ''} onChange={(e) => setFilter((e.target.value || 'all') as Filter)}>
          <option value="">Finger groups…</option>
          {fingers.map((f) => <option key={f} value={`finger:${f}`}>{fingerLabel(f as any)}</option>)}
        </select>
      </div>
      <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <Keyboard heat={heat} selectedCode={sel} onSelect={setSel} ariaLabel="Keyboard mastery map. Select a key for details." />
        <div className="legend">
          <span><i style={{ background: '#bfe9cc' }} />✓ 95% or more</span>
          <span><i style={{ background: '#fbdca0' }} />! 80–94%</span>
          <span><i style={{ background: '#f6b9b4' }} />✕ below 80%</span>
          <span><i style={{ background: 'var(--grey-key)' }} />– not introduced or not enough practice yet</span>
        </div>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card" aria-live="polite">
          {!selKey ? <p className="muted">Select a key to see its details.</p> : (
            <div className="stack">
              <div className="row between"><h3 className="row"><span className="keycap">{selKey.base === ' ' ? 'Space' : (selKey.base ?? '').toUpperCase()}</span>{fingerLabel(selKey.finger)}</h3></div>
              {selChars.map((ch) => {
                const e = charMap.get(ch);
                if (classId) return (
                  <div key={ch} className="row between"><span><span className="keycap sm">{describeChar(ch)}</span></span>
                    <span className="muted">{e ? `${e.studentsWithEvidence}/${e.studentsIntroduced} students with enough data · mean ${fmt0(e.meanStudentAccuracy)}% · pooled ${fmt0(e.pooledAccuracy)}%` : 'Not introduced'}</span></div>
                );
                const st = e?.stat;
                return (
                  <div key={ch} className="card flat" style={{ padding: 14 }}>
                    <div className="row between"><b><span className="keycap sm">{describeChar(ch)}</span> {/[A-Z]/.test(ch) ? 'capital (with Shift)' : selKey.shift === ch ? 'with Shift' : ''}</b>
                      {!e?.introduced ? <span className="badge">Not introduced</span> : !st ? <span className="badge">No practice yet</span> : !st.sufficient ? <span className="badge">Not enough practice yet</span> : <span className={`badge ${st.accuracy >= cfg.greenAt ? 'ok' : st.accuracy >= cfg.amberAt ? 'warn' : 'err'}`}>{fmt1(st.accuracy)}%</span>}
                    </div>
                    {st && <div className="grid g3" style={{ marginTop: 10, gap: 8 }}>
                      <div className="stat"><span className="label">Times expected</span><span className="value" style={{ fontSize: '1.1rem' }}>{st.opportunities}</span></div>
                      <div className="stat"><span className="label">Correct / wrong</span><span className="value" style={{ fontSize: '1.1rem' }}>{st.correct} / {st.incorrect}</span></div>
                      <div className="stat"><span className="label">Recent accuracy</span><span className="value" style={{ fontSize: '1.1rem' }}>{st.recent.accuracy == null ? '—' : `${fmt0(st.recent.accuracy)}%`}</span></div>
                      {st.meanLatencyMs != null && <div className="stat"><span className="label">Avg. reaction</span><span className="value" style={{ fontSize: '1.1rem' }}>{fmt0(st.meanLatencyMs)}<small>ms</small></span></div>}
                      {st.confusions.length > 0 && <div className="stat" style={{ gridColumn: 'span 2' }}><span className="label">Often typed instead</span><span className="row wrap" style={{ gap: 6 }}>{st.confusions.slice(0, 4).map((c: any) => <span key={c.actual} className="badge"><span className="keycap sm">{describeChar(c.actual)}</span>×{c.count}</span>)}</span></div>}
                    </div>}
                  </div>
                );
              })}
              {!studentId && !classId && (
                targetable.length ? <button className="btn primary" disabled={busy} onClick={() => startTargeted(targetable.filter((c) => !/[A-Z]/.test(c) || charMap.get(c)?.introduced), 'Key focus')}><Icon name="target" />Start targeted practice</button>
                  : <p className="subtle">This key will be available for targeted practice once it has been introduced in your lessons.</p>
              )}
              {msg && <div className="notice err">{msg}</div>}
            </div>
          )}
        </div>
        {!classId && (
          <div className="card">
            <h3 style={{ marginBottom: 12 }}>By group</h3>
            <div className="stack" style={{ gap: 10 }}>
              {(data.groups ?? []).map((g: any) => (
                <div key={g.id} className="row" style={{ gap: 12 }}>
                  <span style={{ width: 170 }} className="muted">{g.label}</span>
                  <div className="grow">{g.sufficient ? <Bar value={g.accuracy} label={`${g.label} accuracy`} /> : <span className="subtle">Not enough practice yet</span>}</div>
                  <b style={{ width: 52, textAlign: 'right' }}>{g.sufficient ? `${fmt0(g.accuracy)}%` : ''}</b>
                </div>
              ))}
              {!(data.groups ?? []).length && <p className="muted">Groups appear as you are introduced to more keys.</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
