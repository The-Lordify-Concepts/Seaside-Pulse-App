import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Heart, PartyPopper } from 'lucide-react';
import { usePulse } from '../context/PulseContext';
import { addDays, schoolTime, shortDate, weekdayName } from '../../shared/calendar';
import { schoolDay } from '../../shared/oversight';
import { familyDay, type FamilyDay } from '../../shared/summary';
import type { Family } from '../types/pulse';

/** The summary each family gets at the end of every school day, with the days before it. */
export const DaySummaryCard: React.FC<{ family: Family }> = ({ family }) => {
  const { activities, calendar, classes, settings, students, activeTerm } = usePulse();
  const [back, setBack] = useState(0);
  const today = schoolDay();
  const ended = schoolTime() >= settings.dayEndTime;
  const days = useMemo(() => {
    const out: FamilyDay[] = [];
    const away = new Set(students.filter((s) => s.isActive === false).map((s) => s.id));
    const fam = { id: family.id, children: family.children.filter((c) => !away.has(c.id)) };
    const mine = activities.filter((a) => a.familyId === family.id);
    for (let i = ended ? 0 : 1; i < 21 && out.length < 5; i++) {
      const s = familyDay(fam, mine, addDays(today, -i), settings.dayEndTime, { calendar, classes });
      if (s && (activeTerm || s.total !== 0)) out.push(s);
    }
    return out;
  }, [family, activities, calendar, classes, students, settings.dayEndTime, today, ended, activeTerm]);
  const s = days[Math.min(back, days.length - 1)];
  if (!s) return null;
  const step = 'w-11 h-11 inline-flex items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30';
  return (
    <section aria-label="Daily summary" className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-950">{s.day === today ? 'Today’s summary' : `${weekdayName(s.day)}’s summary`}</h2>
          <p className="text-xs text-slate-500">{shortDate(s.day)}{s.total > 0 ? ` · ${s.total} ${s.total === 1 ? 'point' : 'points'} together` : ''}</p>
        </div>
        {days.length > 1 && (
          <div className="flex gap-1.5">
            <button className={step} aria-label="Earlier day" disabled={back >= days.length - 1} onClick={() => setBack(back + 1)}><ChevronLeft className="w-4 h-4" /></button>
            <button className={step} aria-label="Later day" disabled={back === 0} onClick={() => setBack(back - 1)}><ChevronRight className="w-4 h-4" /></button>
          </div>
        )}
      </div>
      <ul className="mt-3 space-y-2.5" aria-live="polite">
        {s.children.map((c) => (
          <li key={c.id} className={`rounded-xl border p-4 text-sm ${c.didWell ? 'bg-emerald-50 border-emerald-200' : 'bg-blue-50 border-blue-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-950 text-base">{c.firstName}</span>
              <span className={`font-bold tabular-nums ${c.didWell ? 'text-emerald-800' : 'text-blue-900'}`}>{c.points > 0 ? `+${c.points} ${c.points === 1 ? 'point' : 'points'}` : c.didWell ? 'Homework all done' : 'No points to add'}</span>
            </div>
            {c.didWell && c.reasons.length > 0 && <p className="mt-0.5 text-slate-700">For: {c.reasons.join(', ')}</p>}
            <p className="mt-1.5 flex items-start gap-1.5 text-slate-800 leading-relaxed">
              {c.didWell ? <PartyPopper className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" /> : <Heart className="w-4 h-4 shrink-0 text-blue-700" aria-hidden="true" />}
              <span>{c.words}</span>
            </p>
          </li>
        ))}
        {s.parentPoints > 0 && <li className="text-xs text-slate-700">You earned <strong>+{s.parentPoints}</strong> for taking part. Thank you.</li>}
      </ul>
    </section>
  );
};
