import React, { useEffect, useState } from 'react';
import { MessageCircle, RefreshCw } from 'lucide-react';
import { api, isApiConfigured, type OutboxReport } from '../../lib/api';
import { Btn, Card, Pill } from './ui';

const STATUS_TONE: Record<string, 'green' | 'blue' | 'rose' | 'slate'> = { sent: 'green', queued: 'blue', failed: 'rose', skipped: 'slate' };
const KIND: Record<string, string> = { points: 'Points update', notice: 'School notice', confirm: 'Confirmation request', message: 'School message', assignment: 'Assignment', summary: 'Daily summary', otp: 'Sign-in code' };

export const NotificationsTab: React.FC = () => {
  const [report, setReport] = useState<OutboxReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try { setReport(await api.outbox()); } catch (e) { setError((e as Error).message || 'Could not load.'); }
    setLoading(false);
  };
  useEffect(() => { if (isApiConfigured()) void load(); }, []);

  if (!isApiConfigured()) {
    return <Card title="WhatsApp alerts"><p className="text-xs text-slate-600">WhatsApp alerts are sent by the live school system. In demo mode nothing is sent.</p></Card>;
  }

  const mode = report?.provider;
  return (
    <div className="space-y-4">
      <Card title="WhatsApp alerts" subtitle="Parents who agreed to alerts get a WhatsApp message when points are awarded or the school sends a notice.">
        {error && <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 mb-3">{error}</p>}
        {report && (
          <div className="space-y-3 text-xs">
            <div className={`rounded-lg border px-3 py-2.5 ${mode === 'meta' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : mode === 'console' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
              {mode === 'meta' && <>WhatsApp is <strong>connected</strong>. {report.quietNow ? 'Quiet hours are on right now, so routine alerts wait until morning.' : 'Alerts are being sent.'}</>}
              {mode === 'console' && <>Test mode: no WhatsApp account is connected, so nothing real is sent.</>}
              {mode === 'none' && <>WhatsApp is <strong>not set up</strong> on the server yet, so no alerts or sign-in codes are sent. See WHATSAPP_SETUP.md in the project for the steps.</>}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[['Parents with a phone', report.parentsWithPhone], ['Agreed to alerts', report.reachableParents], ['Sent', report.counts.sent || 0], ['Failed', report.counts.failed || 0]].map(([label, n]) => (
                <div key={String(label)} className="rounded-lg bg-slate-50 border border-slate-200 p-3"><div className="text-lg font-bold font-mono text-slate-900">{n}</div><div className="text-slate-500">{label}</div></div>
              ))}
            </div>
            <div className="flex items-center justify-between pt-1">
              <h3 className="font-display font-bold text-slate-900 text-sm">Recent alerts</h3>
              <Btn tone="quiet" onClick={load} disabled={loading}><RefreshCw className="w-3.5 h-3.5" /> Refresh</Btn>
            </div>
            {report.items.length === 0 ? <p className="text-slate-500">Nothing yet. Add parents' phone numbers under People, then award some points.</p> : (
              <ul className="divide-y divide-slate-100">
                {report.items.map((i) => (
                  <li key={i.id} className="py-2.5 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5"><MessageCircle className="w-3.5 h-3.5 text-emerald-600" />{i.person} <span className="font-normal text-slate-500">{i.to}</span></div>
                      <div className="text-slate-500">{KIND[i.kind] || i.kind} · {new Date(i.createdAt).toLocaleString()}{i.test ? ' · test' : ''}</div>
                      {i.error && <div className="text-rose-700 mt-0.5">{i.error}</div>}
                    </div>
                    <Pill tone={STATUS_TONE[i.status] || 'slate'}>{i.status}</Pill>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>
    </div>
  );
};
