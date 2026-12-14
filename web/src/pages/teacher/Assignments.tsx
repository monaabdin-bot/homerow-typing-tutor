import { useEffect, useState } from 'react';
import { get, post, patch, fmt1, fmtDate, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLoad, Loading, ErrorBox, Modal, Seg } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { describeChar } from '@homerow/core';

export default function Assignments() {
  const { me } = useAuth();
  const tz = me!.school.timezone;
  const { data, error, loading, reload } = useLoad(() => get('/api/teacher/assignments'));
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <div className="stack lg">
      <div className="row between wrap">
        <div><h1>Assignments</h1><p className="muted">Teacher-assigned practice is kept separate from the system's automatic recommendations.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />New assignment</button>
      </div>
      {data.length === 0 ? <div className="empty">No assignments yet.</div> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Title</th><th>Exercise</th><th>Due</th><th className="num">Completed</th><th>Created</th><th></th></tr></thead>
          <tbody>{data.map((a: any) => (
            <tr key={a.id} className="clickable" onClick={async () => setDetail(await get(`/api/teacher/assignments/${a.id}`))}>
              <td><b>{a.title}</b></td><td>{a.activity_title}</td><td>{a.due_at ? fmtDate(a.due_at, tz) : '—'}</td><td className="num">{a.completed}/{a.targets}</td><td className="subtle">{fmtDate(a.created_at, tz, false)} · {a.created_by_name}</td>
              <td onClick={(e) => e.stopPropagation()}><button className="btn sm ghost" onClick={async () => { await patch(`/api/teacher/assignments/${a.id}`, { archived: true }); reload(); }}>Archive</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {creating && <CreateAssignment onClose={() => setCreating(false)} onDone={() => { setCreating(false); reload(); }} />}
      {detail && (
        <Modal wide title={detail.assignment.title} onClose={() => setDetail(null)}>
          <p className="muted">{detail.assignment.instructions}</p>
          <div className="review-text" style={{ margin: '12px 0' }}>{detail.text}</div>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Student</th><th className="num">Attempts</th><th className="num">Successes</th><th className="num">Best WPM</th><th className="num">Best accuracy</th><th>Status</th></tr></thead>
            <tbody>{detail.targets.map((t: any) => (
              <tr key={t.student_id}><td>{t.display_name}</td><td className="num">{t.attempts}</td><td className="num">{t.successes}/{detail.assignment.required_successes}</td><td className="num">{fmt1(t.best_wpm)}</td><td className="num">{t.best_acc == null ? '—' : `${fmt1(t.best_acc)}%`}</td>
                <td>{t.successes >= detail.assignment.required_successes ? <span className="badge ok">Done</span> : t.attempts ? <span className="badge warn">In progress</span> : <span className="badge">Not started</span>}</td></tr>
            ))}</tbody>
          </table></div>
        </Modal>
      )}
    </div>
  );
}

function CreateAssignment({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { data: classes } = useLoad(() => get('/api/teacher/classes'));
  const { data: course } = useLoad(() => get('/api/course'));
  const [source, setSource] = useState<'existing' | 'custom' | 'generate'>('existing');
  const [f, setF] = useState<any>({ title: '', instructions: '', activityId: '', text: '', unitCode: 'L10', dueAt: '', requiredSuccesses: 1, classIds: [] as string[], studentIds: [] as string[] });
  const [roster, setRoster] = useState<any[]>([]);
  const [rosterClass, setRosterClass] = useState('');
  const [validation, setValidation] = useState<any>(null);
  const [targets, setTargets] = useState('');
  const [stage, setStage] = useState<'patterns' | 'words' | 'mixed' | 'sentences'>('mixed');
  const [err, setErr] = useState<string | null>(null);
  const units = (course?.units ?? []).filter((u: any) => ['foundation', 'maths', 'supplementary'].includes(u.pathway));

  useEffect(() => { if (rosterClass) get(`/api/teacher/classes/${rosterClass}/roster`).then((r) => setRoster(r.students)); }, [rosterClass]);
  useEffect(() => {
    if (source === 'existing' || !f.text.trim()) { setValidation(null); return; }
    const t = setTimeout(() => post('/api/teacher/validate', { text: f.text, unitCode: f.unitCode }).then(setValidation).catch(() => {}), 350);
    return () => clearTimeout(t);
  }, [f.text, f.unitCode, source]);

  const generate = async () => {
    setErr(null);
    const ts = [...new Set(targets.replace(/\s+/g, '').split(''))];
    try {
      const r = await post('/api/teacher/generate', { targets: ts, unitCode: f.unitCode, stage, seed: String(Date.now()) });
      if (r.excludedTargets.length) setErr(`Not yet introduced at this lesson, so left out: ${r.excludedTargets.map(describeChar).join(' ')}`);
      setF({ ...f, text: r.text, title: f.title || `Targeted practice: ${ts.join(' ')}` });
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  };
  const save = async () => {
    setErr(null);
    try {
      await post('/api/teacher/assignments', {
        title: f.title, instructions: f.instructions, classIds: f.classIds, studentIds: f.studentIds, requiredSuccesses: Number(f.requiredSuccesses),
        dueAt: f.dueAt ? new Date(f.dueAt).toISOString() : null,
        ...(source === 'existing' ? { activityId: f.activityId } : { text: f.text, unitCode: f.unitCode }),
      });
      onDone();
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  };
  const toggle = (k: 'classIds' | 'studentIds', id: string) => setF({ ...f, [k]: f[k].includes(id) ? f[k].filter((x: string) => x !== id) : [...f[k], id] });

  return (
    <Modal wide title="New assignment" onClose={onClose}>
      <div className="stack lg">
        <div className="grid g2">
          <label className="field">Title<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="field">Due (optional)<input type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} /></label>
        </div>
        <label className="field">Instructions for students<textarea rows={2} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></label>
        <div className="stack">
          <span style={{ fontWeight: 650 }}>Exercise</span>
          <Seg label="Exercise source" value={source} onChange={setSource} options={[{ id: 'existing', label: 'Existing activity' }, { id: 'custom', label: 'Write my own' }, { id: 'generate', label: 'Generate from keys' }]} />
          {source === 'existing' ? (
            <select value={f.activityId} onChange={(e) => setF({ ...f, activityId: e.target.value })} aria-label="Activity">
              <option value="">Choose an activity…</option>
              {(course?.units ?? []).map((u: any) => <optgroup key={u.id} label={u.title}>{u.activities.filter((a: any) => a.kind !== 'response').map((a: any) => <option key={a.id} value={a.id}>{u.code} · {a.title}</option>)}</optgroup>)}
            </select>
          ) : (
            <>
              <label className="field">Students may use keys introduced up to
                <select value={f.unitCode} onChange={(e) => setF({ ...f, unitCode: e.target.value })}>{units.map((u: any) => <option key={u.code} value={u.code}>{u.code}: {u.title}</option>)}</select>
              </label>
              {source === 'generate' && (
                <div className="row wrap" style={{ alignItems: 'flex-end' }}>
                  <label className="field grow">Target keys (e.g. qpz)<input value={targets} onChange={(e) => setTargets(e.target.value)} className="mono" /></label>
                  <Seg label="Stage" value={stage} onChange={setStage} options={[{ id: 'patterns', label: 'Key patterns' }, { id: 'words', label: 'Words' }, { id: 'mixed', label: 'Mixed' }, { id: 'sentences', label: 'Phrases' }]} />
                  <button className="btn" onClick={generate} disabled={!targets.trim()}><Icon name="spark" size={16} />Generate</button>
                </div>
              )}
              <label className="field">Exercise text<textarea rows={4} className="mono" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></label>
              {validation && (validation.ok ? <div className="notice ok"><Icon name="check" />Valid: {validation.length} characters, all introduced by {f.unitCode}.</div>
                : <div className="notice err"><Icon name="alert" /><div>{validation.issues.map((i: any) => i.message).join(' ')}</div></div>)}
            </>
          )}
        </div>
        <div className="grid g2" style={{ alignItems: 'start' }}>
          <div className="stack">
            <span style={{ fontWeight: 650 }}>Assign to whole classes</span>
            {(classes ?? []).map((c: any) => <label key={c.id} className="check"><input type="checkbox" checked={f.classIds.includes(c.id)} onChange={() => toggle('classIds', c.id)} />{c.name}</label>)}
          </div>
          <div className="stack">
            <span style={{ fontWeight: 650 }}>…or individual students / a group</span>
            <select value={rosterClass} onChange={(e) => setRosterClass(e.target.value)} aria-label="Class for students"><option value="">Choose class…</option>{(classes ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <div className="stack" style={{ maxHeight: 180, overflow: 'auto', gap: 6 }}>{roster.map((s) => <label key={s.id} className="check"><input type="checkbox" checked={f.studentIds.includes(s.id)} onChange={() => toggle('studentIds', s.id)} />{s.name}{s.weak.length ? <span className="subtle"> · weak: {s.weak.join(' ')}</span> : ''}</label>)}</div>
          </div>
        </div>
        <label className="field" style={{ maxWidth: 260 }}>Successful attempts required<input type="number" min={1} max={10} value={f.requiredSuccesses} onChange={(e) => setF({ ...f, requiredSuccesses: e.target.value })} /></label>
        {err && <div className="notice err">{err}</div>}
        <div className="row"><button className="btn primary" onClick={save} disabled={!f.title || (source === 'existing' ? !f.activityId : !validation?.ok) || (!f.classIds.length && !f.studentIds.length)}>Assign</button><button className="btn" onClick={onClose}>Cancel</button></div>
        <p className="subtle">Completing an assignment never unlocks foundation lessons.</p>
      </div>
    </Modal>
  );
}
