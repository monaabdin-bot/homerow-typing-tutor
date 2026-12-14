import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { get, post, del, put, fmt1, fmt0, fmtDate, fmtDuration } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLoad, Loading, ErrorBox, Tabs, Bar, Modal } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { MasteryView } from '../student/Mastery';

const FEATURE_LABEL: Record<string, { title: string; text: string }> = {
  class14: { title: 'Class 14: Fluency and assessment', text: 'Opens automatically after all 13 lessons. Open early here only as an exception.' },
  class15: { title: 'Class 15: Examination readiness', text: 'Opens automatically after all 13 lessons. Open early here only as an exception.' },
  class16: { title: 'Class 16: Numbers introduction', text: 'Opens automatically after passing Classes 14 and 15 (95% / 15 WPM). Also opens M1–M5.' },
  maths: { title: 'Numbers and Mathematics pathway', text: 'Opens automatically with Class 16. Open early here only as an exception.' },
  fluency: { title: 'Advance My Typing (early access)', text: 'F1–F5 before the foundations are complete' },
};

export default function TeacherHome() {
  const { data: classes, error, loading } = useLoad(() => get('/api/teacher/classes'));
  const [params, setParams] = useSearchParams();
  const classId = params.get('class') ?? classes?.[0]?.id;
  if (loading && !classes) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!classes.length) return <div className="empty">You have no classes yet. An administrator assigns teachers to classes.</div>;
  return (
    <div className="stack lg">
      <div className="row between wrap">
        <div><h1>Classes</h1><p className="muted">Monitor progress, open Classes 14–16 and support individual students.</p></div>
        <div className="seg" role="group" aria-label="Select class">
          {classes.map((c: any) => <button key={c.id} aria-pressed={c.id === classId} onClick={() => setParams({ class: c.id })}>{c.name} <span className="subtle">({c.students})</span></button>)}
        </div>
      </div>
      {classId && <ClassView key={classId} classId={classId} />}
    </div>
  );
}

type SortKey = 'name' | 'foundationPercent' | 'avgWpm' | 'avgAccuracy' | 'lastAt' | 'minutes' | 'support';

function ClassView({ classId }: { classId: string }) {
  const { me } = useAuth();
  const tz = me!.school.timezone;
  const [tab, setTab] = useState<'roster' | 'access' | 'heatmap' | 'assessments'>('roster');
  const { data, error, loading, reload } = useLoad(() => get(`/api/teacher/classes/${classId}/roster`), [classId]);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'name', dir: 1 });
  const [onlyFlags, setOnlyFlags] = useState(false);
  const navigate = useNavigate();
  const rows = useMemo(() => {
    const list = (data?.students ?? []).filter((s: any) => s.name.toLowerCase().includes(q.toLowerCase()) && (!onlyFlags || s.support.length));
    return [...list].sort((a: any, b: any) => {
      const va = sort.k === 'support' ? a.support.length : a[sort.k], vb = sort.k === 'support' ? b.support.length : b[sort.k];
      if (va == null) return 1; if (vb == null) return -1;
      return (va > vb ? 1 : va < vb ? -1 : 0) * sort.dir;
    });
  }, [data, q, sort, onlyFlags]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const s = data.students as any[];
  const avg = (k: string) => { const v = s.map((x) => x[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const th = (k: SortKey, label: string, num = false) => (
    <th className={num ? 'num' : ''} aria-sort={sort.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => setSort((p) => ({ k, dir: p.k === k ? (p.dir === 1 ? -1 : 1) : 1 }))}>{label}{sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</button>
    </th>
  );
  return (
    <div className="stack lg">
      <div className="grid g4">
        <div className="card"><div className="stat"><span className="label">Students</span><span className="value">{s.length}</span></div></div>
        <div className="card"><div className="stat"><span className="label">Avg. foundation progress</span><span className="value">{fmt0(avg('foundationPercent'))}<small>%</small></span></div></div>
        <div className="card"><div className="stat"><span className="label">Avg. practice speed</span><span className="value">{fmt1(avg('avgWpm'))}<small>WPM</small></span><span className="hint">Practice averages, not assessments</span></div></div>
        <div className="card"><div className="stat"><span className="label">Need support</span><span className="value">{s.filter((x) => x.support.length).length}</span></div></div>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'roster', label: 'Roster' }, { id: 'access', label: 'Access to Classes 14–16' }, { id: 'heatmap', label: 'Class heatmap' }, { id: 'assessments', label: 'Assessments and writing' }]} />
      {tab === 'roster' && (
        <div className="stack">
          <div className="row wrap between">
            <div className="row wrap">
              <input type="search" placeholder="Search students" aria-label="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
              <label className="check"><input type="checkbox" checked={onlyFlags} onChange={(e) => setOnlyFlags(e.target.checked)} />Only students needing support</label>
            </div>
            <a className="btn" href={`/api/teacher/classes/${classId}/export.xlsx`}><Icon name="download" size={18} />Export to Excel</a>
          </div>
          <div className="table-wrap"><table className="table">
            <thead><tr>{th('name', 'Student')}<th>Current activity</th>{th('foundationPercent', 'Progress', true)}{th('avgWpm', 'Avg WPM', true)}{th('avgAccuracy', 'Avg acc.', true)}<th className="num">Best</th><th className="num">✓ / ✕</th>{th('minutes', 'Time', true)}{th('lastAt', 'Last practice')}<th>Weak keys</th>{th('support', 'Support')}</tr></thead>
            <tbody>{rows.map((r: any) => (
              <tr key={r.id} className="clickable" onClick={() => navigate(`/students/${r.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/students/${r.id}`)}>
                <td><b>{r.name}</b></td>
                <td style={{ maxWidth: 240 }}>{r.current ? <><span>{r.current.title}</span> <span className="subtle">{r.current.successes}/{r.current.required}</span></> : r.foundationComplete ? <span className="badge ok">Foundations complete</span> : '—'}</td>
                <td className="num" style={{ minWidth: 110 }}><div className="row" style={{ gap: 6 }}><div className="grow"><Bar value={r.foundationPercent} /></div>{r.foundationPercent}%</div></td>
                <td className="num">{fmt1(r.avgWpm)}</td><td className="num">{r.avgAccuracy == null ? '—' : `${fmt0(r.avgAccuracy)}%`}</td><td className="num">{fmt1(r.bestWpm)}</td>
                <td className="num">{r.successes} / {r.failed}</td><td className="num">{r.minutes} min</td>
                <td className="subtle">{r.lastAt ? fmtDate(r.lastAt, tz) : 'Never'}</td>
                <td>{r.weak.length ? <span className="row wrap" style={{ gap: 4 }}>{r.weak.map((w: string) => <span key={w} className="keycap sm">{w}</span>)}</span> : <span className="subtle">—</span>}</td>
                <td>{r.support.length ? r.support.map((x: string) => <span key={x} className="badge warn" style={{ marginRight: 4 }}>{x}</span>) : <span className="badge ok">On track</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="subtle">Support flags are prompts, not judgements: Not started, Inactive 10+ days, Accuracy below 95% (average of recent attempts), Stuck (6+ unsuccessful attempts and far more failures than successes on the current activity).</p>
        </div>
      )}
      {tab === 'access' && <AccessPanel classId={classId} students={s} />}
      {tab === 'heatmap' && <MasteryView classId={classId} />}
      {tab === 'assessments' && <AssessmentsPanel classId={classId} tz={tz} />}
    </div>
  );
}

function AccessPanel({ classId, students }: { classId: string; students: any[] }) {
  const { data, error, loading, reload } = useLoad(() => get(`/api/teacher/classes/${classId}/access`), [classId]);
  const [student, setStudent] = useState('');
  const [feature, setFeature] = useState('class14');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const toggle = async (f: string) => {
    const g = data.classGrants.find((x: any) => x.feature === f);
    if (g) await del(`/api/teacher/access/${g.id}`); else await post('/api/teacher/access', { feature: f, classId });
    reload();
  };
  return (
    <div className="stack lg">
      <div className="notice"><Icon name="info" /><div>Learning path: Classes 14–15 open automatically when a student completes all 13 lessons. Numbers and Mathematics opens when the student passes both the Class 14 and Class 15 assessments with 95% accuracy and 15 WPM. Use these switches only to open a stage early as an exception (for example, a whole-class demonstration). Every change is recorded in the audit log.</div></div>
      <div className="grid g2">
        {data.features.map((f: string) => {
          const on = data.classGrants.some((x: any) => x.feature === f);
          return (
            <div key={f} className="card row between">
              <div><b>{FEATURE_LABEL[f].title}</b><div className="subtle">{FEATURE_LABEL[f].text}</div></div>
              <button className={`btn ${on ? 'accent' : ''}`} onClick={() => toggle(f)} aria-pressed={on}>{on ? <><Icon name="check" size={16} />Open for class</> : 'Closed'}</button>
            </div>
          );
        })}
      </div>
      <div className="card stack">
        <h3>Individual access</h3>
        <div className="row wrap">
          <select value={student} onChange={(e) => setStudent(e.target.value)} aria-label="Student"><option value="">Choose a student…</option>{students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <select value={feature} onChange={(e) => setFeature(e.target.value)} aria-label="Feature">{data.features.map((f: string) => <option key={f} value={f}>{FEATURE_LABEL[f].title}</option>)}</select>
          <button className="btn primary" disabled={!student} onClick={async () => { await post('/api/teacher/access', { feature, studentId: student }); reload(); }}>Open for student</button>
        </div>
        {data.studentGrants.length > 0 && (
          <div className="row wrap">{data.studentGrants.map((g: any) => <span key={g.id} className="badge brand">{g.student_name}: {FEATURE_LABEL[g.feature].title}<button className="btn ghost sm" style={{ padding: '0 4px' }} aria-label="Remove access" onClick={async () => { await del(`/api/teacher/access/${g.id}`); reload(); }}><Icon name="x" size={14} /></button></span>)}</div>
        )}
      </div>
    </div>
  );
}

function AssessmentsPanel({ classId, tz }: { classId: string; tz: string }) {
  const { data, error, loading } = useLoad(() => get(`/api/teacher/classes/${classId}/assessments`), [classId]);
  const [resp, setResp] = useState<any>(null);
  const [comment, setComment] = useState('');
  useEffect(() => setComment(resp?.teacher_comment ?? ''), [resp]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="stack lg">
      <div className="card">
        <h3 style={{ marginBottom: 10 }}>Independent assessments</h3>
        {data.assessments.length === 0 ? <div className="empty">No assessments yet. Open Class 14 or 15 in the Access tab.</div> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Student</th><th>Assessment</th><th>Date</th><th className="num">Gross WPM</th><th className="num">Correct-char WPM</th><th className="num">Accuracy</th><th className="num">Coverage</th><th>Status</th></tr></thead>
            <tbody>{data.assessments.map((a: any) => (
              <tr key={a.id}><td>{a.display_name}</td><td>{a.title}</td><td className="subtle">{fmtDate(a.finalized_at, tz)}</td><td className="num">{fmt1(a.gross_wpm)}</td><td className="num">{fmt1(a.net_wpm)}</td><td className="num">{fmt1(a.accuracy)}%</td><td className="num">{fmt0(a.coverage * 100)}%</td>
                <td>{a.status === 'invalidated' ? <span className="badge warn" title={JSON.stringify(a.interruptions)}>Interrupted</span> : <span className="badge ok">Valid</span>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 10 }}>Original responses</h3>
        {data.responses.length === 0 ? <div className="empty">No responses yet.</div> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Student</th><th>Status</th><th className="num">Words</th><th className="num">Time</th><th>Submitted</th><th></th></tr></thead>
            <tbody>{data.responses.map((r: any) => (
              <tr key={r.id}><td>{r.display_name}</td><td>{r.status === 'submitted' ? <span className="badge ok">Submitted</span> : <span className="badge">Draft</span>}</td><td className="num">{r.word_count ?? '—'}</td><td className="num">{fmtDuration(r.duration_ms)}</td><td className="subtle">{fmtDate(r.submitted_at, tz)}</td>
                <td><button className="btn sm" onClick={async () => setResp(await get(`/api/teacher/responses/${r.id}`))}>Read</button></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {resp && (
        <Modal wide title={`${resp.display_name}: original response`} onClose={() => setResp(null)}>
          <p className="subtle">{resp.prompt}</p>
          <div className="review-text" style={{ fontFamily: 'var(--font)', maxHeight: 360, margin: '12px 0' }}>{resp.text || <i>Empty</i>}</div>
          <p className="subtle">{resp.word_count ?? 0} words in {fmtDuration(resp.duration_ms)}. Output rate only: not transcription speed, and content is not marked as a typing skill.</p>
          <label className="field" style={{ marginTop: 12 }}>Teacher comment (private to staff)<textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
          <button className="btn primary" style={{ marginTop: 10 }} onClick={async () => { await put(`/api/teacher/responses/${resp.id}/comment`, { comment }); setResp(null); }}>Save comment</button>
        </Modal>
      )}
    </div>
  );
}
