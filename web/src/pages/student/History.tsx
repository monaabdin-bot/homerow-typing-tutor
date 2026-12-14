import { useMemo, useState } from 'react';
import { get, fmt1, fmtDate, fmtDuration } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLoad, Loading, ErrorBox, Seg } from '../../components/ui';
import { Icon } from '../../components/Icon';

export default function History() {
  return <div className="stack lg"><div><h1>Practice history</h1><p className="muted">Every attempt is kept. Repeating an activity never removes earlier successes.</p></div><HistoryView /></div>;
}

export function HistoryView({ studentId }: { studentId?: string }) {
  const { me } = useAuth();
  const { data, error, loading, reload } = useLoad(() => get(`/api/history${studentId ? `?studentId=${studentId}` : ''}`), [studentId]);
  const [f, setF] = useState<'all' | 'practice' | 'assessment' | 'success' | 'other'>('all');
  const rows = useMemo(() => (data ?? []).filter((h: any) => f === 'all' || (f === 'practice' && h.mode === 'practice') || (f === 'assessment' && h.mode === 'assessment') || (f === 'success' && h.passed) || (f === 'other' && (h.status === 'abandoned' || h.status === 'invalidated'))), [data, f]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <div className="stack">
      <Seg label="Filter attempts" value={f} onChange={setF} options={[{ id: 'all', label: 'All' }, { id: 'practice', label: 'Practice' }, { id: 'assessment', label: 'Assessments' }, { id: 'success', label: 'Successful' }, { id: 'other', label: 'Not counted' }]} />
      {rows.length === 0 ? <div className="empty">No attempts here yet.</div> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Date and time</th><th>Activity</th><th className="num">Gross WPM</th><th className="num">Correct-char WPM</th><th className="num">Accuracy</th><th className="num">Errors</th><th className="num">Duration</th><th>Result</th></tr></thead>
          <tbody>{rows.map((h: any) => (
            <tr key={h.id}>
              <td className="subtle">{fmtDate(h.finalized_at ?? h.started_at, me!.school.timezone)}</td>
              <td>{h.unit_title} · {h.title}{h.context?.assignmentId && <span className="badge gold" style={{ marginLeft: 6 }}>Assigned</span>}{h.context?.recommendationId && <span className="badge brand" style={{ marginLeft: 6 }}>Recommended</span>}</td>
              <td className="num">{fmt1(h.gross_wpm)}</td><td className="num">{fmt1(h.net_wpm)}</td><td className="num">{h.accuracy == null ? '—' : `${fmt1(h.accuracy)}%`}</td><td className="num">{h.errors ?? '—'}</td><td className="num">{fmtDuration(h.elapsed_ms)}</td>
              <td>{h.status === 'abandoned' ? <span className="badge">Not finished</span> : h.status === 'invalidated' ? <span className="badge">Not counted</span> : h.status === 'active' ? <span className="badge">In progress</span> : h.mode === 'assessment' ? <span className="badge brand">Assessment</span> : h.passed ? <span className="badge ok"><Icon name="check" size={13} />Success</span> : <span className="badge warn" title={(h.fail_reasons ?? []).join(', ')}>Below target</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}
