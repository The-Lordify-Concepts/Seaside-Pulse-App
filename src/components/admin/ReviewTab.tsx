import { can } from '../../../shared/access';
import { useAuth } from '../../context/AuthContext';
import React, { useMemo } from 'react';
import { AlertTriangle, CheckCheck, ShieldAlert } from 'lucide-react';
import { usePulse } from '../../context/PulseContext';
import { staffActivityStats } from '../../../shared/points';
import { EmptyState } from '../ui/AppStates';
import { Btn, Card, Pill } from './ui';

export const ReviewTab: React.FC<{ onOpenPoints: (activityId: string) => void }> = ({ onOpenPoints }) => {
  const { currentUser } = useAuth();
  const { activities, run, busy } = usePulse();
  const flagged = activities.filter((a) => a.flagged && !a.flagReviewedAt && a.status !== 'voided');
  const stats = useMemo(() => staffActivityStats(activities, Date.now(), 14), [activities]);

  return (
    <div className="space-y-5">
      <Card title="Awards waiting for review" subtitle="Large awards, awards above a category guideline, and bursts of awards to one student are held here for an administrator to look at. Points count meanwhile.">
        {flagged.length === 0 ? (
          <EmptyState icon={<CheckCheck className="w-6 h-6" />} title="Nothing to review" description="Unusual awards will appear here." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {flagged.map((a) => (
              <li key={a.id} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="min-w-0 text-xs">
                  <div className="font-semibold text-slate-900 flex flex-wrap items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> +{a.rawPoints} · {a.title} <Pill tone="amber">{a.categoryName}</Pill>
                  </div>
                  <div className="text-slate-500 mt-0.5">{a.recordedByTeacher} → {a.studentName || 'parent participation'} · {new Date(a.timestamp).toLocaleString()}</div>
                  <ul className="mt-1 text-amber-800 list-disc pl-4">{(a.flagReasons || []).map((r) => <li key={r}>{r}</li>)}</ul>
                </div>
                {can(currentUser, 'changePoints') && <div className="flex gap-2 shrink-0">
                  <Btn tone="quiet" onClick={() => onOpenPoints(a.id)}>Adjust or remove</Btn>
                  <Btn disabled={busy} onClick={() => run('reviewFlag', { activityId: a.id, note: 'Checked and approved' })}>Looks fine</Btn>
                </div>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Unusual activity" subtitle="Staff over the last 14 days. Someone is highlighted when their awards are much larger or more frequent than the school average.">
        {stats.length === 0 ? (
          <EmptyState icon={<ShieldAlert className="w-6 h-6" />} title="No recent awards" description="This view fills in as teachers award points." />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-xs min-w-[520px]">
              <thead><tr className="text-left text-slate-500 border-b border-slate-100"><th className="py-2 pr-3 font-medium">Staff member</th><th className="py-2 pr-3 text-right font-medium">Awards</th><th className="py-2 pr-3 text-right font-medium">Points</th><th className="py-2 pr-3 text-right font-medium">Average</th><th className="py-2 pr-3 text-right font-medium">Flagged</th><th className="py-2 font-medium">Note</th></tr></thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={s.staffId} className={`border-b border-slate-50 ${s.unusual ? 'bg-amber-50/60' : ''}`}>
                    <td className="py-2 pr-3 font-medium text-slate-800">{s.staffName}</td>
                    <td className="py-2 pr-3 text-right font-mono">{s.awards}</td>
                    <td className="py-2 pr-3 text-right font-mono">{s.totalPoints}</td>
                    <td className="py-2 pr-3 text-right font-mono">{s.averagePoints.toFixed(1)}</td>
                    <td className="py-2 pr-3 text-right font-mono">{s.flagged}</td>
                    <td className="py-2 text-slate-600">{s.unusual ? <Pill tone="amber">{s.note || 'Worth a look'}</Pill> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
