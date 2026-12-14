import { Link, useNavigate } from 'react-router-dom';
import { get, post, fmt0, fmt1, fmtDate } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLoad, Loading, ErrorBox, Ring, Dots, LineChart, PRIORITY_LABEL } from '../../components/ui';
import { Icon } from '../../components/Icon';

export default function Dashboard({ view = 'home' }: { view?: 'home' | 'progress' }) {
  const { me } = useAuth();
  const { data, error, loading, reload } = useLoad(() => get('/api/dashboard'));
  const navigate = useNavigate();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const d = data!;
  const tz = me!.school.timezone;
  const first = d.user.name.split(' ')[0];
  const cur = d.progress.current;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date()));
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const startRec = async (r: any) => {
    const id = r.activity_ids.find((x: string) => x) as string;
    navigate(`/practice/${id}?ctx=rec:${r.id}`);
  };
  void post;

  return (
    <div className="stack lg">
      {view === 'progress' && (
        <div>
          <h1>My Progress</h1>
          <p className="muted">Your practice numbers and the extra practice suggested for you. Numbers become meaningful after a few lessons, so don't worry about them at the start.</p>
        </div>
      )}
      {view === 'home' && <section className="hero" aria-labelledby="hero-title">
        <svg className="hero-keys" width="420" height="240" viewBox="0 0 420 240" aria-hidden="true">
          {[0, 1, 2].map((r) => Array.from({ length: 7 }, (_, c) => <rect key={`${r}${c}`} x={c * 58 + r * 18} y={r * 66} width="50" height="56" rx="12" fill="#fff" />))}
        </svg>
        <div className="row wrap" style={{ alignItems: 'stretch', gap: 28, position: 'relative' }}>
          <div className="stack grow" style={{ minWidth: 280, justifyContent: 'space-between' }}>
            <div>
              <h1 id="hero-title">{greet}, {first}</h1>
              <p className="motto">Correct technique today. Effortless typing tomorrow.</p>
            </div>
            {cur ? (
              <div className="continue">
                <div className="subtle" style={{ color: 'rgba(255,255,255,.8)', fontWeight: 600, textTransform: 'uppercase', fontSize: '.75rem', letterSpacing: '.06em' }}>Continue learning</div>
                <div className="row between wrap" style={{ marginTop: 6 }}>
                  <div>
                    <b style={{ fontSize: '1.15rem' }}>{cur.unitTitle}</b>
                    <div className="row" style={{ marginTop: 4, gap: 10 }}><span style={{ opacity: .9 }}>{cur.title}</span><Dots n={cur.successes} of={cur.required} /><span style={{ opacity: .85, fontSize: '.85rem' }}>{Math.min(cur.successes, cur.required)}/{cur.required} successful</span></div>
                  </div>
                  <Link className="btn primary lg" to={`/practice/${cur.activityId}`}><Icon name="play" size={18} />{cur.attempts ? 'Continue' : 'Start'}</Link>
                </div>
              </div>
            ) : d.progress.foundationComplete ? (
              <div className="continue"><b>Foundations complete. Well done!</b><div style={{ opacity: .9 }}>Keep building fluency in Advance My Typing.</div></div>
            ) : null}
          </div>
          <div className="stack" style={{ alignItems: 'center', justifyContent: 'center', minWidth: 160 }}>
            <Ring value={d.progress.foundationPercent} size={132} stroke={11} color="#ffffff" track="rgba(255,255,255,.22)" label={<span style={{ color: '#fff' }}>{d.progress.foundationPercent}%</span>} sub={<span style={{ color: 'rgba(255,255,255,.85)' }}>{d.progress.foundationDone}/{d.progress.foundationTotal} activities</span>} />
            <span style={{ fontSize: '.85rem', opacity: .9 }}>Touch-Typing Essentials</span>
          </div>
        </div>
      </section>}

      {view === 'progress' && <section className="grid g4" aria-label="Your numbers">
        <StatCard icon="clock" label="Practice time" value={`${d.stats.practiceMinutes}`} unit="min" />
        <StatCard icon="gauge" label="Average speed" value={fmt0(d.stats.avgWpm)} unit="WPM" hint={d.stats.bestWpm ? `Best ${fmt1(d.stats.bestWpm)} WPM at 95%+` : 'Best appears after a 95%+ attempt'} />
        <StatCard icon="target" label="Average accuracy" value={fmt0(d.stats.avgAccuracy)} unit="%" hint={d.stats.bestAccuracy ? `Best ${fmt1(d.stats.bestAccuracy)}%` : undefined} />
        <StatCard icon="check" label="Successful attempts" value={String(d.stats.successes)} hint={`${d.stats.completed} completed attempts`} />
      </section>}

      {view === 'progress' && (
          <section aria-labelledby="rec-title">
            <div className="section-title" style={{ marginTop: 0 }}><h2 id="rec-title">Recommended for you</h2><span className="subtle">Updated after each exercise</span></div>
            <div className="stack">
              {d.recommendations.filter((r: any) => r.kind !== 'continue').slice(0, 4).map((r: any) => (
                <article key={r.id} className={`card rec-card p${r.priority}`}>
                  <div className="row between"><h3>{r.title}</h3><span className={`badge ${r.priority === 1 ? 'accent' : 'brand'}`}>{PRIORITY_LABEL[r.priority]}</span></div>
                  <p className="muted" style={{ fontSize: '.9rem' }}><Icon name="info" size={15} /> {r.reason}</p>
                  {r.target_keys?.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{r.target_keys.map((k: string) => <span key={k} className="keycap sm">{k === ' ' ? 'Space' : k}</span>)}</div>}
                  <div className="row between wrap">
                    <span className="subtle">{r.exercise_count} exercise{r.exercise_count === 1 ? '' : 's'} · about {r.estimated_minutes} min · target {r.target?.minAccuracy ?? 95}% / {r.target?.minWpm ?? 15} WPM · {r.progress.done}/{r.progress.total} done</span>
                    <button className="btn primary sm" onClick={() => startRec(r)}><Icon name="play" size={15} />Start practice</button>
                  </div>
                </article>
              ))}
              {d.recommendations.filter((r: any) => r.kind !== 'continue').length === 0 && <div className="empty">No extra practice needed right now. Keep following your lessons.</div>}
            </div>
          </section>
      )}

      {view === 'home' && d.assignments.length > 0 && (
          <section aria-labelledby="asg-title">
            <div className="section-title" style={{ marginTop: 0 }}><h2 id="asg-title">From your teacher</h2></div>
            <div className="stack">
              {d.assignments.length === 0 && <div className="empty">No assigned practice at the moment.</div>}
              {d.assignments.map((a: any) => {
                const done = a.successes >= a.required_successes;
                return (
                  <article key={a.id} className="card rec-card" style={{ borderLeftColor: done ? 'var(--accent)' : 'var(--gold)' }}>
                    <div className="row between"><h3>{a.title}</h3>{done ? <span className="badge ok"><Icon name="check" size={14} />Done</span> : a.due_at ? <span className="badge gold">Due {fmtDate(a.due_at, tz, false)}</span> : <span className="badge">Assigned</span>}</div>
                    {a.instructions && <p className="muted" style={{ fontSize: '.9rem' }}>{a.instructions}</p>}
                    <div className="row between wrap">
                      <span className="subtle">{Math.min(a.successes, a.required_successes)}/{a.required_successes} successful · {a.attempts} attempts</span>
                      <Link className="btn sm" to={`/practice/${a.activity_id}?ctx=assignment:${a.id}`}><Icon name="play" size={15} />{done ? 'Practise again' : 'Start'}</Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
      )}

      {view === 'home' && <>
      <section aria-labelledby="paths-title">
        <div className="section-title"><h2 id="paths-title">Your learning paths</h2></div>
        <div className="grid g4">
          <PathCard to="/learn#foundation" icon="keyboard" color="var(--brand)" bg="var(--brand-soft)" title="Touch-Typing Essentials" text={`13 lessons · ${d.progress.foundationPercent}% complete`} status="Required" />
          <PathCard to="/learn#exam" icon="pen" color="var(--accent)" bg="var(--accent-soft)" title="Fluency and Exam Readiness" text="Classes 14–15: assessment and writing" status={d.progress.examOpen ? 'Open' : 'After all 13 lessons'} />
          <PathCard to="/learn#maths" icon="calc" color="var(--warn)" bg="var(--gold-soft)" title="Numbers and Mathematics" text="Class 16 and modules M1–M5" status={d.progress.mathsOpen ? 'Open' : 'After passing Classes 14 and 15'} />
          <PathCard to="/learn#advance" icon="arrow-up" color="var(--brand-strong)" bg="var(--surface-2)" title="Advance My Typing" text="Fluency F1–F5 and extra punctuation" status={d.progress.fluencyOpen ? 'Open' : 'After the foundations'} />
        </div>
      </section>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <section className="card" aria-labelledby="trend-title">
          <div className="card-head"><h3 id="trend-title"><Icon name="chart" />Your progress</h3><Link to="/report" className="btn sm ghost">Full report</Link></div>
          <LineChart points={d.trend.map((t: any) => ({ x: fmtDate(t.finalized_at, tz, false).replace(/ \d{4}$/, ''), a: t.gross_wpm, b: t.accuracy }))} />
        </section>
        <section className="card" aria-labelledby="weak-title">
          <div className="card-head"><h3 id="weak-title"><Icon name="keyboard" />My Keyboard Mastery</h3><Link to="/mastery" className="btn sm ghost">Open</Link></div>
          {d.weak.length ? (
            <>
              <p className="muted" style={{ marginBottom: 10 }}>Keys that need more practice (based on enough attempts):</p>
              <div className="row wrap">{d.weak.map((w: any) => <span key={w.char} className="badge warn"><span className="keycap sm">{w.label}</span>{fmt0(w.accuracy)}%</span>)}</div>
            </>
          ) : <p className="muted">No weak keys identified yet. The map fills in as you practise: each key needs about 20 tries across 3 attempts before we judge it.</p>}
        </section>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <section className="card" aria-labelledby="hist-title">
          <div className="card-head"><h3 id="hist-title"><Icon name="history" />Recent practice</h3><Link to="/history" className="btn sm ghost">All history</Link></div>
          {d.history.length === 0 ? <div className="empty">Your attempts will appear here.</div> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>When</th><th>Activity</th><th className="num">WPM</th><th className="num">Accuracy</th><th>Result</th></tr></thead>
              <tbody>{d.history.slice(0, 7).map((h: any) => (
                <tr key={h.id}><td className="subtle">{fmtDate(h.finalized_at, tz)}</td><td>{h.unit_title} · {h.title}</td><td className="num">{fmt1(h.gross_wpm)}</td><td className="num">{fmt1(h.accuracy)}%</td>
                  <td>{h.status === 'invalidated' ? <span className="badge">Not counted</span> : h.mode === 'assessment' ? <span className="badge brand">Assessment</span> : h.passed ? <span className="badge ok"><Icon name="check" size={13} />Success</span> : <span className="badge warn">Try again</span>}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
        <section className="card" aria-labelledby="ach-title">
          <div className="card-head"><h3 id="ach-title"><Icon name="trophy" />Achievements and personal bests</h3></div>
          {d.achievements.length === 0 ? <div className="empty">Achievements reward accuracy, consistency and improvement. Your first one comes with your first successful attempt.</div> : (
            <div className="grid g2">{d.achievements.slice(0, 8).map((a: any) => (
              <div key={a.code} className="achv"><div className="medal"><Icon name={a.icon === 'home' ? 'home' : a.icon === 'flame' ? 'flame' : a.icon === 'gauge' ? 'gauge' : a.icon === 'target' ? 'target' : 'trophy'} /></div><div><b style={{ fontSize: '.9rem' }}>{a.title}</b><div className="subtle">{fmtDate(a.earnedAt, tz, false)}</div></div></div>
            ))}</div>
          )}
        </section>
      </div>
      </>}
    </div>
  );
}

function StatCard({ icon, label, value, unit, hint }: { icon: string; label: string; value: string; unit?: string; hint?: string }) {
  return (
    <div className="card row" style={{ alignItems: 'flex-start' }}>
      <div className="pathway-icon" style={{ background: 'var(--surface-2)', color: 'var(--brand)', width: 40, height: 40 }}><Icon name={icon} /></div>
      <div className="stat"><span className="label">{label}</span><span className="value">{value}{unit && <small>{unit}</small>}</span>{hint && <span className="hint">{hint}</span>}</div>
    </div>
  );
}

function PathCard({ to, icon, color, bg, title, text, status }: { to: string; icon: string; color: string; bg: string; title: string; text: string; status: string }) {
  return (
    <Link to={to} className="card pathway-card">
      <div className="pathway-icon" style={{ background: bg, color }}><Icon name={icon} size={22} /></div>
      <b>{title}</b>
      <span className="muted" style={{ fontSize: '.88rem' }}>{text}</span>
      <span className="badge" style={{ alignSelf: 'flex-start' }}>{status}</span>
    </Link>
  );
}
