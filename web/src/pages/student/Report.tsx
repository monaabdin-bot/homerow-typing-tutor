import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, fmt0, fmt1, fmtDate } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLoad, Loading, ErrorBox, LineChart, Bar, Modal } from '../../components/ui';
import { Icon } from '../../components/Icon';

export default function Report() {
  return <ReportView />;
}

const OBS = [['posture', 'Posture'], ['handPosition', 'Hand position'], ['fingerUsage', 'Finger use'], ['gaze', 'Eyes on screen'], ['concentration', 'Concentration'], ['perseverance', 'Perseverance']] as const;
const OBS_SCALE = ['', 'Needs support', 'Developing', 'Secure', 'Excellent'];

export function ReportView({ studentId }: { studentId?: string }) {
  const { me } = useAuth();
  const { data, error, loading, reload } = useLoad(() => get(studentId ? `/api/teacher/students/${studentId}/report` : '/api/report'), [studentId]);
  const [snap, setSnap] = useState<any>(null);
  const [saved, setSaved] = useState(false);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const save = async () => { await post('/api/report/snapshot', { studentId }); setSaved(true); reload(); };
  return (
    <div className="stack lg">
      <div className="row between wrap no-print">
        <div>{!studentId && <h1>My Typing Proficiency Report</h1>}<p className="muted">Generated {fmtDate(data.generatedAt, me!.school.timezone)}. Assessment results and practice averages are shown separately.</p></div>
        <div className="row">
          <button className="btn" onClick={save} disabled={saved}><Icon name="download" size={18} />{saved ? 'Snapshot saved' : 'Save dated snapshot'}</button>
          <button className="btn primary" onClick={() => window.print()}><Icon name="print" size={18} />Print or save as PDF</button>
        </div>
      </div>
      <ReportBody r={data} tz={me!.school.timezone} teacher={!!studentId} />
      {data.snapshots?.length > 0 && (
        <div className="card no-print">
          <h3 style={{ marginBottom: 10 }}>Earlier snapshots</h3>
          <div className="row wrap">{data.snapshots.map((s: any) => <button key={s.id} className="btn sm" onClick={async () => setSnap(await get(`/api/report/snapshots/${s.id}`))}>{fmtDate(s.created_at, me!.school.timezone)} · {s.reason}</button>)}</div>
        </div>
      )}
      {snap && <Modal wide title={`Snapshot · ${fmtDate(snap.created_at, me!.school.timezone)}`} onClose={() => setSnap(null)}><ReportBody r={snap.data} tz={me!.school.timezone} teacher={!!studentId} /></Modal>}
    </div>
  );
}

function ReportBody({ r, tz, teacher }: { r: any; tz: string; teacher: boolean }) {
  return (
    <div className="stack lg report">
      <div className="card pad-lg">
        <div className="row between wrap" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ gap: 6 }}>
            <span className="subtle">{r.student.name}{r.student.grade ? ` · Grade ${r.student.grade}` : ''}</span>
            <h2>Proficiency level</h2>
            <span className="level-chip"><Icon name="gauge" />{r.level.label}</span>
            <p className="muted" style={{ maxWidth: '60ch' }}>Next goal: <b style={{ color: 'var(--text)' }}>{r.level.nextGoal}</b></p>
            <p className="subtle">School benchmarks: Foundation 15+, Developing 20+, Proficient 25+, Advanced 30+, Fluent 40+, Highly Fluent 50+ WPM, all at 95%+ accuracy. Internal targets, not external exam standards.</p>
          </div>
          <div className="card flat" style={{ minWidth: 260 }}>
            <h3 style={{ marginBottom: 8 }}>Independent assessment</h3>
            {r.assessment ? (
              <div className="stack" style={{ gap: 6 }}>
                <div className="row" style={{ gap: 24 }}>
                  <div className="stat"><span className="label">Speed</span><span className="value">{fmt1(r.assessment.wpm)}<small>WPM</small></span></div>
                  <div className="stat"><span className="label">Accuracy</span><span className="value">{fmt1(r.assessment.accuracy)}<small>%</small></span></div>
                </div>
                <span className="subtle">{r.assessment.title} · {fmtDate(r.assessment.date, tz, false)} · {r.assessment.charsTyped} characters ({fmt0(r.assessment.coverage)}% of passage)</span>
              </div>
            ) : <p className="muted">Not yet assessed.</p>}
          </div>
        </div>
      </div>

      {r.missing?.length > 0 && (
        <div className="notice warn"><Icon name="info" /><div><b>Missing data</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{r.missing.map((m: string) => <li key={m}>{m}</li>)}</ul></div></div>
      )}

      <div className="grid g3">
        <div className="card"><h3 style={{ marginBottom: 10 }}>Practice (drills)</h3>
          <div className="grid g2" style={{ gap: 12 }}>
            <div className="stat"><span className="label">Avg speed</span><span className="value">{fmt1(r.practice.averageWpm)}<small>WPM</small></span><span className="hint">last {r.practice.averageWindow} attempts</span></div>
            <div className="stat"><span className="label">Avg accuracy</span><span className="value">{fmt1(r.practice.averageAccuracy)}<small>%</small></span></div>
            <div className="stat"><span className="label">Best speed</span><span className="value">{fmt1(r.practice.bestWpm)}<small>WPM</small></span><span className="hint">at 95%+ accuracy</span></div>
            <div className="stat"><span className="label">Practice time</span><span className="value">{r.practice.totalActiveMinutes}<small>min</small></span></div>
          </div>
        </div>
        <div className="card"><h3 style={{ marginBottom: 10 }}>Curriculum</h3>
          <Bar value={r.curriculum.percent} /><p className="muted" style={{ marginTop: 8 }}>{r.curriculum.done}/{r.curriculum.total} foundation activities ({r.curriculum.percent}%)</p>
          <p className="subtle" style={{ marginTop: 6 }}>Completed lessons: {r.curriculum.completedLessons.join(', ') || 'none yet'}</p>
          <p className="subtle">Still to complete: {r.curriculum.incompleteLessons.join(', ') || 'none'}</p>
          <p className="subtle" style={{ marginTop: 6 }}>{r.practice.successful} successful and {r.practice.unsuccessful} unsuccessful attempts</p>
        </div>
        <div className="card"><h3 style={{ marginBottom: 10 }}>Compared with the start</h3>
          {r.baseline ? (
            <div className="stack" style={{ gap: 6 }}>
              <span className="subtle">{r.baseline.label}</span>
              <div className="row" style={{ gap: 24 }}>
                <div className="stat"><span className="label">Then</span><span className="value" style={{ fontSize: '1.2rem' }}>{fmt1(r.baseline.wpm)} WPM · {fmt0(r.baseline.accuracy)}%</span></div>
              </div>
              {(r.assessment || r.practice.averageWpm) && <div className="stat"><span className="label">Now ({r.assessment && r.baseline.kind === 'assessment' ? 'assessment' : 'recent practice'})</span><span className="value" style={{ fontSize: '1.2rem' }}>{fmt1(r.assessment && r.baseline.kind === 'assessment' ? r.assessment.wpm : r.practice.averageWpm)} WPM · {fmt0(r.assessment && r.baseline.kind === 'assessment' ? r.assessment.accuracy : r.practice.averageAccuracy)}%</span></div>}
            </div>
          ) : <p className="muted">Not enough data yet.</p>}
        </div>
      </div>

      <div className="card"><h3 style={{ marginBottom: 10 }}>Trend (weekly practice averages)</h3>
        <LineChart points={r.trend.map((t: any) => ({ x: t.week.slice(5), a: t.wpm, b: t.accuracy }))} />
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card"><h3 style={{ marginBottom: 10 }}>Keys</h3>
          {r.keys.weak.length ? <>
            <p className="subtle">Keys below 95% (only keys with enough practice are shown)</p>
            <div className="table-wrap" style={{ marginTop: 8 }}><table className="table"><thead><tr><th>Key</th><th className="num">Accuracy</th><th className="num">Times expected</th><th className="num">Errors</th><th className="num">Reaction</th></tr></thead>
              <tbody>{r.keys.weak.map((k: any) => <tr key={k.char}><td><span className="keycap sm">{k.label}</span></td><td className="num">{fmt1(k.accuracy)}%</td><td className="num">{k.opportunities}</td><td className="num">{k.errors}</td><td className="num">{k.latency ? `${k.latency} ms` : '—'}</td></tr>)}</tbody></table></div>
          </> : <p className="muted">No weak keys with sufficient evidence.</p>}
          {r.keys.strong.length > 0 && <><p className="subtle" style={{ marginTop: 12 }}>Strongest keys</p><div className="row wrap" style={{ gap: 6, marginTop: 6 }}>{r.keys.strong.map((k: any) => <span key={k.char} className="badge ok"><span className="keycap sm">{k.label}</span>{fmt0(k.accuracy)}%</span>)}</div></>}
          {r.keys.confusions.length > 0 && <><p className="subtle" style={{ marginTop: 12 }}>Commonly confused</p><div className="row wrap" style={{ gap: 6, marginTop: 6 }}>{r.keys.confusions.map((c: any, i: number) => <span key={i} className="badge"><span className="keycap sm">{c.expectedLabel}</span>→<span className="keycap sm">{c.actualLabel}</span>×{c.count}</span>)}</div></>}
        </div>
        <div className="card"><h3 style={{ marginBottom: 10 }}>Rows, hands, fingers and character types</h3>
          <div className="stack" style={{ gap: 8 }}>
            {r.keys.groups.map((g: any) => (
              <div key={g.id} className="row" style={{ gap: 10 }}><span style={{ width: 170 }} className="muted">{g.label}</span><div className="grow">{g.sufficient ? <Bar value={g.accuracy} /> : <span className="subtle">Not enough data</span>}</div><b style={{ width: 50, textAlign: 'right' }}>{g.sufficient ? `${fmt0(g.accuracy)}%` : ''}</b></div>
            ))}
          </div>
          {r.sustained && <p className="subtle" style={{ marginTop: 12 }}>Sustained performance in the assessment: {fmt0(r.sustained.firstHalfAccuracy)}% accuracy in the first half, {fmt0(r.sustained.secondHalfAccuracy)}% in the second half.</p>}
        </div>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card"><h3 style={{ marginBottom: 6 }}>Teacher observations</h3>
          <p className="subtle" style={{ marginBottom: 10 }}>Posture, hand position, finger use and gaze are observed by your teacher. The app never infers them from keystrokes.</p>
          {r.observations.length ? (
            <div className="table-wrap"><table className="table"><thead><tr><th>Date</th>{OBS.map(([, l]) => <th key={l}>{l}</th>)}</tr></thead>
              <tbody>{r.observations.slice(0, 4).map((o: any, i: number) => <tr key={i}><td className="subtle">{fmtDate(o.date, tz, false)}</td>{OBS.map(([k]) => <td key={k}>{o[k] ? OBS_SCALE[o[k]] : '—'}</td>)}</tr>)}</tbody></table></div>
          ) : <p className="muted">No observations recorded yet.</p>}
          {teacher && r.observations[0]?.notes && <p className="muted" style={{ marginTop: 8 }}>Latest note: {r.observations[0].notes}</p>}
        </div>
        <div className="card"><h3 style={{ marginBottom: 10 }}>Next steps</h3>
          <p><b>{r.nextSteps.goal}</b></p>
          <p className="muted" style={{ marginTop: 6 }}>{r.nextSteps.practicePlan}</p>
          <div className="stack" style={{ marginTop: 12, gap: 8 }}>
            {r.nextSteps.current && <Link className="btn primary no-print" to={`/practice/${r.nextSteps.current.activityId}`}><Icon name="play" size={16} />Start practice: {r.nextSteps.current.title}</Link>}
            {r.nextSteps.recommendations.map((x: any) => x.activityIds?.[0] && (
              <div key={x.id} className="row between card flat" style={{ padding: 12 }}><div><b style={{ fontSize: '.92rem' }}>{x.title}</b><div className="subtle">{x.reason}</div></div>{!teacher && <Link className="btn sm no-print" to={`/practice/${x.activityIds[0]}?ctx=rec:${x.id}`}>Start practice</Link>}</div>
            ))}
          </div>
          {r.responses.length > 0 && <><div className="divider" /><p className="subtle">Original writing: {r.responses.filter((x: any) => x.status === 'submitted').map((x: any) => `${x.words} words in ${x.minutes} min (${x.wordsPerMinute ?? '—'} words/min, output rate, not transcription WPM)`).join('; ') || 'not submitted'}</p></>}
        </div>
      </div>
    </div>
  );
}
