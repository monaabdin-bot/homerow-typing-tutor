import { useEffect, useState } from 'react';
import { get, post, patch, fmtDate, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLoad, Loading, ErrorBox, Modal, Tabs } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { summariseSet, describeChar } from '@homerow/core';

export default function Curriculum() {
  const { data, error, loading, reload } = useLoad(() => get('/api/teacher/curriculum'));
  const [sel, setSel] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({ L01: true });
  const [tab, setTab] = useState<'edit' | 'sources'>('edit');
  const [importRes, setImportRes] = useState<any>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const move = async (unit: any, idx: number, dir: -1 | 1) => {
    const ids = unit.activities.map((a: any) => a.id);
    const j = idx + dir; if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    await post(`/api/teacher/units/${unit.id}/reorder`, { activityIds: ids }); reload();
  };
  const onImport = async (file: File) => {
    try { const json = JSON.parse(await file.text()); setImportRes(await post('/api/teacher/curriculum/import', json)); reload(); }
    catch (e) { setImportRes({ error: e instanceof ApiError ? e.message : 'The file is not valid curriculum JSON.' }); }
  };
  return (
    <div className="stack lg">
      <div className="row between wrap">
        <div><h1>Curriculum</h1><p className="muted">Edit exercises without coding. Every change is a new version; students' past results keep the exact text they typed.</p></div>
        <label className="btn"><Icon name="download" size={18} />Import curriculum JSON (as drafts)<input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} /></label>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'edit', label: 'Lessons and practices' }, { id: 'sources', label: 'Original RapidTyping records' }]} />
      {tab === 'sources' ? <Sources /> : (
        <div className="grid" style={{ gridTemplateColumns: 'minmax(280px, 360px) minmax(0, 1fr)', alignItems: 'start' }}>
          <div className="card" style={{ padding: 10, maxHeight: '75vh', overflow: 'auto' }}>
            {data.units.map((u: any) => (
              <div key={u.id}>
                <button className="btn ghost" style={{ width: '100%', justifyContent: 'space-between' }} onClick={() => setOpen({ ...open, [u.code]: !open[u.code] })} aria-expanded={!!open[u.code]}>
                  <span style={{ textAlign: 'left', whiteSpace: 'normal' }}><span className="subtle">{u.code}</span> {u.title}</span><Icon name="chevron" size={16} />
                </button>
                {open[u.code] && u.activities.map((a: any, i: number) => (
                  <div key={a.id} className="row" style={{ paddingLeft: 12, gap: 4 }}>
                    <button className={`btn sm ${sel === a.id ? 'primary' : 'ghost'} grow`} style={{ justifyContent: 'flex-start' }} onClick={() => setSel(a.id)}>
                      {a.title}{!a.published && <span className="badge">hidden</span>}{a.drafts > 0 && <span className="badge gold">{a.drafts} draft</span>}
                    </button>
                    <button className="btn ghost sm" aria-label="Move up" onClick={() => move(u, i, -1)} disabled={i === 0}>↑</button>
                    <button className="btn ghost sm" aria-label="Move down" onClick={() => move(u, i, 1)} disabled={i === u.activities.length - 1}>↓</button>
                  </div>
                ))}
              </div>
            ))}
          </div>
          {sel ? <ActivityEditor key={sel} id={sel} onChanged={reload} /> : <div className="empty">Choose an activity to preview or edit it.</div>}
        </div>
      )}
      {importRes && (
        <Modal title="Import results" onClose={() => setImportRes(null)}>
          {importRes.error ? <div className="notice err">{importRes.error}</div> : (
            <div className="table-wrap"><table className="table"><thead><tr><th>Activity</th><th>Result</th><th>Message</th></tr></thead>
              <tbody>{importRes.results.map((r: any) => <tr key={r.code}><td>{r.code}</td><td><span className={`badge ${r.status === 'draft' ? 'gold' : r.status === 'invalid' ? 'err' : ''}`}>{r.status}</span></td><td className="subtle">{r.message ?? ''}</td></tr>)}</tbody></table></div>
          )}
          <p className="subtle" style={{ marginTop: 10 }}>Imported changes become drafts. Review and publish each one.</p>
        </Modal>
      )}
    </div>
  );
}

function ActivityEditor({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { me } = useAuth();
  const { data, error, loading, reload } = useLoad(() => get(`/api/teacher/activities/${id}/versions`), [id]);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [v, setV] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (data) setText((data.versions.find((x: any) => x.status === 'published') ?? data.versions[0])?.text ?? ''); }, [data]);
  useEffect(() => {
    if (!data || !text) return;
    const t = setTimeout(() => post('/api/teacher/validate', { text, unitCode: data.activity.unit_code }).then(setV).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [text, data]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const a = data.activity;
  const pub = data.versions.find((x: any) => x.status === 'published');
  const set = summariseSet(data.permitted);
  const saveDraft = async () => {
    setMsg(null);
    try { await post(`/api/teacher/activities/${id}/versions`, { text, note }); setNote(''); setMsg('Draft saved. Publish it when ready.'); reload(); onChanged(); }
    catch (e) { setMsg(e instanceof ApiError ? e.message : String(e)); }
  };
  return (
    <div className="stack">
      <div className="card stack">
        <div className="row between wrap">
          <div><span className="subtle">{a.unit_code} · {a.kind} · rule: {a.rule_code}</span><h2>{a.unit_title} · {a.title}</h2></div>
          <div className="row">
            <a className="btn" href={`/practice/${id}?preview=1`} target="_blank" rel="noreferrer"><Icon name="eye" size={18} />Preview as student</a>
            <button className="btn" onClick={async () => { await patch(`/api/teacher/activities/${id}`, { published: !a.published }); reload(); onChanged(); }}>{a.published ? 'Unpublish' : 'Publish activity'}</button>
          </div>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="subtle">Permitted keys:</span>
          {[...set.lower, ...set.upper.length ? ['A–Z'] : [], ...set.digits, ...set.symbols].map((c) => <span key={c} className="keycap sm">{c}</span>)}
          {set.whitespace.map((c) => <span key={c} className="badge">{describeChar(c)}</span>)}
        </div>
        <label className="field" style={{ maxWidth: 320 }}>Guidance
          <select value={a.guidance} onChange={async (e) => { await patch(`/api/teacher/activities/${id}`, { guidance: e.target.value }); reload(); }}>
            <option value="full">Full keyboard and hand guidance</option><option value="optional">Guidance shown, student may hide</option><option value="hidden-default">Hidden by default, student may show</option><option value="hidden">Always hidden (assessments)</option>
          </select>
        </label>
      </div>
      {a.kind !== 'response' && (
        <div className="card stack">
          <h3>Edit text</h3>
          <textarea rows={5} className="mono" value={text} onChange={(e) => setText(e.target.value)} aria-label="Exercise text" />
          {v && (v.ok ? <div className="notice ok"><Icon name="check" />Valid · {v.length} characters{a.rule_code === 'foundation' ? ` · error limit ${Math.min(5, Math.floor(v.length * 0.05))}` : ''}{Object.keys(v.newKeyExposure ?? {}).length ? '' : ''}</div>
            : <div className="notice err"><Icon name="alert" /><div>{v.issues.map((i: any) => i.message).join(' ')}</div></div>)}
          <label className="field">Change note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this change?" /></label>
          <div className="row"><button className="btn primary" disabled={!v?.ok || text === pub?.text} onClick={saveDraft}>Save as draft</button>{msg && <span className="subtle">{msg}</span>}</div>
        </div>
      )}
      <div className="card">
        <h3 style={{ marginBottom: 10 }}>Versions</h3>
        <div className="stack">{data.versions.map((x: any) => (
          <div key={x.id} className="card flat" style={{ padding: 12 }}>
            <div className="row between"><b>Version {x.version} <span className={`badge ${x.status === 'published' ? 'ok' : x.status === 'draft' ? 'gold' : ''}`}>{x.status}</span></b>
              <span className="subtle">{fmtDate(x.created_at, me!.school.timezone)}{x.created_by_name ? ` · ${x.created_by_name}` : ''}</span></div>
            {x.note && <p className="subtle">{x.note}</p>}
            <div className="review-text" style={{ marginTop: 6, maxHeight: 120 }}>{x.text}</div>
            {x.status === 'draft' && <button className="btn sm primary" style={{ marginTop: 8 }} onClick={async () => { try { await post(`/api/teacher/activity-texts/${x.id}/publish`); reload(); onChanged(); } catch (e) { setMsg(e instanceof ApiError ? e.message : String(e)); } }}>Publish this version</button>}
          </div>
        ))}</div>
      </div>
      {data.sources.length > 0 && (
        <details className="card disclosure"><summary>Consulted original RapidTyping records ({data.sources.length})</summary>
          <div className="stack" style={{ marginTop: 10 }}>{data.sources.map((s: any) => <div key={s.source_id}><b>{s.name}</b> <span className="subtle">ID {s.source_id}</span><div className="review-text" style={{ maxHeight: 90 }}>{s.text}</div></div>)}</div>
        </details>
      )}
    </div>
  );
}

function Sources() {
  const [lang, setLang] = useState<'en' | 'ar'>('en');
  const { data, loading } = useLoad(() => get(`/api/teacher/source-records?language=${lang}`), [lang]);
  return (
    <div className="stack">
      <div className="notice"><Icon name="info" /><div>Original records are kept unchanged for reference and for the future Arabic course. They are not shown to students.</div></div>
      <div className="seg" role="group" aria-label="Language"><button aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English (22)</button><button aria-pressed={lang === 'ar'} onClick={() => setLang('ar')}>Arabic (34)</button></div>
      {loading ? <Loading /> : (
        <div className="table-wrap"><table className="table"><thead><tr><th>ID</th><th>Name</th><th>Text</th></tr></thead>
          <tbody>{data.map((r: any) => <tr key={r.id}><td className="subtle">{r.source_id}</td><td dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ whiteSpace: 'nowrap' }}>{r.name}</td>
            <td dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ textAlign: lang === 'ar' ? 'right' : 'left', fontFamily: lang === 'ar' ? 'inherit' : 'var(--mono)' }}>{r.text || <span className="badge warn">Empty record</span>}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
