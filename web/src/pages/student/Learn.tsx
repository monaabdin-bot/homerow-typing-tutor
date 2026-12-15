import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { get } from '../../lib/api';
import { useLoad, Loading, ErrorBox, Dots, Bar } from '../../components/ui';
import { Icon } from '../../components/Icon';

const KEY_TOKEN = (k: string) => (k === 'Left Shift' ? 'L Shift' : k === 'Right Shift' ? 'R Shift' : k.length === 1 ? k.toUpperCase() : k);

export default function Learn() {
  const { data, error, loading, reload } = useLoad(() => get('/api/course'));
  const navigate = useNavigate();
  const loc = useLocation();
  useEffect(() => {
    if (data && loc.hash) document.getElementById(loc.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [data, loc.hash]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const units: any[] = data.units;
  const s = data.summary;
  const by = (p: string) => units.filter((u) => u.pathway === p);
  const open = (a: any) => (a.kind === 'response' ? navigate(`/write/${a.id}`) : navigate(`/practice/${a.id}`));

  return (
    <div className="stack lg">
      <div className="row between wrap">
        <div>
          <h1>Lessons</h1>
          <p className="muted">Work at your own pace. Each activity needs three successful attempts: 95% accuracy, 15 WPM and no more than the allowed errors.</p>
        </div>
        <div className="card flat row" style={{ padding: '12px 16px', minWidth: 260 }}>
          <div className="grow"><div className="subtle">Touch-Typing Essentials</div><Bar value={s.foundationPercent} /></div><b>{s.foundationPercent}%</b>
        </div>
      </div>

      <section id="foundation" className="stack" aria-labelledby="f-title">
        <div className="section-title"><h2 id="f-title">Touch-Typing Essentials</h2><span className="subtle">Classes 1–13 · lesson → practice 1 → practice 2</span></div>
        {by('foundation').map((u, i) => <LessonCard key={u.id} unit={u} n={i + 1} onOpen={open} />)}
      </section>

      <section id="exam" className="stack" aria-labelledby="e-title">
        <div className="section-title"><h2 id="e-title">Fluency and Examination Readiness</h2><span className="subtle">Classes 14–15</span></div>
        {s.examOpen && !s.foundationComplete && <div className="notice warn"><Icon name="info" /><div>Your teacher has opened this section early for you. Normally it opens after all 13 lessons.</div></div>}
        {!s.examOpen && <div className="notice"><Icon name="lock" /><div>Opens when you have completed all 13 lessons of Touch-Typing Essentials ({s.foundationDone}/{s.foundationTotal} activities done).</div></div>}
        {s.examOpen && <div className="notice"><Icon name="target" /><div>Pass both assessments with <b>95% accuracy and 15 WPM</b> to open Numbers and Mathematics.
          <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>
            <span className={`badge ${s.exam?.c14Passed ? 'ok' : ''}`}>{s.exam?.c14Passed ? '✓' : '○'} Class 14 assessment{s.exam?.c14 ? ` · best ${Math.round(s.exam.c14.wpm)} WPM, ${Math.round(s.exam.c14.accuracy)}%` : ' · not taken yet'}</span>
            <span className={`badge ${s.exam?.c15Passed ? 'ok' : ''}`}>{s.exam?.c15Passed ? '✓' : '○'} Class 15 paragraph assessment{s.exam?.c15 ? ` · best ${Math.round(s.exam.c15.wpm)} WPM, ${Math.round(s.exam.c15.accuracy)}%` : ' · not taken yet'}</span>
          </div></div></div>}
        {by('class14').concat(by('class15')).map((u) => <LessonCard key={u.id} unit={u} n={u.classNumber} onOpen={open} />)}
      </section>

      <section id="maths" className="stack" aria-labelledby="m-title">
        <div className="section-title"><h2 id="m-title">Numbers and Mathematics</h2><span className="subtle">Class 16 introduction, then modules M1–M5 at your own pace</span></div>
        {s.mathsOpen && !(s.exam?.c14Passed && s.exam?.c15Passed) && <div className="notice warn"><Icon name="info" /><div>Your teacher has opened this section early for you. Normally it opens after passing the Class 14 and Class 15 assessments.</div></div>}
        {!s.mathsOpen && <div className="notice"><Icon name="lock" /><div>Opens when you pass both the Class 14 and Class 15 assessments with 95% accuracy and 15 WPM.</div></div>}
        {by('class16').concat(by('maths')).map((u) => <LessonCard key={u.id} unit={u} n={u.classNumber ?? u.code} onOpen={open} />)}
      </section>

      <section id="advance" className="stack" aria-labelledby="a-title">
        <div className="section-title"><h2 id="a-title">Advance My Typing</h2><span className="subtle">Optional milestones: 15 · 20 · 25 · 30 · 40 · 50 WPM at 95%+</span></div>
        {!s.fluencyOpen && <div className="notice"><Icon name="lock" /><div>Opens when you finish the 13 foundation lessons, or earlier if your teacher allows it.</div></div>}
        {by('fluency').concat(by('supplementary')).map((u) => <LessonCard key={u.id} unit={u} n={u.code} onOpen={open} />)}
      </section>
    </div>
  );
}

function LessonCard({ unit, n, onOpen, teacherGate }: { unit: any; n: any; onOpen: (a: any) => void; teacherGate?: boolean }) {
  const acts = unit.activities as any[];
  const done = acts.length > 0 && acts.every((a) => a.progress?.completed);
  const current = acts.some((a) => a.progress?.status === 'current');
  const locked = acts.every((a) => !a.progress?.unlocked);
  // Units with several or long-named exercises list them on their own row, numbered in order
  const wide = acts.length > 3 || ['class14', 'class15', 'class16', 'fluency', 'supplementary'].includes(unit.pathway);
  return (
    <article className={`card lesson-card ${wide ? 'wide' : ''} ${done ? 'done' : ''} ${current ? 'current' : ''} ${locked ? 'locked' : ''}`} aria-label={unit.title}>
      <div className="lesson-num" aria-hidden="true">{done ? <Icon name="check" size={24} stroke={2.6} /> : locked ? <Icon name="lock" size={20} /> : n}</div>
      <div className="stack" style={{ gap: 6, minWidth: 0 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <h3>{unit.title}</h3>
          {unit.newKeys?.length > 0 && <span className="row" style={{ gap: 4 }}>{unit.newKeys.map((k: string) => <span key={k} className="keycap sm">{KEY_TOKEN(k)}</span>)}</span>}
          {teacherGate && locked && <span className="badge">Teacher opens</span>}
        </div>
        <p className="muted" style={{ fontSize: '.9rem' }}>{unit.focus}</p>
      </div>
      <div className="act-pills">
        {acts.map((a, idx) => {
          const p = a.progress;
          const st = p?.status ?? 'locked';
          const label = a.kind === 'lesson' ? 'Lesson' : a.kind === 'practice1' ? 'Practice 1' : a.kind === 'practice2' ? 'Practice 2' : a.title;
          return (
            <button key={a.id} className={`act-pill ${st}`} disabled={!p?.unlocked} onClick={() => onOpen(a)}
              aria-label={`${label}: ${st === 'locked' ? 'locked' : st === 'completed' ? 'completed' : `${p?.successes ?? 0} of ${p?.required ?? 3} successful`}`}>
              {st === 'locked' ? <Icon name="lock" size={14} /> : st === 'completed' ? <Icon name="check" size={14} /> : a.kind === 'assessment' ? <Icon name="clock" size={14} /> : a.kind === 'response' ? <Icon name="pen" size={14} /> : <Icon name="play" size={14} />}
              {wide && <span className="step-num">{idx + 1}</span>}{label}
              {p && p.required > 1 && st !== 'locked' && <Dots n={p.successes} of={p.required} />}
              {a.timedSeconds && <span className="subtle">{Math.round(a.timedSeconds / 60)} min</span>}
            </button>
          );
        })}
      </div>
    </article>
  );
}
