import React, { useEffect, useRef, useState } from 'react';
import { Bell, History, LogIn, RefreshCw, Search } from 'lucide-react';
import { api, isApiConfigured, type RecordLine } from '../../lib/api';
import { usePulse } from '../../context/PulseContext';
import { Btn, Card, Pill, inputCls } from './ui';

type Kind = 'actions' | 'signins' | 'alerts';
const KINDS: { id: Kind; label: string; icon: React.ReactNode; about: string; empty: string }[] = [
  { id: 'actions', label: 'Actions', icon: <History className="w-4 h-4" />, about: 'Everything people did: messages, approvals, points, registers, password and photo changes, settings.', empty: 'Nothing has been recorded yet.' },
  { id: 'signins', label: 'Sign-ins', icon: <LogIn className="w-4 h-4" />, about: 'Each time someone signed in, and wrong passwords.', empty: 'No sign-ins yet. Recording began with this version of PULSE.' },
  { id: 'alerts', label: 'Phone alerts', icon: <Bell className="w-4 h-4" />, about: 'Each alert PULSE sent to a phone or computer, and whether it went out.', empty: 'No phone alerts yet. Recording began with this version of PULSE.' }
];
const RESULT: Record<string, string> = { sent: 'Sent', failed: 'Could not be sent', expired: 'Too late to send', off: 'Alerts turned off' };
/** CHANGE_PASSWORD -> Change password */
const readable = (t: string) => (/^[A-Z_]+$/.test(t) ? t.charAt(0) + t.slice(1).toLowerCase().replace(/_/g, ' ') : t);

/** The Super Admin's record of what happens in PULSE. */
export const RecordTab: React.FC = () => {
  const { auditLogs, canResetDemoData, resetAllData } = usePulse();
  const live = isApiConfigured();
  const [kind, setKind] = useState<Kind>('actions');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<RecordLine[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState('');
  const turn = useRef(0); // only the newest request may fill the list

  const load = async (skip = 0) => {
    const mine = ++turn.current;
    setLoading(true); setError('');
    try {
      const r = await api.record(kind, q, skip);
      if (mine !== turn.current) return;
      // lines added since the last page push older ones down, so the same line may come twice
      setItems((old) => (skip ? [...old, ...r.items.filter((i) => !old.some((o) => o.id === i.id))] : r.items));
      setTotal(r.total);
    } catch (e) { if (mine === turn.current) setError((e as Error).message || 'Could not load.'); }
    if (mine === turn.current) setLoading(false);
  };
  useEffect(() => {
    if (!live) return;
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [kind, q]);

  const words = q.trim().toLowerCase();
  const lines: RecordLine[] = live ? items : kind !== 'actions' ? [] : auditLogs
    .map((l) => ({ id: l.id, at: l.timestamp, name: l.actorName || l.actor || '', role: l.actorRole || '', title: l.action, text: l.details, tone: 'slate' as const }))
    .filter((l) => !words || `${l.name} ${l.role} ${readable(l.title)} ${l.text}`.toLowerCase().includes(words));
  const count = live ? total : lines.length;
  const now = KINDS.find((k) => k.id === kind)!;

  return (
    <Card
      title="Everything in PULSE"
      subtitle="Only the Super Admin sees this page."
      right={live ? <Btn tone="quiet" onClick={() => load()} disabled={loading}><RefreshCw className="w-3.5 h-3.5" /> Refresh</Btn> : canResetDemoData ? <Btn tone="quiet" onClick={resetAllData}><RefreshCw className="w-3.5 h-3.5" /> Reset demo data</Btn> : undefined}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="What to show">
          {KINDS.map((k) => (
            <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => { if (k.id !== kind) { setItems([]); setTotal(0); setKind(k.id); } }}
              className={`shrink-0 flex items-center gap-2 px-4 min-h-[46px] rounded-full text-xs font-semibold whitespace-nowrap border ${kind === k.id ? 'bg-slate-950 text-white border-slate-950' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'}`}>
              {k.icon}{k.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-600">{now.about}</p>
        <label className="relative block">
          <span className="sr-only">Search by name or word</span>
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input className={`${inputCls} !pl-10`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or word" />
        </label>
        {error && <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}
        {!error && lines.length === 0 && <p className="text-xs text-slate-500 py-4">{loading ? 'Loading…' : words ? 'Nothing matches your search.' : now.empty}</p>}
        {lines.length > 0 && (
          <>
            <p className="text-xs text-slate-500">{lines.length < count ? `Newest ${lines.length} of ${count}` : `${count} in total`}</p>
            <ul className="divide-y divide-slate-100">
              {lines.map((l) => (
                <li key={l.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 break-words">{kind === 'alerts' ? `To ${l.name}` : l.name}{l.role && <span className="font-normal text-slate-500"> · {l.role}</span>}</p>
                    <p className="text-slate-700 mt-0.5 break-words">{kind === 'alerts' && <strong>{l.title}. </strong>}{l.text}</p>
                    <p className="text-slate-500 mt-0.5">{new Date(l.at).toLocaleString()}</p>
                  </div>
                  <span className="shrink-0 max-w-[45%] text-right"><Pill tone={l.tone}>{kind === 'alerts' ? RESULT[l.status || ''] || l.status : readable(l.title)}</Pill></span>
                </li>
              ))}
            </ul>
            {lines.length < count && <Btn tone="quiet" onClick={() => load(items.length)} disabled={loading}>{loading ? 'Loading…' : 'Show older'}</Btn>}
          </>
        )}
      </div>
    </Card>
  );
};
