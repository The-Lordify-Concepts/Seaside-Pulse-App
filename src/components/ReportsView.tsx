import React, { useMemo, useState } from 'react';
import { isLeader } from '../utils/permissions';
import { Download, FileSpreadsheet, Printer, Trophy, TrendingUp, ListChecks } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { activityRows, buildTermSummary, classRows, safeFileName, termSummaryRows } from '../../shared/reports';
import { downloadCsv } from '../utils/download';
import { EmptyState } from './ui/AppStates';

export const ReportsView: React.FC = () => {
  const { currentUser } = useAuth();
  const { families, activities, students, categoryRules, activeTerm, terms } = usePulse();
  const role = currentUser?.role;
  const isAdmin = isLeader(currentUser);
  const myClasses = useMemo(
    () => (isAdmin ? [...new Set(students.map((s) => s.className))].sort() : currentUser?.linkedEntities.assignedClasses || []),
    [isAdmin, students, currentUser]
  );
  const [className, setClassName] = useState(myClasses[0] || '');
  const termName = activeTerm?.name || 'Current term';
  const summary = useMemo(() => buildTermSummary(families, activities, categoryRules, termName), [families, activities, categoryRules, termName]);
  const stamp = new Date().toISOString().slice(0, 10);

  const exportActivity = () => {
    downloadCsv(safeFileName(`pulse-activity-${termName}-${stamp}`), activityRows(activities, families, isAdmin));
  };

  const archived = terms.filter((t) => t.status === 'archived');

  if (families.length === 0 && activities.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <EmptyState icon={<ListChecks className="w-6 h-6" />} title="No data to report yet" description="Reports appear once points have been awarded this term." />
      </div>
    );
  }

  return (
    <div className="space-y-6 print:space-y-3">
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">Reports</div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{role === 'section_admin' ? `${currentUser?.linkedEntities.section || 'Section'} report` : isAdmin ? 'Term summary' : 'My class report'}</h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            {termName} · generated {new Date(summary.generatedAt).toLocaleDateString()}
            {!isAdmin && ' · includes only the families and classes you teach'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Printer className="w-4 h-4" /> Print or save as PDF
          </button>
          <button onClick={() => downloadCsv(safeFileName(`pulse-summary-${termName}-${stamp}`), termSummaryRows(summary))} className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <FileSpreadsheet className="w-4 h-4" /> Summary (CSV)
          </button>
          <button onClick={exportActivity} className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#0040A0] text-white text-xs font-semibold hover:bg-[#003080]">
            <Download className="w-4 h-4" /> {isAdmin ? 'Full activity (CSV)' : 'My activity (CSV)'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Families', summary.familyCount],
          ['Point entries', summary.awardCount],
          ['Total points', summary.totalPoints],
          ['Top score', summary.topFamilies[0]?.score ?? 0]
        ].map(([label, value]) => (
          <div key={label as string} className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] text-slate-500">{label}</div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 break-inside-avoid">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Trophy className="w-4 h-4 text-amber-500" /> Top families</h2>
          {summary.topFamilies.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No scores yet this term.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500 border-b border-slate-100"><th className="py-2 pr-3 font-medium">Rank</th><th className="py-2 pr-3 font-medium">Family</th><th className="py-2 text-right font-medium">Score</th></tr></thead>
                <tbody>
                  {summary.topFamilies.map((f) => (
                    <tr key={f.familyId} className="border-b border-slate-50"><td className="py-2 pr-3 font-mono">#{f.rank}</td><td className="py-2 pr-3 font-medium text-slate-800">{f.name}</td><td className="py-2 text-right font-mono tabular-nums">{f.score}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 break-inside-avoid">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><TrendingUp className="w-4 h-4 text-emerald-600" /> Most improved</h2>
          {summary.mostImproved.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">Improvement is measured against the previous term, so it shows once a second term has scores.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500 border-b border-slate-100"><th className="py-2 pr-3 font-medium">Family</th><th className="py-2 pr-3 text-right font-medium">Before</th><th className="py-2 pr-3 text-right font-medium">Now</th><th className="py-2 text-right font-medium">Gain</th></tr></thead>
                <tbody>
                  {summary.mostImproved.map((f) => (
                    <tr key={f.familyId} className="border-b border-slate-50"><td className="py-2 pr-3 font-medium text-slate-800">{f.name}</td><td className="py-2 pr-3 text-right font-mono">{f.previous}</td><td className="py-2 pr-3 text-right font-mono">{f.current}</td><td className="py-2 text-right font-mono text-emerald-700">+{f.gain}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 break-inside-avoid">
        <h2 className="text-sm font-bold text-slate-900">Points by category</h2>
        <div className="mt-3 space-y-2">
          {summary.byCategory.map((c) => {
            const max = Math.max(1, ...summary.byCategory.map((x) => x.total));
            return (
              <div key={c.category} className="text-xs">
                <div className="flex justify-between text-slate-700"><span>{c.category}</span><span className="font-mono tabular-nums">{c.total}</span></div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-[#0040A0]" style={{ width: `${Math.max(0, (c.total / max) * 100)}%` }} /></div>
              </div>
            );
          })}
        </div>
      </section>

      {myClasses.length > 0 && (
        <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900">Class list</h2>
            <div className="flex gap-2 print:hidden">
              <label className="sr-only" htmlFor="class-pick">Class</label>
              <select id="class-pick" value={className} onChange={(e) => setClassName(e.target.value)} className="text-xs p-2 rounded-lg border border-slate-200 bg-white">
                {myClasses.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button onClick={() => downloadCsv(safeFileName(`pulse-class-${className}-${stamp}`), classRows(className, students, families, activities))} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <Download className="w-3.5 h-3.5" /> Class (CSV)
              </button>
            </div>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-slate-500 border-b border-slate-100"><th className="py-2 pr-3 font-medium">Student</th><th className="py-2 pr-3 font-medium">Family</th><th className="py-2 pr-3 text-right font-medium">Awards</th><th className="py-2 text-right font-medium">Points</th></tr></thead>
              <tbody>
                {classRows(className, students, families, activities).slice(1).map((r) => (
                  <tr key={String(r[0])} className="border-b border-slate-50"><td className="py-2 pr-3 font-medium text-slate-800">{r[0]}</td><td className="py-2 pr-3 text-slate-600">{r[3]}</td><td className="py-2 pr-3 text-right font-mono">{r[4]}</td><td className="py-2 text-right font-mono">{r[5]}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {isAdmin && role !== 'section_admin' && archived.length > 0 && (
        <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 break-inside-avoid">
          <h2 className="text-sm font-bold text-slate-900">Past terms</h2>
          <ul className="mt-2 divide-y divide-slate-100 text-xs">
            {archived.map((t) => (
              <li key={t.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-800">{t.name}</span>
                <span className="text-slate-500">{t.standings?.length ?? 0} families recorded{t.standings?.[0] ? ` · winner ${t.standings[0].displayTitle}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
