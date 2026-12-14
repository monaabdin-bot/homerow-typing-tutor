import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { get, post, setCsrf, flushOutbox } from './api';

export interface Me {
  user: { id: string; name: string; email: string; role: 'student' | 'teacher' | 'admin'; grade: number | null; isDemo: boolean; preferences: Record<string, any> };
  school: { name: string; timezone: string; settings: Record<string, any>; is_demo: boolean };
}
interface Ctx { me: Me | null; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void>; }
const AuthCtx = createContext<Ctx>({ me: null, loading: true, refresh: async () => {}, logout: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const r = await get<Me & { csrf: string }>('/api/me');
      setCsrf(r.csrf);
      setMe(r);
      applyPrefs(r.user.preferences);
      flushOutbox().catch(() => {});
    } catch { setMe(null); }
    setLoading(false);
  }, []);
  const logout = useCallback(async () => { await post('/api/auth/logout').catch(() => {}); setMe(null); setCsrf(''); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { const on = () => flushOutbox().catch(() => {}); window.addEventListener('online', on); return () => window.removeEventListener('online', on); }, []);
  return <AuthCtx.Provider value={{ me, loading, refresh, logout }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

export function applyPrefs(p: Record<string, any> = {}) {
  const local = (() => { try { return JSON.parse(localStorage.getItem('hr_prefs') || '{}'); } catch { return {}; } })();
  const prefs = { ...local, ...p };
  const theme = prefs.theme === 'dark' || (prefs.theme !== 'light' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.textsize = prefs.textSize ?? 'normal';
  document.documentElement.dataset.motion = prefs.reducedMotion ? 'reduced' : 'auto';
}
