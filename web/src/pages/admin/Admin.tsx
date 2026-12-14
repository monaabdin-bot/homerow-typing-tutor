import { useEffect, useState } from 'react';
import { get, post, patch, put, fmtDate, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLoad, Loading, ErrorBox, Tabs, Modal } from '../../components/ui';
import { Icon } from '../../components/Icon';

export default function Admin() {
  const [tab, setTab] = useState<'users' | 'classes' | 'settings' | 'audit'>('users');
  return (
    <div className="stack lg">
      <div><h1>Administration</h1><p className="muted">Accounts, classes, school settings, data retention and the audit log.</p></div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'users', label: 'Users' }, { id: 'classes', label: 'Classes' }, { id: 'settings', label: 'Settings and data' }, { id: 'audit', label: 'Audit log' }]} />
      {tab === 'users' && <Users />}
      {tab === 'classes' && <Classes />}
      {tab === 'settings' && <Settings />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

function Users() {
  const { me } = useAuth();
  const { data, error, loading, reload } = useLoad(() => get('/api/admin/users'));
  const { data: classes } = useLoad(() => get('/api/admin/classes'));
  const { data: opts } = useLoad(() => get('/api/auth/options'));
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [f, setF] = useState<any>({ email: '', displayName: '', role: 'student', grade: 7, password: '', classId: '' });
  const [csv, setCsv] = useState('');
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const rows = data.filter((u: any) => `${u.display_name} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  const add = async () => {
    setErr(null);
    try { await post('/api/admin/users', { ...f, grade: f.role === 'student' ? Number(f.grade) : null, password: f.password || undefined, classId: f.classId || undefined }); setAdding(false); reload(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  };
  return (
    <div className="stack">
      <div className="row between wrap">
        <input type="search" placeholder="Search users" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        <div className="row"><button className="btn" onClick={() => setImporting(true)}>Import CSV</button><button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" />Add user</button></div>
      </div>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Grade</th><th>Classes</th><th>Sign-in</th><th>Last sign-in</th><th></th></tr></thead>
        <tbody>{rows.map((u: any) => (
          <tr key={u.id} style={{ opacity: u.active ? 1 : .55 }}>
            <td><b>{u.display_name}</b></td><td className="subtle">{u.email}</td>
            <td><select value={u.role} disabled={u.id === me!.user.id} onChange={async (e) => { await patch(`/api/admin/users/${u.id}`, { role: e.target.value }); reload(); }} aria-label="Role"><option value="student">Student</option><option value="teacher">Teacher</option><option value="admin">Admin</option></select></td>
            <td>{u.grade ?? '—'}</td><td className="subtle">{u.classes || u.teaches || '—'}</td>
            <td>{u.entra_linked ? <span className="badge brand">Microsoft</span> : u.has_password ? <span className="badge">Password</span> : <span className="badge">Microsoft (not yet linked)</span>}</td>
            <td className="subtle">{fmtDate(u.last_login_at, me!.school.timezone)}</td>
            <td className="row" style={{ gap: 4 }}>
              {u.id !== me!.user.id && <button className="btn sm ghost" onClick={async () => { await patch(`/api/admin/users/${u.id}`, { active: !u.active }); reload(); }}>{u.active ? 'Deactivate' : 'Reactivate'}</button>}
              <a className="btn sm ghost" href={`/api/admin/users/${u.id}/export`} target="_blank" rel="noreferrer">Export</a>
            </td>
          </tr>
        ))}</tbody>
      </table></div>
      {adding && (
        <Modal title="Add user" onClose={() => setAdding(false)}>
          <div className="stack">
            <div className="grid g2">
              <label className="field">Full name<input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></label>
              <label className="field">School email<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
              <label className="field">Role<select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="student">Student</option><option value="teacher">Teacher</option><option value="admin">Administrator</option></select></label>
              {f.role === 'student' && <label className="field">Grade<input type="number" min={1} max={12} value={f.grade} onChange={(e) => setF({ ...f, grade: e.target.value })} /></label>}
              <label className="field">Class<select value={f.classId} onChange={(e) => setF({ ...f, classId: e.target.value })}><option value="">None</option>{(classes ?? []).filter((c: any) => !c.archived).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              {opts?.local && <label className="field">Password (optional, local sign-in)<input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></label>}
            </div>
            <p className="subtle">With Microsoft sign-in, leave the password empty: the account links automatically on first sign-in with the same school email.</p>
            {err && <div className="notice err">{err}</div>}
            <button className="btn primary" onClick={add} disabled={!f.email || !f.displayName}>Create</button>
          </div>
        </Modal>
      )}
      {importing && (
        <Modal title="Import users from CSV" onClose={() => { setImporting(false); setRes(null); }}>
          <p className="muted">One user per line: <code>email,display name,role,grade,class name</code>. A header row is optional. Existing emails are updated, not duplicated.</p>
          <textarea rows={8} className="mono" style={{ width: '100%', marginTop: 10 }} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="email,display name,role,grade,class name" />
          <button className="btn primary" style={{ marginTop: 10 }} onClick={async () => { setRes(await post('/api/admin/users/import', { csv })); reload(); }}>Import</button>
          {res && <div className="stack" style={{ marginTop: 10 }}>{res.results.filter((r: any) => r.status !== 'ok').map((r: any) => <div key={r.line} className="notice warn">Line {r.line}: {r.message}</div>)}<span className="subtle">{res.results.filter((r: any) => r.status === 'ok').length} rows imported.</span></div>}
        </Modal>
      )}
    </div>
  );
}

function Classes() {
  const { data, error, loading, reload } = useLoad(() => get('/api/admin/classes'));
  const { data: users } = useLoad(() => get('/api/admin/users'));
  const [f, setF] = useState({ name: '', grade: 7, academicYear: '2026-2027' });
  const [manage, setManage] = useState<any>(null);
  const [picked, setPicked] = useState<string[]>([]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="stack lg">
      <div className="card row wrap" style={{ alignItems: 'flex-end' }}>
        <label className="field">Class name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="7A" /></label>
        <label className="field">Grade<input type="number" min={1} max={12} value={f.grade} onChange={(e) => setF({ ...f, grade: Number(e.target.value) })} /></label>
        <label className="field">Academic year<input value={f.academicYear} onChange={(e) => setF({ ...f, academicYear: e.target.value })} /></label>
        <button className="btn primary" disabled={!f.name} onClick={async () => { await post('/api/admin/classes', f); setF({ ...f, name: '' }); reload(); }}>Create class</button>
      </div>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Class</th><th>Grade</th><th>Year</th><th className="num">Students</th><th>Teachers</th><th></th></tr></thead>
        <tbody>{data.map((c: any) => (
          <tr key={c.id} style={{ opacity: c.archived ? .5 : 1 }}><td><b>{c.name}</b></td><td>{c.grade}</td><td>{c.academic_year}</td><td className="num">{c.students}</td><td>{(c.teachers ?? []).map((t: any) => t.name).join(', ') || '—'}</td>
            <td className="row" style={{ gap: 4 }}><button className="btn sm" onClick={() => { setManage(c); setPicked([]); }}>Members</button><button className="btn sm ghost" onClick={async () => { await patch(`/api/admin/classes/${c.id}`, { archived: !c.archived }); reload(); }}>{c.archived ? 'Restore' : 'Archive'}</button></td></tr>
        ))}</tbody>
      </table></div>
      {manage && (
        <Modal wide title={`Members of ${manage.name}`} onClose={() => setManage(null)}>
          <p className="muted">Tick users, then add or remove them. Students are enrolled; teachers are assigned to teach the class.</p>
          <div className="stack" style={{ maxHeight: 360, overflow: 'auto', margin: '12px 0', gap: 6 }}>
            {(users ?? []).filter((u: any) => u.active && u.role !== 'admin').map((u: any) => (
              <label key={u.id} className="check"><input type="checkbox" checked={picked.includes(u.id)} onChange={() => setPicked(picked.includes(u.id) ? picked.filter((x) => x !== u.id) : [...picked, u.id])} />{u.display_name} <span className="subtle">({u.role}{u.classes ? ` · ${u.classes}` : ''}{u.teaches ? ` · teaches ${u.teaches}` : ''})</span></label>
            ))}
          </div>
          <div className="row"><button className="btn primary" disabled={!picked.length} onClick={async () => { await post(`/api/admin/classes/${manage.id}/members`, { userIds: picked }); setManage(null); reload(); }}>Add to class</button>
            <button className="btn danger" disabled={!picked.length} onClick={async () => { await post(`/api/admin/classes/${manage.id}/members`, { userIds: picked, remove: true }); setManage(null); reload(); }}>Remove from class</button></div>
        </Modal>
      )}
    </div>
  );
}

function Settings() {
  const { data, error, loading, reload } = useLoad(() => get('/api/admin/settings'));
  const [f, setF] = useState<any>(null);
  const [ret, setRet] = useState<any>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (data) setF({ name: data.name, timezone: data.timezone, ...data.settings }); }, [data]);
  if (loading || !f) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <div className="card stack">
        <h3>School settings</h3>
        <label className="field">School name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="field">App name<input value={f.appName ?? 'HomeRow'} onChange={(e) => setF({ ...f, appName: e.target.value })} /></label>
        <label className="field">Time zone (IANA)<input value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={f.showLiveSpeed !== false} onChange={(e) => setF({ ...f, showLiveSpeed: e.target.checked })} />Show live speed during practice by default</label>
        <label className="field">Keep student records for (months)<input type="number" min={1} max={120} value={f.retentionMonths ?? 24} onChange={(e) => setF({ ...f, retentionMonths: Number(e.target.value) })} /></label>
        <button className="btn primary" onClick={async () => { await put('/api/admin/settings', { name: f.name, timezone: f.timezone, settings: { appName: f.appName, showLiveSpeed: f.showLiveSpeed !== false, retentionMonths: f.retentionMonths } }); setSaved(true); reload(); }}>Save settings</button>
        {saved && <span className="subtle">Saved.</span>}
      </div>
      <div className="card stack">
        <h3>Data retention</h3>
        <p className="muted">Removes attempts (including keystroke details) and original responses older than the retention period. Preview first.</p>
        <div className="row"><button className="btn" onClick={async () => setRet(await post('/api/admin/retention', { apply: false }))}>Preview</button>
          {ret && !ret.applied && (ret.attempts > 0 || ret.responses > 0) && <button className="btn danger" onClick={async () => { if (confirm(`Permanently delete ${ret.attempts} attempts and ${ret.responses} responses? This cannot be undone.`)) setRet(await post('/api/admin/retention', { apply: true })); }}>Delete old records</button>}</div>
        {ret && <p className="subtle">{ret.applied ? 'Deleted' : 'Would delete'} {ret.attempts} attempts and {ret.responses} responses older than {ret.months} months.</p>}
        <div className="divider" />
        <p className="subtle">Backups are handled by the database host (see docs/DEPLOYMENT.md). Confirm legal and school requirements before production use.</p>
      </div>
    </div>
  );
}

function Audit() {
  const { me } = useAuth();
  const { data, error, loading } = useLoad(() => get('/api/admin/audit'));
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="table-wrap"><table className="table">
      <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
      <tbody>{data.map((a: any) => <tr key={a.id}><td className="subtle">{fmtDate(a.at, me!.school.timezone)}</td><td>{a.actor_name ?? '—'}</td><td><span className="badge">{a.action}</span></td><td className="subtle">{a.target_type} {a.target_id?.slice(0, 8)}</td><td className="subtle mono" style={{ fontSize: '.78rem', maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{JSON.stringify(a.details)}</td></tr>)}</tbody>
    </table></div>
  );
}
