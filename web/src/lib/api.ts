/** API client: session cookie + CSRF header; JSON errors become ApiError. */
let csrf = '';
export const setCsrf = (t: string) => { csrf = t; };

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) { super(message); }
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method, credentials: 'same-origin',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(csrf ? { 'x-csrf-token': csrf } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'You appear to be offline. Your work is kept on this device and will be sent when the connection returns.');
  }
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || `Request failed (${res.status})`, data?.details);
  return data as T;
}
export const get = <T = any>(url: string) => api<T>('GET', url);
export const post = <T = any>(url: string, body: unknown = {}) => api<T>('POST', url, body);
export const put = <T = any>(url: string, body: unknown = {}) => api<T>('PUT', url, body);
export const patch = <T = any>(url: string, body: unknown = {}) => api<T>('PATCH', url, body);
export const del = <T = any>(url: string) => api<T>('DELETE', url);

/**
 * Outbox for attempt results: a completed attempt is stored on the device before
 * sending, and re-sent on reload/reconnect. The server finalisation is idempotent,
 * so a retry can never count a success twice.
 */
const OUTBOX = 'hr_outbox_v1';
type OutboxItem = { attemptId: string; payload: unknown; at: number };
const readOutbox = (): OutboxItem[] => { try { return JSON.parse(localStorage.getItem(OUTBOX) || '[]'); } catch { return []; } };
const writeOutbox = (items: OutboxItem[]) => { try { localStorage.setItem(OUTBOX, JSON.stringify(items)); } catch { /* storage unavailable */ } };

export async function finalizeAttempt(attemptId: string, payload: unknown) {
  writeOutbox([...readOutbox().filter((x) => x.attemptId !== attemptId), { attemptId, payload, at: Date.now() }]);
  const r = await post(`/api/attempts/${attemptId}/finalize`, payload);
  writeOutbox(readOutbox().filter((x) => x.attemptId !== attemptId));
  return r;
}

export async function flushOutbox() {
  for (const item of readOutbox()) {
    try {
      await post(`/api/attempts/${item.attemptId}/finalize`, item.payload);
      writeOutbox(readOutbox().filter((x) => x.attemptId !== item.attemptId));
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) writeOutbox(readOutbox().filter((x) => x.attemptId !== item.attemptId));
    }
  }
}
export const pendingOutbox = () => readOutbox().length;

export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
}));

export const fmt1 = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? '—' : (Math.round(n * 10) / 10).toFixed(1));
export const fmt0 = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? '—' : String(Math.round(n)));
export function fmtDate(d: string | Date | null | undefined, tz = 'Asia/Amman', withTime = true) {
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(d));
}
export const fmtDuration = (ms: number | null | undefined) => {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
};
