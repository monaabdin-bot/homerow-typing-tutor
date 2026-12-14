import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, post, del, patch, fmt1, fmtDate, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLoad, Loading, ErrorBox, Tabs, Dots, Modal } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { ReportView } from '../student/Report';
import { MasteryView } from '../student/Mastery';
import { HistoryView } from '../student/History';

type Tab = 'progress' | 'report' | 'mastery' | 'history' | 'observations' | 'targets' | 'recs' | 'writing';

export default function StudentDetail() {
  const { id } = useParams();
  const { me } = useAuth();
  const tz = me!.school.timezone;
  const { data, error, loading, reload } = useLoad(() => get(`/api/teacher/students/${id}`), [id]);
  const [tab, setTab] = useState<Tab>('progress');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const s = data.student;
  return (
    <div className="stack lg">
      <div className="row between wrap">
        <div>
          <Link to="/" className="subtle"><Icon name="arrow-left" size={14} /> Back to class</Link>
          <h1 style={{ marginTop: 6 }}>{s.display_name}</h1>
          <p className="muted">{data.classes.map((c: any) => c.name).join(', ')} · Grade {s.grade ?? '—'} · last sign-in {fmtDate(s.last_login_at, tz)}</p>
        </div>
        <div className="row wrap">{data.progress.features.map((f: string) => <span key={f} className="badge brand">{({ class14: 'Class 14 open', class15: 'Class 15 open', class16: 'Class 16 open', maths: 'Maths pathway open', fluency: 'Fluency open' } as Record<string, string>)[f] ?? f}</span>)}</div>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'progress', label: 'Progress' }, { id: 'report', label: 'Report' }, { id: 'mastery', label: 'Keyboard mastery' }, { id: 'history', label: 'History' },
        { id: 'observations', label: 'Observations' }, { id: 'targets', label: 'Accommodations' }, { id: 'recs', label: 'Adaptive plan' }, { id: 'writing', label: 'Writing' },
      ]} />
      {tab === 'progress' && <ProgressPanel data={data} studentId={id!} reload={reload} />}
      {tab === 'report' && <ReportView studentId={id} />}
      {tab === 'mastery' && <MasteryView studentId={id} />}
      {tab === 'history' && <HistoryView studentId={id} />}
      {tab === 'observations' && <ObservationsPanel data={data} studentId={id!} reload={reload} tz={tz} />}
      {tab === 'targets' && <TargetsPanel data={data} studentId={id!} reload={reload} tz={tz} />}
      {tab === 'recs' && <RecsPanel recs={data.recommendations} studentId={id!} reload={reload} tz={tz} />}
      {tab === 'writing' && (
        <div className="stack">{data.responses.length === 0 ? <div className="empty">No original responses yet.</div> : data.responses.map((r: any) => (
          <div key={r.id} className="card stack"><div className="row between"><b>{r.prompt}</b><span className="badge">{r.status}</span></div><div className="review-text" style={{ fontFamily: 'var(--font)' }}>{r.text || <i>Empty</i>}</div><span className="subtle">{r.word_count ?? 0} words · {fmtDate(r.submitted_at ?? r.updated_at, tz)}</span></div>
        ))}</div>
      )}
    </div>
  );
}

function ProgressPanel({ data, studentId, reload }: { data: any; studentId: string; reload: () => void }) {
  const [ov, setOv] = useState<any>(null);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const groups = new Map<string, any[]>();
  for (const a of data.progress.activities) { const k = `${a.pathway}|${a.unitTitle}`; groups.set(k, [...(groups.get(k) ?? []), a]); }
  const submit = async () => {
    try { await post(`/api/teacher/students/${studentId}/overrides`, { activityId: ov.a.activityId, action: ov.action, reason }); setOv(null); setReason(''); reload(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  };
  return (
    <div className="stack">
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Lesson</th><th>Activity</th><th>Status</th><th>Successes</th><th className="num">Attempts</th><th className="num">Best WPM</th><th className="num">Best acc.</th><th></th></tr></thead>
        <tbody>{[...groups.entries()].flatMap(([k, acts]) => acts.map((a: any, i: number) => (
          <tr key={a.activityId}>
            <td>{i === 0 ? <b>{k.split('|')[1]}</b> : ''}</td><td>{a.title}</td>
            <td>{a.status === 'completed' ? <span className="badge ok">Completed</span> : a.status === 'current' ? <span className="badge brand">Current</span> : a.status === 'available' ? <span className="badge accent">Open</span> : <span className="badge">Locked</span>}{a.overridden && <span className="badge gold" style={{ marginLeft: 4 }}>Override</span>}</td>
            <td><Dots n={a.successes} of={a.required} /> <span className="subtle">{a.successes}/{a.required}</span></td>
            <td className="num">{a.attempts}{a.abandoned ? <span className="subtle"> (+{a.abandoned} unfinished)</span> : ''}</td>
            <td className="num">{fmt1(a.bestWpm)}</td><td className="num">{a.bestAccuracy == null ? '—' : `${fmt1(a.bestAccuracy)}%`}</td>
            <td>{(a.pathway === 'foundation' || a.pathway === 'maths') && !a.completed && <span className="row" style={{ gap: 4 }}>
              {!a.unlocked && <button className="btn sm" onClick={() => setOv({ a, action: 'unlock' })}>Unlock</button>}
              <button className="btn sm ghost" onClick={() => setOv({ a, action: 'complete' })}>Mark complete</button></span>}</td>
          </tr>
        )))}</tbody>
      </table></div>
      {data.overrides.length > 0 && (
        <div className="card"><h3 style={{ marginBottom: 8 }}>Override history (audited)</h3>
          {data.overrides.map((o: any) => <div key={o.id} className="row between" style={{ padding: '6px 0' }}><span><b>{o.action}</b> {o.activity_code} by {o.set_by_name}: {o.reason}</span>{o.active ? <button className="btn sm danger" onClick={async () => { await del(`/api/teacher/overrides/${o.id}`); reload(); }}>Remove</button> : <span className="badge">Removed</span>}</div>)}
        </div>
      )}
      {ov && (
        <Modal title={`${ov.action === 'unlock' ? 'Unlock' : 'Mark complete'}: ${ov.a.unitTitle} · ${ov.a.title}`} onClose={() => setOv(null)}>
          <p className="muted">Overrides bypass the mastery rule and are recorded with your name. Use them only for a clear educational reason.</p>
          <label className="field" style={{ marginTop: 12 }}>Reason (required)<textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          {err && <div className="notice err" style={{ marginTop: 8 }}>{err}</div>}
          <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={reason.trim().length < 3} onClick={submit}>Confirm</button><button className="btn" onClick={() => setOv(null)}>Cancel</button></div>
        </Modal>
      )}
    </div>
  );
}

const OBS_FIELDS = [['posture', 'Posture'], ['handPosition', 'Hand position'], ['fingerUsage', 'Correct finger use'], ['gaze', 'Eyes on screen'], ['concentration', 'Concentration'], ['perseverance', 'Perseverance']] as const;
const OBS_COL: Record<string, string> = { posture: 'posture', handPosition: 'hand_position', fingerUsage: 'finger_usage', gaze: 'gaze', concentration: 'concentration', perseverance: 'perseverance' };
const SCALE = ['—', 'Needs support', 'Developing', 'Secure', 'Excellent'];

function ObservationsPanel({ data, studentId, reload, tz }: { data: any; studentId: string; reload: () => void; tz: string }) {
  const [form, setForm] = useState<Record<string, any>>({ observedOn: new Date().toISOString().slice(0, 10), notes: '' });
  const save = async () => { await post(`/api/teacher/students/${studentId}/observations`, form); setForm({ observedOn: form.observedOn, notes: '' }); reload(); };
  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <div className="card stack">
        <h3>Record an observation</h3>
        <p className="subtle">The app cannot see hands, posture or eyes. Your observations complete the picture in the report.</p>
        <label className="field">Date<input type="date" value={form.observedOn} onChange={(e) => setForm({ ...form, observedOn: e.target.value })} /></label>
        {OBS_FIELDS.map(([k, label]) => (
          <div key={k} className="row between wrap"><span style={{ fontWeight: 600 }}>{label}</span>
            <div className="seg" role="group" aria-label={label}>{[1, 2, 3, 4].map((v) => <button key={v} aria-pressed={form[k] === v} onClick={() => setForm({ ...form, [k]: form[k] === v ? null : v })}>{SCALE[v]}</button>)}</div>
          </div>
        ))}
        <label className="field">Notes<textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        <button className="btn primary" onClick={save}>Save observation</button>
      </div>
      <div className="card"><h3 style={{ marginBottom: 10 }}>Previous observations</h3>
        {data.observations.length === 0 ? <p className="muted">None yet.</p> : data.observations.map((o: any) => (
          <div key={o.id} style={{ padding: '10px 0', borderTop: '1px solid var(--border)' }}>
            <b>{fmtDate(o.observed_on, tz, false)}</b> <span className="subtle">by {o.teacher_name}</span>
            <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>{OBS_FIELDS.map(([k, l]) => o[OBS_COL[k]] ? <span key={k} className="badge">{l}: {SCALE[o[OBS_COL[k]]]}</span> : null)}</div>
            {o.notes && <p className="muted" style={{ marginTop: 6 }}>{o.notes}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

function TargetsPanel({ data, studentId, reload, tz }: { data: any; studentId: string; reload: () => void; tz: string }) {
  const [f, setF] = useState<any>({ minAccuracy: '', minWpm: '', maxErrors: '', requiredSuccesses: '', activityId: '', reason: '' });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const params: any = {};
    for (const k of ['minAccuracy', 'minWpm', 'maxErrors', 'requiredSuccesses']) if (f[k] !== '') params[k] = Number(f[k]);
    try { await post(`/api/teacher/students/${studentId}/targets`, { activityId: f.activityId || null, params, reason: f.reason }); setF({ ...f, reason: '' }); reload(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  };
  const acts = data.progress.activities.filter((a: any) => a.pathway === 'foundation' || a.pathway === 'maths');
  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <div className="card stack">
        <h3>Set an accommodation or individual target</h3>
        <p className="subtle">Leave a field empty to keep the default (95% accuracy, 15 WPM, max 5 errors, 3 successes). Changes are versioned in each attempt and audited.</p>
        <label className="field">Applies to<select value={f.activityId} onChange={(e) => setF({ ...f, activityId: e.target.value })}><option value="">All foundation and maths activities</option>{acts.map((a: any) => <option key={a.activityId} value={a.activityId}>{a.unitTitle} · {a.title}</option>)}</select></label>
        <div className="grid g2">
          <label className="field">Min accuracy %<input type="number" min={50} max={100} value={f.minAccuracy} onChange={(e) => setF({ ...f, minAccuracy: e.target.value })} /></label>
          <label className="field">Min WPM<input type="number" min={0} max={200} value={f.minWpm} onChange={(e) => setF({ ...f, minWpm: e.target.value })} /></label>
          <label className="field">Max errors<input type="number" min={0} max={100} value={f.maxErrors} onChange={(e) => setF({ ...f, maxErrors: e.target.value })} /></label>
          <label className="field">Required successes<input type="number" min={1} max={10} value={f.requiredSuccesses} onChange={(e) => setF({ ...f, requiredSuccesses: e.target.value })} /></label>
        </div>
        <label className="field">Reason (required)<textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
        {err && <div className="notice err">{err}</div>}
        <button className="btn primary" disabled={f.reason.trim().length < 3} onClick={save}>Save</button>
      </div>
      <div className="card"><h3 style={{ marginBottom: 10 }}>Current and past accommodations</h3>
        {data.targets.length === 0 ? <p className="muted">Default rules apply.</p> : data.targets.map((t: any) => (
          <div key={t.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
            <div><b>{t.activity_code ?? 'All activities'}</b>: {Object.entries(t.params).map(([k, v]) => `${k} ${v}`).join(', ')}<div className="subtle">{t.reason} · {t.set_by_name} · {fmtDate(t.created_at, tz, false)}</div></div>
            {t.active ? <button className="btn sm danger" onClick={async () => { await del(`/api/teacher/targets/${t.id}`); reload(); }}>Remove</button> : <span className="badge">Removed</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function RecsPanel({ recs, studentId, reload, tz }: { recs: any[]; studentId: string; reload: () => void; tz: string }) {
  const [edit, setEdit] = useState<any>(null);
  const [ev, setEv] = useState<any>(null);
  return (
    <div className="stack">
      <div className="row between"><p className="muted">System recommendations use transparent rules (at least 20 opportunities across 3 completed attempts per key). Your edits and suppressions persist.</p>
        <button className="btn sm" onClick={async () => { await post(`/api/teacher/students/${studentId}/recommendations/refresh`); reload(); }}><Icon name="refresh" size={15} />Recalculate</button></div>
      {recs.length === 0 ? <div className="empty">No recommendations yet: not enough evidence.</div> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Recommendation</th><th>Status</th><th>Keys</th><th>Progress</th><th>Updated</th><th></th></tr></thead>
          <tbody>{recs.map((r) => (
            <tr key={r.id}>
              <td><b>{r.title}</b><div className="subtle" style={{ maxWidth: 420 }}>{r.reason}</div></td>
              <td><span className={`badge ${r.status === 'active' ? 'brand' : r.status === 'completed' ? 'ok' : ''}`}>{r.status}</span>{r.teacher_edited && <span className="badge gold" style={{ marginLeft: 4 }}>edited</span>}</td>
              <td>{r.target_keys.map((k: string) => <span key={k} className="keycap sm" style={{ marginRight: 3 }}>{k === ' ' ? '␣' : k}</span>)}</td>
              <td>{r.progress.done}/{r.progress.total}</td>
              <td className="subtle">{fmtDate(r.updated_at, tz)}</td>
              <td><div className="row" style={{ gap: 4 }}>
                <button className="btn sm ghost" onClick={() => setEv(r)}>Evidence</button>
                {r.status === 'active' && <><button className="btn sm ghost" onClick={() => setEdit({ ...r })}>Edit</button><button className="btn sm danger" onClick={async () => { await patch(`/api/teacher/recommendations/${r.id}`, { status: 'suppressed' }); reload(); }}>Suppress</button></>}
                {r.status === 'suppressed' && <button className="btn sm" onClick={async () => { await patch(`/api/teacher/recommendations/${r.id}`, { status: 'active' }); reload(); }}>Restore</button>}
              </div></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {ev && <Modal title="Evidence" onClose={() => setEv(null)}><pre className="review-text" style={{ maxHeight: 420 }}>{JSON.stringify(ev.evidence, null, 2)}</pre></Modal>}
      {edit && (
        <Modal title="Edit recommendation" onClose={() => setEdit(null)}>
          <div className="stack">
            <label className="field">Title<input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
            <label className="field">Reason shown to the student<textarea rows={3} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></label>
            <label className="field">Priority<select value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: Number(e.target.value) })}><option value={1}>High</option><option value={2}>Recommended</option><option value={3}>When ready</option></select></label>
            <button className="btn primary" onClick={async () => { await patch(`/api/teacher/recommendations/${edit.id}`, { title: edit.title, reason: edit.reason, priority: edit.priority }); setEdit(null); reload(); }}>Save</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
