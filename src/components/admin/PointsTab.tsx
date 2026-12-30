import React, { useEffect, useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePulse } from '../../context/PulseContext';
import type { PointEntry } from '../../types/pulse';
import { effectivePoints } from '../../../shared/points';
import { EmptyState } from '../ui/AppStates';
import { Btn, Card, Field, Pill, inputCls } from './ui';

export const PointsTab: React.FC<{ focusId?: string | null }> = ({ focusId }) => {
  const { currentUser } = useAuth();
  const rejectOnly = currentUser?.role === 'executive'; // leaders may turn an award down, nothing else
  const { activities, families, run, busy, addToast } = usePulse();
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<PointEntry | null>(null);
  const [action, setAction] = useState<'adjust' | 'void' | 'restore'>('adjust');
  const [newPoints, setNewPoints] = useState('');
  const [reason, setReason] = useState('');
  const [bulkReason, setBulkReason] = useState('');
  const [limit, setLimit] = useState(40);

  const famName = useMemo(() => new Map(families.map((f) => [f.id, f.displayTitle])), [families]);

  useEffect(() => {
    if (!focusId) return;
    const a = activities.find((x) => x.id === focusId);
    if (a) openOverride(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId]);

  const rows = activities.filter((a) => {
    const t = q.trim().toLowerCase();
    if (!t) return true;
    return [a.title, a.studentName, a.recordedByTeacher, a.categoryName, famName.get(a.familyId)].some((v) => (v || '').toLowerCase().includes(t));
  });

  function openOverride(a: PointEntry) {
    setTarget(a);
    setAction(a.status === 'voided' ? 'restore' : rejectOnly ? 'void' : 'adjust');
    setNewPoints(String(a.rawPoints));
    setReason('');
  }

  const reasonOk = reason.trim().length >= 5;

  const submit = async () => {
    if (!target || !reasonOk) return;
    const res = await run('overridePoints', { activityId: target.id, action, newPoints: action === 'adjust' ? Number(newPoints) : undefined, reason: reason.trim() });
    if (res.ok) setTarget(null);
  };

  const bulkVoid = async () => {
    if (bulkReason.trim().length < 5 || selected.size === 0) return;
    let done = 0;
    for (const id of selected) {
      const res = await run('overridePoints', { activityId: id, action: 'void', reason: bulkReason.trim() }, { quiet: true });
      if (res.ok) done++;
    }
    setSelected(new Set());
    setBulkReason('');
    addToast(done ? 'success' : 'warning', done ? 'Entries removed' : 'Nothing changed', `${done} of ${selected.size} entries removed. They can be restored from the list.`);
  };

  return (
    <div className="space-y-5">
      <Card title="All point entries" subtitle="Every change you make needs a written reason, and the original value is kept in the entry's history.">
        <div className="flex flex-col sm:flex-row gap-2 mb-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
            <input aria-label="Search entries" value={q} onChange={(e) => { setQ(e.target.value); setLimit(40); }} placeholder="Search by student, family, teacher or reason" className={`${inputCls} pl-9`} />
          </div>
        </div>

        {selected.size > 0 && (
          <div className="mb-3 p-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-col md:flex-row md:items-end gap-2">
            <div className="flex-1">
              <Field label={`Remove ${selected.size} selected ${selected.size === 1 ? 'entry' : 'entries'}`} hint="Reason is required (at least 5 characters). Removed entries can be restored.">
                <input value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} placeholder="e.g. Duplicate entries from 12 March" className={inputCls} />
              </Field>
            </div>
            <Btn tone="danger" disabled={busy || bulkReason.trim().length < 5} onClick={bulkVoid}>Remove selected</Btn>
            <Btn tone="quiet" onClick={() => setSelected(new Set())}>Clear</Btn>
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyState icon={<History className="w-6 h-6" />} title="No entries found" description={q ? 'Try a different search.' : 'Point entries will appear here as soon as points are awarded.'} />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-xs min-w-[700px]">
              <thead><tr className="text-left text-slate-500 border-b border-slate-100"><th className="py-2 pr-2 w-8"><span className="sr-only">Select</span></th><th className="py-2 pr-3 font-medium">When</th><th className="py-2 pr-3 font-medium">Family / student</th><th className="py-2 pr-3 font-medium">Reason</th><th className="py-2 pr-3 font-medium">By</th><th className="py-2 pr-3 text-right font-medium">Points</th><th className="py-2 font-medium"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.slice(0, limit).map((a) => (
                  <tr key={a.id} className={`border-b border-slate-50 ${a.status === 'voided' ? 'opacity-60' : ''}`}>
                    <td className="py-2 pr-2"><input type="checkbox" aria-label={`Select ${a.title}`} disabled={a.status === 'voided'} checked={selected.has(a.id)} onChange={(e) => setSelected((prev) => { const n = new Set(prev); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n; })} /></td>
                    <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{new Date(a.timestamp).toLocaleDateString()}</td>
                    <td className="py-2 pr-3"><div className="font-medium text-slate-800">{famName.get(a.familyId) || a.familyId}</div><div className="text-slate-500">{a.studentName || 'Parent participation'}</div></td>
                    <td className="py-2 pr-3 text-slate-700">{a.title} {a.flagged && <Pill tone="amber">flagged</Pill>} {a.status === 'voided' && <Pill tone="slate">removed</Pill>} {!!a.overrideHistory?.length && <Pill tone="blue">changed</Pill>}</td>
                    <td className="py-2 pr-3 text-slate-600">{a.recordedByTeacher}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{effectivePoints(a)}{a.status === 'voided' && <span className="text-slate-400"> ({a.rawPoints})</span>}</td>
                    <td className="py-2 text-right">{(!rejectOnly || a.status !== 'voided') && <Btn tone={rejectOnly ? 'danger' : 'quiet'} className="min-h-[34px]" onClick={() => openOverride(a)}>{rejectOnly ? 'Reject' : 'Change'}</Btn>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > limit && <div className="pt-3 text-center"><Btn tone="quiet" onClick={() => setLimit(limit + 40)}>Show more ({rows.length - limit} left)</Btn></div>}
          </div>
        )}
      </Card>

      {target && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Change point entry">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full p-5 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <h3 className="text-base font-bold text-slate-900">{rejectOnly ? 'Reject this award' : 'Change this entry'}</h3>
              <p className="text-xs text-slate-500 mt-0.5">{target.title} · {target.studentName || 'Parent participation'} · currently {effectivePoints(target)} points</p>
            </div>
            {!rejectOnly && <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="What to do">
              {(['adjust', 'void', 'restore'] as const).map((k) => (
                <button key={k} role="radio" aria-checked={action === k} disabled={(k === 'restore') !== (target.status === 'voided') && k !== 'adjust'} onClick={() => setAction(k)} className={`min-h-[42px] rounded-lg text-xs font-semibold border ${action === k ? 'bg-[#0040A0] text-white border-[#0040A0]' : 'border-slate-200 text-slate-700 disabled:opacity-40'}`}>
                  {k === 'adjust' ? 'Change points' : k === 'void' ? 'Remove' : 'Restore'}
                </button>
              ))}
            </div>}
            {action === 'adjust' && (
              <Field label="New points"><input type="number" inputMode="numeric" value={newPoints} onChange={(e) => setNewPoints(e.target.value)} className={inputCls} /></Field>
            )}
            <Field label="Reason (required)" hint="Explain why. This is saved with the entry. If you remove an award, whoever gave it sees this reason.">
              <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
            </Field>
            {target.overrideHistory && target.overrideHistory.length > 0 && (
              <div className="text-xs bg-slate-50 rounded-lg border border-slate-200 p-3">
                <div className="font-semibold text-slate-700 mb-1">Earlier changes</div>
                <ul className="space-y-1 text-slate-600">{target.overrideHistory.map((o) => <li key={o.at}>{new Date(o.at).toLocaleDateString()} · {o.byName}: {o.action} {o.fromPoints}→{o.toPoints} — {o.reason}</li>)}</ul>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Btn tone="quiet" onClick={() => setTarget(null)}>Cancel</Btn>
              <Btn disabled={busy || !reasonOk} onClick={submit}>{rejectOnly ? 'Reject award' : 'Save change'}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
