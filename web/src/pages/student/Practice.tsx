/**
 * Distraction-free practice screen.
 * Input: a hidden, focused <textarea> receives physical keyboard input. We use
 * `beforeinput` (cancelled, so the textarea stays empty) with `input` and
 * `compositionend` as fallbacks, and a flag prevents double counting.
 * Backspace/Delete, paste, drop, autocorrect and auto-repeat are blocked in drills.
 * The on-screen keyboard is guidance only: it is not clickable.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import {
  TypingEngine, computeMetrics, evaluateAttempt, effectiveErrorLimit, charInfo, US_QWERTY, expectedCharForCode, describeChar,
  ACTIVITY_KIND_LABEL, type MasteryRule,
} from '@homerow/core';
import { post, get, finalizeAttempt, uuid, fmt1, fmt0, fmtDuration, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Keyboard, Hands, fingerHint, isMac } from '../../components/Keyboard';
import { Icon } from '../../components/Icon';
import { Bar, Dots, Loading, ErrorBox, Toast } from '../../components/ui';
import { PrepReminder, TIPS } from '../../components/Prep';

type Phase = 'loading' | 'prep' | 'ready' | 'typing' | 'submitting' | 'result' | 'error';

interface StartData {
  attemptId: string;
  activity: { id: string; code: string; kind: string; title: string; unitCode: string; unitTitle: string; unitFocus: string; pathway: string; guidance: string; timedSeconds: number | null; newKeys: string[] };
  text: string; rule: MasteryRule & { assessment?: boolean; interruptionLimitMs?: number }; mode: 'practice' | 'assessment'; permitted: string;
  progress: { successes: number; required: number; completed: boolean } | null;
  previous: { gross_wpm: number; accuracy: number; errors: number } | null;
}

const PREP_KEY = 'hr_prep_seen';

export default function Practice() {
  const { activityId } = useParams();
  const [params] = useSearchParams();
  const preview = params.get('preview') === '1';
  const ctx = params.get('ctx') ?? '';
  const navigate = useNavigate();
  const { me } = useAuth();
  const [phase, setPhase] = useState<Phase>('loading');
  const [data, setData] = useState<StartData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);
  const [tipIdx, setTipIdx] = useState(() => Math.floor(Math.random() * TIPS.length));
  const [toast, setToast] = useState<string | null>(null);
  const [runKey, setRunKey] = useState(0);

  const context = useMemo(() => {
    const [k, v] = ctx.split(':');
    return k === 'assignment' ? { assignmentId: v } : k === 'rec' ? { recommendationId: v } : {};
  }, [ctx]);

  const start = useCallback(async () => {
    setPhase('loading'); setResult(null); setError(null); setRunKey((k) => k + 1);
    try {
      let d: StartData;
      if (preview) {
        const v = await get(`/api/teacher/activities/${activityId}/versions`);
        const pub = v.versions.find((x: any) => x.status === 'published') ?? v.versions[0];
        d = {
          attemptId: 'preview', text: pub.text, mode: v.activity.kind === 'assessment' ? 'assessment' : 'practice', permitted: v.permitted.join(''),
          activity: { id: v.activity.id, code: v.activity.code, kind: v.activity.kind, title: v.activity.title, unitCode: v.activity.unit_code, unitTitle: v.activity.unit_title, unitFocus: v.activity.unit_focus, pathway: v.activity.pathway, guidance: v.activity.guidance, timedSeconds: v.activity.timed_seconds, newKeys: v.newKeys },
          rule: { minAccuracy: 95, minWpm: 15, maxErrors: 5, requiredSuccesses: 3, requireCompletion: true, noCorrections: true, speedMeasure: 'gross' }, progress: null, previous: null,
        };
      } else {
        d = await post<StartData>('/api/attempts', { activityId, attemptId: uuid(), context });
      }
      setData(d);
      const seen = sessionStorage.getItem(PREP_KEY);
      setPhase(seen || d.mode === 'assessment' ? 'ready' : 'prep');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      setPhase('error');
    }
  }, [activityId, context, preview]);

  useEffect(() => { start(); }, [start]);

  if (phase === 'loading') return <div className="practice"><Loading label="Preparing your exercise" /></div>;
  if (phase === 'error' || !data) return (
    <div className="practice"><div className="practice-body"><ErrorBox error={error ?? 'Unable to start.'} /><Link className="btn" to="/learn">Back to lessons</Link></div></div>
  );
  if (phase === 'prep') return (
    <div className="practice">
      <TopBar data={data} onExit={() => navigate(-1)} preview={preview} />
      <div className="practice-body" style={{ maxWidth: 980 }}>
        <PrepReminder onReady={() => { sessionStorage.setItem(PREP_KEY, '1'); setPhase('ready'); }} />
      </div>
    </div>
  );
  if (phase === 'result' && result) return (
    <div className="practice">
      <TopBar data={result.progress ? { ...data, progress: result.progress } : data} onExit={() => navigate(-1)} preview={preview} />
      <div className="practice-body" style={{ maxWidth: 980 }}>
        <ResultView data={data} result={result} tip={TIPS[tipIdx % TIPS.length]} preview={preview}
          onRetry={() => { setTipIdx((i) => i + 1); start(); }}
          onNext={(id) => navigate(`/practice/${id}`)} onBack={() => navigate(me?.user.role === 'student' ? '/learn' : -1 as any)} />
      </div>
      {toast && <Toast onDone={() => setToast(null)}>{toast}</Toast>}
    </div>
  );
  return (
    <TypingSession key={`${data.attemptId}-${runKey}`} data={data} preview={preview}
      showLiveSpeedDefault={me?.school.settings?.showLiveSpeed !== false}
      onExit={async (engineStarted) => {
        if (!preview && engineStarted) await post(`/api/attempts/${data.attemptId}/abandon`, {}).catch(() => {});
        navigate(-1);
      }}
      onRestart={async () => { if (!preview) await post(`/api/attempts/${data.attemptId}/abandon`, {}).catch(() => {}); start(); }}
      onFinished={async (payload, localEval) => {
        setPhase('submitting');
        if (preview) { setResult({ preview: true, ...localEval }); setPhase('result'); return; }
        try {
          const r = await finalizeAttempt(data.attemptId, payload);
          setResult(r);
          if (r.newAchievements?.length) setToast(`Achievement unlocked: ${r.newAchievements.map((a: any) => a.title).join(', ')}`);
        } catch (e) {
          setResult({ offline: true, message: e instanceof ApiError ? e.message : String(e), ...localEval });
        }
        setPhase('result');
      }}
      submitting={phase === 'submitting'}
    />
  );
}

function TopBar({ data, onExit, preview, right }: { data: StartData; onExit: () => void; preview?: boolean; right?: React.ReactNode }) {
  const isFoundation = data.activity.pathway === 'foundation' || data.activity.pathway === 'maths';
  return (
    <div className="practice-top">
      <button className="btn ghost icon-btn" onClick={onExit} aria-label="Leave exercise"><Icon name="arrow-left" /></button>
      <div className="practice-title grow">
        <b>{data.activity.unitTitle} · {ACTIVITY_KIND_LABEL[data.activity.kind as keyof typeof ACTIVITY_KIND_LABEL] === data.activity.title ? data.activity.title : data.activity.title}</b>
        <span>{data.mode === 'assessment' ? 'Independent assessment · guidance hidden · corrections off' : data.activity.unitFocus}</span>
      </div>
      {preview && <span className="badge gold">Teacher preview: results are not saved</span>}
      {data.progress && isFoundation && (
        <span className="row hide-in-focus" style={{ gap: 8 }}>
          <Dots n={data.progress.successes} of={data.progress.required} />
          <span className="subtle">{Math.min(data.progress.successes, data.progress.required)}/{data.progress.required} successful</span>
        </span>
      )}
      {right}
    </div>
  );
}

interface SessionProps {
  data: StartData; preview: boolean; showLiveSpeedDefault: boolean; submitting: boolean;
  onExit: (started: boolean) => void; onRestart: () => void;
  onFinished: (payload: any, localEval: any) => void;
}

function TypingSession({ data, preview, showLiveSpeedDefault, submitting, onExit, onRestart, onFinished }: SessionProps) {
  const engine = useMemo(() => new TypingEngine(data.text, { allowCorrections: false }), [data.text]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const spans = useRef<HTMLSpanElement[]>([]);
  const [pos, setPos] = useState(0);
  const [started, setStarted] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState<{ code: string; wrong: boolean } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [layoutWarn, setLayoutWarn] = useState(false);
  const [showSpeed, setShowSpeed] = useState(showLiveSpeedDefault);
  const g = data.activity.guidance;
  const assessment = data.mode === 'assessment';
  const [showGuides, setShowGuides] = useState(!assessment && (g === 'full' || g === 'optional'));
  const guidanceEverShown = useRef(showGuides);
  const backspaces = useRef(0);
  const interruptions = useRef<{ type: string; ms: number }[]>([]);
  const awayAt = useRef<number | null>(null);
  const mismatches = useRef(0);
  const finished = useRef(false);
  const timedMs = data.activity.timedSeconds ? data.activity.timedSeconds * 1000 : null;
  const startClock = useRef<number | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const permitted = useMemo(() => new Set([...data.permitted]), [data.permitted]);
  const lines = data.text.length > 400 ? 4 : 3;

  useEffect(() => { if (showGuides) guidanceEverShown.current = true; }, [showGuides]);

  // Build character spans once, then update classes imperatively (fast for long passages)
  const textNodes = useMemo(() => {
    const chars = [...data.text];
    const out: React.ReactNode[] = [];
    let word: React.ReactNode[] = [];
    const flush = (k: string) => { if (word.length) { out.push(<span className="w" key={`w${k}`}>{word}</span>); word = []; } };
    chars.forEach((c, i) => {
      const setRef = (el: HTMLSpanElement | null) => { if (el) spans.current[i] = el; };
      if (c === ' ') { flush(String(i)); out.push(<span key={i} ref={setRef} className="c sp"> </span>); }
      else if (c === '\n') { flush(String(i)); out.push(<span key={i} ref={setRef} className="c nl" aria-hidden="true">↵</span>, <br key={`br${i}`} />); }
      else word.push(<span key={i} ref={setRef} className="c">{c}</span>);
    });
    flush('end');
    return out;
  }, [data.text]);

  const updateSpans = useCallback((from: number, to: number) => {
    for (let i = Math.max(0, from); i <= to && i < spans.current.length; i++) {
      const el = spans.current[i];
      if (!el) continue;
      const typed = engine.state.typed[i];
      const base = el.classList.contains('sp') ? 'c sp' : el.classList.contains('nl') ? 'c nl' : 'c';
      let cls = base;
      if (typed !== undefined) cls += typed === engine.state.reference[i] ? ' ok' : ' bad';
      else if (i === engine.state.position) cls += ' cur';
      el.className = cls;
    }
    const cur = spans.current[Math.min(engine.state.position, spans.current.length - 1)];
    const box = scrollRef.current;
    if (cur && box) {
      const lineH = parseFloat(getComputedStyle(box).lineHeight) || 40;
      const target = Math.max(0, cur.offsetTop - box.offsetTop - lineH * (lines > 3 ? 1 : 0.8));
      if (Math.abs(box.scrollTop - target) > lineH * 0.5) box.scrollTop = target;
    }
  }, [engine, lines]);

  useEffect(() => { updateSpans(0, 0); }, [updateSpans]);

  const finish = useCallback((endedBy: 'complete' | 'timeout') => {
    if (finished.current) return;
    finished.current = true;
    const ks = engine.state.keystrokes;
    const payload = {
      keystrokes: ks.map((k) => ({ i: k.i, a: k.actual, t: Math.round(k.t) })),
      pausedMs: Math.round(engine.state.pausedMs), backspaceAttempts: backspaces.current, interruptions: interruptions.current,
      endedBy, guidanceShown: guidanceEverShown.current,
      clientInfo: { platform: isMac ? 'mac' : 'other', ua: navigator.userAgent.slice(0, 120), layoutWarning: mismatches.current >= 3 },
    };
    const metrics = computeMetrics(ks, engine.length, endedBy === 'timeout' && timedMs ? { fixedDurationMs: timedMs } : {});
    const ev = evaluateAttempt(metrics, timedMs ? { ...data.rule, requireCompletion: false } : data.rule);
    onFinished(payload, { metrics, evaluation: ev, keystrokes: ks });
  }, [engine, onFinished, data.rule, timedMs]);

  const type = useCallback((text: string) => {
    if (finished.current || !text) return;
    const now = performance.now();
    if (!started) { setStarted(true); startClock.current = now; }
    const before = engine.state.position;
    engine.typeText(text, now);
    updateSpans(before, engine.state.position);
    setPos(engine.state.position);
    if (engine.done) finish('complete');
  }, [engine, started, updateSpans, finish]);

  // Native listeners on the hidden textarea
  useEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    let handledByBeforeInput = false;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault(); backspaces.current += 1; engine.attemptCorrection();
        setFlash('Corrections are switched off. Keep going: accuracy comes from steady rhythm.');
        return;
      }
      if (e.key === 'Tab') { e.preventDefault(); return; }
      if (e.key === 'Escape') { e.preventDefault(); ta.blur(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) { if (['v', 'V', 'z', 'Z', 'y', 'Y'].includes(e.key)) e.preventDefault(); return; }
      const printable = e.key.length === 1 || e.key === 'Enter';
      if (e.repeat && printable) { e.preventDefault(); return; } // suppress auto-repeat; deliberate double letters are separate presses
      const expectedForCode = expectedCharForCode(US_QWERTY, e.code, e.shiftKey);
      if (e.key.length === 1 && /[a-zA-Z]/.test(e.key) && expectedForCode && /[a-zA-Z]/.test(expectedForCode) && expectedForCode.toLowerCase() !== e.key.toLowerCase()) {
        mismatches.current += 1;
        if (mismatches.current >= 3) setLayoutWarn(true);
      }
      if (printable) {
        const want = engine.expected;
        const actual = e.key === 'Enter' ? '\n' : e.key;
        setPressed({ code: e.code, wrong: want !== undefined && actual !== want });
        setTimeout(() => setPressed(null), 140);
      }
      if (e.key === 'Enter') { e.preventDefault(); type('\n'); }
    };
    const onBeforeInput = (e: InputEvent) => {
      const t = e.inputType;
      if (t === 'insertText' && e.data) { e.preventDefault(); handledByBeforeInput = true; type(e.data); return; }
      if (t === 'insertLineBreak' || t === 'insertParagraph') { e.preventDefault(); handledByBeforeInput = true; return; } // Enter handled on keydown
      if (t === 'insertCompositionText') return; // let IME compose, take result on compositionend
      if (t.startsWith('insertFrom') || t === 'insertReplacementText') { e.preventDefault(); setFlash('Pasting and autocorrect are disabled in exercises.'); return; }
      if (t.startsWith('delete')) { e.preventDefault(); return; }
    };
    const onInput = () => {
      // Fallback for browsers where beforeinput could not be cancelled
      if (handledByBeforeInput) { handledByBeforeInput = false; ta.value = ''; return; }
      if (ta.value) { const v = ta.value; ta.value = ''; type(v.replace(/\r\n?/g, '\n')); }
    };
    const onCompositionEnd = (e: CompositionEvent) => { ta.value = ''; if (e.data) type(e.data); };
    const block = (e: Event) => { e.preventDefault(); setFlash('Pasting is disabled in exercises.'); };
    ta.addEventListener('keydown', onKeyDown);
    ta.addEventListener('beforeinput', onBeforeInput as any);
    ta.addEventListener('input', onInput);
    ta.addEventListener('compositionend', onCompositionEnd);
    ta.addEventListener('paste', block);
    ta.addEventListener('drop', block);
    return () => {
      ta.removeEventListener('keydown', onKeyDown);
      ta.removeEventListener('beforeinput', onBeforeInput as any);
      ta.removeEventListener('input', onInput);
      ta.removeEventListener('compositionend', onCompositionEnd);
      ta.removeEventListener('paste', block);
      ta.removeEventListener('drop', block);
    };
  }, [engine, type]);

  // Focus / visibility: drills pause (time excluded, recorded); assessments keep timing and record interruptions.
  useEffect(() => {
    const away = (type: string) => {
      if (finished.current) return;
      if (assessment) { if (startClock.current != null && awayAt.current == null) awayAt.current = performance.now(); }
      else engine.pause(performance.now());
      void type;
    };
    const back = (type: string) => {
      if (assessment && awayAt.current != null) { interruptions.current.push({ type, ms: Math.round(performance.now() - awayAt.current) }); awayAt.current = null; }
      if (!assessment) engine.resume(performance.now());
    };
    const vis = () => (document.hidden ? away('hidden') : back('hidden'));
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [engine, assessment]);

  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 2600); return () => clearTimeout(t); }, [flash]);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 500); return () => clearInterval(t); }, []);

  // Timed tests end at the declared duration
  useEffect(() => {
    if (!timedMs || !started) return;
    const t = setInterval(() => {
      if (startClock.current != null && performance.now() - startClock.current >= timedMs) { clearInterval(t); finish('timeout'); }
    }, 200);
    return () => clearInterval(t);
  }, [timedMs, started, finish]);

  const now = performance.now();
  const typedCount = engine.state.keystrokes.length;
  const elapsed = engine.elapsed(now);
  const wpm = elapsed > 1500 ? typedCount / 5 / (elapsed / 60000) : null;
  const acc = typedCount ? (engine.correctCount / typedCount) * 100 : null;
  const limit = data.rule.maxErrors == null ? null : effectiveErrorLimit(data.rule, engine.length);
  const remaining = timedMs && startClock.current != null ? Math.max(0, timedMs - (now - startClock.current)) : timedMs;
  const nextChar = engine.expected ?? null;
  void tick; void pos;

  const toggleFocusMode = async () => {
    const el = document.documentElement as any;
    try {
      if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch { /* not supported (e.g. iPad Safari): focus mode still hides extra chrome */ }
    setFocusMode((f) => !f);
    setTimeout(() => ref.current?.focus(), 50);
  };

  const canToggleGuides = !assessment && g !== 'hidden' && g !== 'full';
  return (
    <div className={`practice ${focusMode ? 'focus-mode' : ''}`}>
      <TopBar data={data} preview={preview} onExit={() => onExit(started)} right={
        <div className="row" style={{ gap: 6 }}>
          {timedMs != null && <span className={`timer ${remaining! < 30000 ? 'low' : ''}`} role="timer" aria-label="Time remaining">{fmtClock(remaining!)}</span>}
          {canToggleGuides && <button className="btn sm ghost" onClick={() => { setShowGuides((s) => !s); ref.current?.focus(); }} aria-pressed={showGuides}><Icon name={showGuides ? 'eye-off' : 'eye'} size={16} />{showGuides ? 'Hide guides' : 'Show guides'}</button>}
          {!assessment && <button className="btn sm ghost hide-in-focus" onClick={() => { setShowSpeed((s) => !s); ref.current?.focus(); }} aria-pressed={showSpeed}>{showSpeed ? 'Hide speed' : 'Show speed'}</button>}
          {!assessment && <button className="btn sm ghost" onClick={onRestart} title="Restart this attempt (your history is kept)"><Icon name="refresh" size={16} />Restart</button>}
          <button className="btn ghost icon-btn" onClick={toggleFocusMode} aria-label="Focus mode" title="Focus mode"><Icon name="expand" /></button>
        </div>
      } />
      <div className="practice-body">
        <div className="live-stats" aria-live="off">
          {showSpeed && !assessment && <span>Speed <b>{wpm == null ? '—' : fmt0(wpm)}</b> WPM</span>}
          {!assessment && <span>Accuracy <b>{acc == null ? '—' : `${fmt0(Math.floor(acc))}%`}</b></span>}
          {!assessment && <span>Errors <b>{engine.errors}</b>{limit != null && <> / {limit} allowed</>}</span>}
          {assessment && <span>Characters typed <b>{typedCount}</b></span>}
          <Bar value={(engine.state.position / engine.length) * 100} label="Progress through the text" />
          <span className="subtle">{engine.state.position}/{engine.length}</span>
        </div>

        <div className="text-panel" onMouseDown={(e) => { e.preventDefault(); ref.current?.focus(); }}>
          {flash && <div className="hint-flash" role="status">{flash}</div>}
          <div ref={scrollRef} className="text-scroll" style={{ ['--lines' as any]: lines }} aria-hidden="true">{textNodes}</div>
          <p className="sr-only" aria-live="polite">{!started ? `Exercise text: ${data.text}` : ''}</p>
          <textarea ref={ref} className="hidden-input" aria-label="Typing input. Type the text shown." autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            data-gramm="false" data-enable-grammarly="false" inputMode="text" rows={1}
            onFocus={() => { setFocused(true); if (!assessment) engine.resume(performance.now()); if (assessment && awayAt.current != null) { interruptions.current.push({ type: 'blur', ms: Math.round(performance.now() - awayAt.current) }); awayAt.current = null; } }}
            onBlur={() => { setFocused(false); if (finished.current) return; if (!assessment) engine.pause(performance.now()); else if (startClock.current != null) awayAt.current = performance.now(); }} />
          {(!focused || submitting) && (
            <div className="overlay">
              {submitting ? <div className="row"><div className="spinner" /><b>Saving your result…</b></div> : (
                <div className="stack" style={{ alignItems: 'center' }}>
                  <b style={{ fontSize: '1.1rem' }}>{started ? (assessment ? 'Return to the assessment' : 'Paused') : 'Click here, then start typing'}</b>
                  <span className="muted" style={{ maxWidth: 520 }}>
                    {started ? (assessment ? 'The timer keeps running. Interruptions longer than 15 seconds in total make the assessment invalid.' : 'Paused time is not counted. Click the text to continue.')
                      : 'Place your fingers on the home row (feel the bumps on F and J). Timing starts with your first key.'}
                  </span>
                  <button className="btn primary" onClick={() => ref.current?.focus()}>{started ? 'Continue' : 'Ready'}</button>
                </div>
              )}
            </div>
          )}
        </div>

        {layoutWarn && (
          <div className="notice warn" role="alert" style={{ width: '100%' }}>
            <Icon name="alert" />
            <div className="grow">The letters you type don't match a US English keyboard. Please switch your keyboard layout to <b>US English (QWERTY)</b>. <Link to="/ready">How to check</Link></div>
          </div>
        )}

        {showGuides && (
          <div className="guides">
            <div className="finger-hint" aria-live="off">{nextChar != null ? <><b>Next:</b> {fingerHint(nextChar)}</> : ' '}</div>
            <Keyboard nextChar={nextChar} pressed={pressed} introduced={permitted.size ? permitted : null} />
            <Hands nextChar={nextChar} />
          </div>
        )}
        {!showGuides && !assessment && <p className="subtle">Guides are hidden: keep your eyes on the text and trust your fingers.</p>}
      </div>
      <div className="reminder-bar" aria-label="Reminders">
        <span><Icon name="posture" size={16} />Sit up straight</span>
        <span><Icon name="eye" size={16} />Eyes on screen</span>
        <span><Icon name="hand" size={16} />Correct fingers</span>
        <span><Icon name="quiet" size={16} />Quiet and focused</span>
      </div>
    </div>
  );
}

const fmtClock = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function ResultView({ data, result, tip, preview, onRetry, onNext, onBack }: { data: StartData; result: any; tip: string; preview: boolean; onRetry: () => void; onNext: (id: string) => void; onBack: () => void }) {
  const a = result.attempt ?? (() => {
    const m = result.metrics, ev = result.evaluation;
    return { status: 'completed', mode: data.mode, passed: data.mode === 'assessment' ? null : ev.passed, explanation: ev.explanation, assessedChars: m.assessedChars, correctChars: m.correctChars, errors: m.errors, accuracy: m.accuracy, grossWpm: m.grossWpm, netWpm: m.netWpm, elapsedMs: m.elapsedMs, coverage: m.coverage, errorLimit: ev.errorLimit, referenceText: data.text };
  })();
  const ks: { i: number; a: string; c: boolean }[] = result.keystrokes?.map((k: any) => ('c' in k ? k : { i: k.i, a: k.actual, c: k.correct })) ?? [];
  const errorsByChar = new Map<string, number>();
  if (!result.weakKeys) for (const k of result.keystrokes ?? []) if (!k.correct) errorsByChar.set(k.expected, (errorsByChar.get(k.expected) ?? 0) + 1);
  const weak = result.weakKeys ?? [...errorsByChar.entries()].map(([char, errors]) => ({ char, label: describeChar(char), errors }));
  const passed = a.passed === true;
  const isAssessment = a.mode === 'assessment';
  const prev = result.previous;
  const ref = [...(a.referenceText ?? data.text)];
  const delta = (x: number | null | undefined, y: number | null | undefined) => (x == null || y == null ? null : x - y);
  const dW = delta(a.grossWpm, prev?.gross_wpm), dA = delta(a.accuracy, prev?.accuracy);
  const counted = a.status === 'completed';

  return (
    <div className="stack lg" style={{ width: '100%' }}>
      {result.offline && <div className="notice warn"><Icon name="alert" /><div>{result.message} This result is saved on this device and will be sent automatically.</div></div>}
      <div className="card pad-lg">
        <div className="result-head">
          <div className={`result-icon ${passed ? 'ok' : 'err'}`}><Icon name={passed ? 'check' : 'target'} size={30} stroke={2.4} /></div>
          <div className="grow">
            <h1 style={{ fontSize: '1.5rem' }}>{!counted ? 'Not counted' : isAssessment ? (passed ? 'Assessment passed' : 'Assessment complete: benchmark not yet met') : passed ? 'Successful attempt' : 'Targets not met this time'}</h1>
            <p className="muted">{(a.explanation ?? []).join(' ')}</p>
          </div>
          {result.progress && !isAssessment && (
            <div className="stack" style={{ alignItems: 'flex-end', gap: 6 }}>
              <Dots n={result.progress.successes} of={result.progress.required} />
              <span className="subtle" style={{ maxWidth: 260, textAlign: 'right' }}>{result.progress.completed
                ? (passed ? 'Activity mastered' : 'Already mastered earlier (3 successes). This practice attempt does not change that.')
                : `${result.progress.remaining} more successful attempt${result.progress.remaining === 1 ? '' : 's'} needed before the next activity opens`}</span>
            </div>
          )}
        </div>
        <div className="divider" />
        <div className="grid g4">
          <div className="stat"><span className="label">Speed (gross)</span><span className="value">{fmt1(a.grossWpm)}<small>WPM</small></span>{dW != null && <span className={`hint delta ${dW >= 0 ? 'up' : 'down'}`}>{dW >= 0 ? '▲' : '▼'} {fmt1(Math.abs(dW))} vs last time</span>}</div>
          <div className="stat"><span className="label">Accuracy</span><span className="value">{fmt1(a.accuracy)}<small>%</small></span>{dA != null && <span className={`hint delta ${dA >= 0 ? 'up' : 'down'}`}>{dA >= 0 ? '▲' : '▼'} {fmt1(Math.abs(dA))} vs last time</span>}</div>
          <div className="stat"><span className="label">Errors</span><span className="value">{a.errors ?? '—'}{a.errorLimit != null && !isAssessment && <small>/ {a.errorLimit} allowed</small>}</span><span className="hint">{a.correctChars} correct · {(a.assessedChars ?? 0) - (a.correctChars ?? 0)} incorrect</span></div>
          <div className="stat"><span className="label">Time</span><span className="value" style={{ fontSize: '1.3rem' }}>{fmtDuration(a.elapsedMs)}</span><span className="hint">Correct-character speed {fmt1(a.netWpm)} WPM</span></div>
        </div>
        {isAssessment && <p className="subtle" style={{ marginTop: 10 }}>Characters attempted: {a.assessedChars} ({fmt0((a.coverage ?? 0) * 100)}% of the passage). Untyped text is not counted as errors.</p>}
        {!isAssessment && data.rule && <p className="subtle" style={{ marginTop: 10 }}>Targets: {data.rule.minAccuracy}%+ accuracy, {data.rule.minWpm}+ WPM{data.rule.maxErrors != null ? `, at most ${a.errorLimit} errors` : ''}, no corrections.</p>}
      </div>

      <div className="grid g2">
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Keys to watch</h3>
          {weak.length ? <div className="row wrap">{weak.map((w: any) => <span key={w.char} className="badge warn"><span className="keycap sm">{w.label}</span>{w.errors} error{w.errors === 1 ? '' : 's'}</span>)}</div>
            : <p className="muted">No errors this time. Excellent control.</p>}
          <div className="divider" />
          <div className="row" style={{ alignItems: 'flex-start' }}><Icon name="bulb" /><p className="muted">{tip}</p></div>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>What you typed</h3>
          <div className="review-text" aria-label="Review of typed text">
            {ref.map((c, i) => {
              const k = ks[i];
              const show = c === '\n' ? '↵\n' : c;
              if (!k) return <span key={i} className="untyped">{show}</span>;
              return <span key={i} className={k.c ? 'ok' : 'bad'} title={k.c ? undefined : `Expected ${describeChar(c)}, typed ${describeChar(k.a)}`}>{c === ' ' && !k.c ? '·' : show}</span>;
            })}
          </div>
        </div>
      </div>

      <div className="row wrap">
        {!isAssessment && <button className="btn primary lg" onClick={onRetry} autoFocus><Icon name="refresh" />Try again</button>}
        {result.next && <button className="btn accent lg" onClick={() => onNext(result.next.id)}>Next: {result.next.title}<Icon name="arrow-right" /></button>}
        <button className="btn lg" onClick={onBack}>Back to lessons</button>
        {preview && <span className="subtle">Preview mode: nothing was saved.</span>}
      </div>
    </div>
  );
}
export { charInfo };
