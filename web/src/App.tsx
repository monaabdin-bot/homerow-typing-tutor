import { lazy, Suspense, useState, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, NavLink, Link } from 'react-router-dom';
import { AuthProvider, useAuth, applyPrefs } from './lib/auth';
import { put } from './lib/api';
import { Icon, Logo } from './components/Icon';
import { Loading } from './components/ui';
import Login from './pages/Login';
import { ErrorBoundary } from './components/ErrorBoundary';

const Dashboard = lazy(() => import('./pages/student/Dashboard'));
const Learn = lazy(() => import('./pages/student/Learn'));
const Practice = lazy(() => import('./pages/student/Practice'));
const Mastery = lazy(() => import('./pages/student/Mastery'));
const Report = lazy(() => import('./pages/student/Report'));
const History = lazy(() => import('./pages/student/History'));
const Writing = lazy(() => import('./pages/student/Writing'));
const Ready = lazy(() => import('./pages/student/Ready'));
const TeacherHome = lazy(() => import('./pages/teacher/TeacherHome'));
const StudentDetail = lazy(() => import('./pages/teacher/StudentDetail'));
const Assignments = lazy(() => import('./pages/teacher/Assignments'));
const Curriculum = lazy(() => import('./pages/teacher/Curriculum'));
const Admin = lazy(() => import('./pages/admin/Admin'));
const Privacy = lazy(() => import('./pages/Privacy'));

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ErrorBoundary>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/practice/:activityId" element={<Protected><Practice /></Protected>} />
            <Route path="/write/:activityId" element={<Protected role="student"><Writing /></Protected>} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="*" element={<Protected><Shell /></Protected>} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </AuthProvider>
  );
}

function Protected({ children, role }: { children: ReactNode; role?: string }) {
  const { me, loading } = useAuth();
  if (loading) return <Loading />;
  if (!me) return <Login />;
  if (role && me.user.role !== role) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Shell() {
  const { me, logout } = useAuth();
  const [menu, setMenu] = useState(false);
  const role = me!.user.role;
  const appName = me!.school.settings?.appName || 'HomeRow';
  const setPref = async (p: Record<string, unknown>) => {
    const local = { ...(JSON.parse(localStorage.getItem('hr_prefs') || '{}')), ...p };
    localStorage.setItem('hr_prefs', JSON.stringify(local));
    applyPrefs(local);
    put('/api/me/preferences', p).catch(() => {});
  };
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark');
  return (
    <div className="shell">
      {(me!.user.isDemo || me!.school.is_demo) && <div className="demo-ribbon">Demo account: sample data for testing only</div>}
      <header className="topbar">
        <Link to="/" className="brand" aria-label={`${appName} home`}><Logo size={30} /><span>{appName}<br /><small>{me!.school.name}</small></span></Link>
        <nav className="nav grow" aria-label="Main">
          {role === 'student' && <>
            <NavLink to="/home">Home</NavLink>
            <NavLink to="/learn">Lessons</NavLink>
            <NavLink to="/progress">My Progress</NavLink>
            <NavLink to="/mastery">My Keyboard</NavLink>
            <NavLink to="/report">My Report</NavLink>
            <NavLink to="/history">History</NavLink>
          </>}
          {role !== 'student' && <>
            <NavLink to="/" end>Classes</NavLink>
            <NavLink to="/assignments">Assignments</NavLink>
            <NavLink to="/curriculum">Curriculum</NavLink>
            {role === 'admin' && <NavLink to="/admin">Administration</NavLink>}
          </>}
        </nav>
        <button className="btn ghost icon-btn" onClick={() => { setPref({ theme: dark ? 'light' : 'dark' }); setDark(!dark); }} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title="Light / dark"><Icon name={dark ? 'sun' : 'moon'} /></button>
        <div style={{ position: 'relative' }}>
          <button className="btn ghost" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu"><Icon name="users" size={18} />{me!.user.name.split(' ')[0]}</button>
          {menu && (
            <div className="card" role="menu" style={{ position: 'absolute', right: 0, top: 46, width: 260, padding: 10, zIndex: 30 }} onMouseLeave={() => setMenu(false)}>
              <div className="subtle" style={{ padding: '4px 8px' }}>{me!.user.email}</div>
              <div className="divider" style={{ margin: '8px 0' }} />
              <div style={{ padding: '4px 8px' }} className="stack">
                <span className="subtle">Text size</span>
                <div className="seg">{(['normal', 'large', 'xlarge'] as const).map((s) => <button key={s} aria-pressed={document.documentElement.dataset.textsize === s} onClick={() => setPref({ textSize: s })}>{s === 'normal' ? 'A' : s === 'large' ? 'A+' : 'A++'}</button>)}</div>
                <label className="check"><input type="checkbox" defaultChecked={document.documentElement.dataset.motion === 'reduced'} onChange={(e) => setPref({ reducedMotion: e.target.checked })} />Reduce motion</label>
              </div>
              <div className="divider" style={{ margin: '8px 0' }} />
              {role === 'student' && <Link className="btn ghost" style={{ width: '100%', justifyContent: 'flex-start' }} to="/ready" onClick={() => setMenu(false)}><Icon name="keyboard" size={18} />Keyboard check</Link>}
              <Link className="btn ghost" style={{ width: '100%', justifyContent: 'flex-start' }} to="/privacy" onClick={() => setMenu(false)}><Icon name="info" size={18} />Privacy</Link>
              <button className="btn ghost" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => logout()}><Icon name="logout" size={18} />Sign out</button>
            </div>
          )}
        </div>
      </header>
      <main className="main" id="main">
        <ErrorBoundary>
        <Suspense fallback={<Loading />}>
          <Routes>
            {role === 'student' ? <>
              <Route path="/" element={<Navigate to="/home" replace />} />
              <Route path="/home" element={<Dashboard view="home" />} />
              <Route path="/progress" element={<Dashboard view="progress" />} />
              <Route path="/learn" element={<Learn />} />
              <Route path="/mastery" element={<Mastery />} />
              <Route path="/report" element={<Report />} />
              <Route path="/history" element={<History />} />
              <Route path="/ready" element={<Ready />} />
            </> : <>
              <Route path="/" element={<TeacherHome />} />
              <Route path="/students/:id" element={<StudentDetail />} />
              <Route path="/assignments" element={<Assignments />} />
              <Route path="/curriculum" element={<Curriculum />} />
              {role === 'admin' && <Route path="/admin" element={<Admin />} />}
            </>}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  );
}
