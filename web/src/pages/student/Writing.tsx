/** Original-response examination simulation: normal editing allowed, quiet writing area, timer, autosave. */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { outputRate } from '@homerow/core';
import { post, put, uuid, fmt1, ApiError } from '../../lib/api';
import { Icon } from '../../components/Icon';
import { Loading, ErrorBox } from '../../components/ui';

export default function Writing() {
  const { activityId } = useParams();
  const navigate = useNavigate();
  const [rid] = useState(() => sessionStorage.getItem(`hr_resp_${activityId}`) || uuid());
  const [info, setInfo] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [done, setDone] = useState<any>(null);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'offline'>('idle');
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    sessionStorage.setItem(`hr_resp_${activityId}`, rid);
    post('/api/responses', { activityId, responseId: rid }).then((r) => {
      setInfo(r);
      if (r.response.status === 'submitted') setDone({ response: r.response, rate: outputRate(r.response.text, r.response.duration_ms ?? 0) });
      else if (r.response.text) { setText(r.response.text); }
    }).catch((e) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [activityId, rid]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const limit = (info?.activity.timedSeconds ?? 600) * 1000;
  const elapsed = started ? now - started : 0;
  const remaining = Math.max(0, limit - elapsed);
  useEffect(() => {
    if (!started || done) return;
    const t = setTimeout(async () => { setSaving('saving'); try { await put(`/api/responses/${rid}`, { text, durationMs: elapsed }); setSaving('saved'); } catch { setSaving('offline'); } }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const submit = async () => {
    try { const r = await post(`/api/responses/${rid}/submit`, { text, durationMs: Math.min(elapsed, limit) }); setDone(r); sessionStorage.removeItem(`hr_resp_${activityId}`); }
    catch (e) { setError(e instanceof ApiError ? e.message : String(e)); }
  };
  useEffect(() => { if (started && remaining === 0 && !done) submit(); /* auto-submit at time limit */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, started]);

  if (error) return <div className="practice"><div className="practice-body"><ErrorBox error={error} /><button className="btn" onClick={() => navigate('/learn')}>Back</button></div></div>;
  if (!info) return <div className="practice"><Loading /></div>;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const mm = Math.floor(remaining / 60000), ss = Math.floor((remaining % 60000) / 1000);
  return (
    <div className="practice">
      <div className="practice-top">
        <button className="btn ghost icon-btn" onClick={() => navigate('/learn')} aria-label="Leave"><Icon name="arrow-left" /></button>
        <div className="practice-title grow"><b>{info.activity.title}</b><span>Write your own answer. Editing, Backspace and Delete are allowed.</span></div>
        {started && !done && <span className={`timer ${remaining < 60000 ? 'low' : ''}`} role="timer">{mm}:{String(ss).padStart(2, '0')}</span>}
      </div>
      <div className="practice-body" style={{ maxWidth: 900 }}>
        <div className="card" style={{ width: '100%' }}>
          <span className="subtle">Question</span>
          <p style={{ fontSize: '1.15rem', fontWeight: 600, marginTop: 4 }}>{info.activity.prompt}</p>
        </div>
        {done ? (
          <div className="card pad-lg stack" style={{ width: '100%' }}>
            <h2><Icon name="check" /> Response submitted</h2>
            <div className="grid g3">
              <div className="stat"><span className="label">Words written</span><span className="value">{done.rate.words}</span></div>
              <div className="stat"><span className="label">Time used</span><span className="value">{fmt1((done.response.duration_ms ?? 0) / 60000)}<small>min</small></span></div>
              <div className="stat"><span className="label">Output rate</span><span className="value">{fmt1(done.rate.wordsPerMinute)}<small>words/min</small></span><span className="hint">Writing your own ideas is slower than copying. This is not transcription WPM.</span></div>
            </div>
            <p className="muted">Your teacher can read your response. The content is not marked by this app.</p>
            <button className="btn primary" onClick={() => navigate('/learn')}>Back to lessons</button>
          </div>
        ) : !started ? (
          <div className="card pad-lg stack" style={{ width: '100%' }}>
            <h2>Examination simulation</h2>
            <ul className="muted" style={{ margin: 0, paddingLeft: 18 }}>
              <li>You have {Math.round(limit / 60000)} minutes. The timer starts when you press Start.</li>
              <li>Plan, write and review your answer. Normal editing is allowed.</li>
              <li>Your work is saved automatically and submitted when time runs out.</li>
            </ul>
            <button className="btn primary lg" onClick={() => { const t = Date.now() - (info.response.duration_ms ?? 0); startedAt.current = t; setStarted(t); }} style={{ alignSelf: 'flex-start' }}><Icon name="play" />Start writing</button>
          </div>
        ) : (
          <>
            <textarea aria-label="Your answer" value={text} onChange={(e) => setText(e.target.value)} autoFocus spellCheck={false} autoCorrect="off" autoCapitalize="sentences"
              style={{ width: '100%', minHeight: '46vh', fontSize: '1.1rem', lineHeight: 1.7, padding: 20, borderRadius: 16 }} onPaste={(e) => e.preventDefault()} />
            <div className="row between" style={{ width: '100%' }}>
              <span className="subtle">{words} words · {saving === 'saving' ? 'Saving…' : saving === 'saved' ? 'Saved' : saving === 'offline' ? 'Offline: will save when reconnected' : ''}</span>
              <button className="btn primary" onClick={submit}>Submit answer</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
