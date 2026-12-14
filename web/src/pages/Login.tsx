import { useEffect, useState } from 'react';
import { get, post, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Icon, Logo } from '../components/Icon';

export default function Login() {
  const { refresh } = useAuth();
  const [opts, setOpts] = useState<{ local: boolean; entra: boolean; demoFresh?: boolean; demoAccounts?: { email: string; note: string }[] } | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(new URLSearchParams(location.search).get('signin') === 'not-provisioned' ? 'Your Microsoft account is not set up in this app yet. Please ask your teacher or IT administrator.' : null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get('/api/auth/options').then(setOpts).catch(() => setOpts({ local: true, entra: false })); }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await post('/api/auth/login', { email, password }); await refresh(); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Sign-in failed.'); }
    setBusy(false);
  };
  return (
    <div className="login-wrap">
      <section className="login-art">
        <div className="row"><Logo size={40} /><b style={{ fontSize: '1.3rem' }}>HomeRow</b></div>
        <div className="stack lg">
          <h1>Correct technique today. Effortless typing tomorrow.</h1>
          <p style={{ opacity: .9, maxWidth: '42ch' }}>Build accurate, automatic touch typing one key at a time, so your mind stays free for thinking, writing and exams.</p>
          <div className="row wrap" style={{ gap: 8 }} aria-hidden="true">
            {['F', 'J'].map((k) => <span key={k} className="keycap" style={{ background: 'rgba(255,255,255,.15)', color: '#fff', borderColor: 'rgba(255,255,255,.35)', minWidth: 48, height: 48, fontSize: '1.2rem' }}>{k}</span>)}
            <span style={{ opacity: .8, alignSelf: 'center' }}>Find the bumps. Start at home.</span>
          </div>
        </div>
        <span style={{ opacity: .7, fontSize: '.85rem' }}>Works in any modern browser with a physical keyboard.</span>
      </section>
      <section className="login-form">
        <form onSubmit={submit} className="stack lg" aria-labelledby="signin-title">
          <div>
            <h2 id="signin-title" style={{ fontSize: '1.6rem' }}>Sign in</h2>
            <p className="muted">Use your school account.</p>
          </div>
          {error && <div className="notice err" role="alert"><Icon name="alert" />{error}</div>}
          {opts?.entra && <a className="btn primary lg" href="/api/auth/entra/start"><Icon name="users" />Sign in with Microsoft</a>}
          {opts?.local && <>
            {opts.entra && <div className="row"><div className="divider grow" /><span className="subtle">or</span><div className="divider grow" /></div>}
            <label className="field">Email<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label className="field">Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <button className={`btn ${opts.entra ? '' : 'primary'} lg`} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </>}
          {!!opts?.demoAccounts?.length && (
            <div className="card flat" style={{ padding: 14 }}>
              {opts.demoFresh && (
                <>
                  <button type="button" className="btn primary" style={{ width: '100%', marginBottom: 6 }} disabled={busy}
                    onClick={async () => { setBusy(true); setError(null); try { await post('/api/auth/demo-fresh', {}); await refresh(); } catch (err) { setError(err instanceof ApiError ? err.message : 'Could not start.'); } setBusy(false); }}>
                    Start as a brand-new student
                  </button>
                  <p className="subtle" style={{ marginBottom: 12 }}>Creates a new student with no history every time, starting at Lesson 1.</p>
                </>
              )}
              <b style={{ fontSize: '.9rem' }}>Trial demo accounts</b>
              <p className="subtle">Password for all: <span className="mono">practice123</span>. Click one to fill it in.</p>
              <div className="stack" style={{ gap: 6, marginTop: 8 }}>
                {opts.demoAccounts.map((a) => (
                  <button type="button" key={a.email} className="btn ghost sm" style={{ justifyContent: 'flex-start', whiteSpace: 'normal', textAlign: 'left' }}
                    onClick={() => { setEmail(a.email); setPassword('practice123'); }}>
                    <span><span className="mono" style={{ fontSize: '.82rem' }}>{a.email}</span><br /><span className="subtle">{a.note}</span></span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <a href="/privacy" className="subtle">Privacy notice</a>
        </form>
      </section>
    </div>
  );
}
