import React from 'react';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { usePulse } from '../context/PulseContext';
import { addDays, eventsBetween, eventWhen, schoolWeek, shortDate, weekday } from '../../shared/calendar';
import { schoolDay } from '../../shared/oversight';
import type { SchoolEvent } from '../types/pulse';

export const SectionTag: React.FC<{ e: SchoolEvent }> = ({ e }) => (
  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${e.section ? 'bg-blue-50 text-blue-800' : 'bg-slate-100 text-slate-700'}`}>{e.section || 'Whole school'}</span>
);

/** Date tile, the same in the card and on the calendar page. */
export const DateTile: React.FC<{ day: string; muted?: boolean }> = ({ day, muted }) => {
  const [wd, d, m] = shortDate(day).replace(',', '').split(' ');
  return (
    <span className={`w-12 shrink-0 rounded-lg text-center py-1 leading-tight ${muted ? 'bg-slate-100 text-slate-600' : 'bg-[#0040A0] text-white'}`} aria-hidden="true">
      <span className="block text-[10px] font-semibold">{wd}</span>
      <span className="block text-base font-bold tabular-nums">{d}</span>
      <span className="block text-[10px]">{m}</span>
    </span>
  );
};

/** This week's activities, and what follows. The reminder every person sees on their first page. */
export const WeekCard: React.FC<{ onOpen?: () => void }> = ({ onOpen }) => {
  const { calendar } = usePulse();
  const today = schoolDay();
  const week = schoolWeek(today);
  const now = eventsBetween(calendar, today < week.from ? week.from : today, week.to);
  const next = eventsBetween(calendar, addDays(week.to, 1), addDays(week.to, 21)).filter((e) => e.startsOn > week.to).slice(0, 2);
  if (!now.length && !next.length) return null; // nothing planned yet: no empty box
  const item = (e: SchoolEvent) => (
    <li key={e.id} className="flex items-center gap-3 py-2">
      <DateTile day={e.startsOn} muted={!!e.noSchool} />
      <div className="min-w-0 text-xs">
        <div className="font-semibold text-slate-900 text-sm break-words">{e.title}</div>
        <div className="text-slate-600">
          {e.startsOn < today ? `Until ${shortDate(e.endsOn || e.startsOn)}` : `${eventWhen(e, today)[0].toUpperCase()}${eventWhen(e, today).slice(1)}`}{e.time ? `, ${e.time}` : ''}{e.noSchool ? ' · No school' : ''}{e.section ? ` · ${e.section}` : ''}
        </div>
      </div>
    </li>
  );
  return (
    <section aria-label="School calendar" className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm sm:text-base font-bold text-slate-900"><CalendarDays className="w-4 h-4 text-[#0040A0]" /> {weekday(today) === 0 ? 'The week ahead' : 'This week at school'}</h2>
        {onOpen && <button onClick={onOpen} className="inline-flex items-center text-xs font-semibold text-[#0040A0] min-h-[36px] whitespace-nowrap">Full calendar <ChevronRight className="w-4 h-4" /></button>}
      </div>
      {now.length ? <ul className="mt-1 divide-y divide-slate-100">{now.map(item)}</ul> : <p className="text-xs text-slate-600 mt-1">No special activities {weekday(today) === 0 ? 'that' : 'this'} week.</p>}
      {next.length > 0 && (
        <>
          <h3 className="mt-3 text-xs font-semibold text-slate-700">Coming up</h3>
          <ul className="divide-y divide-slate-100">{next.map(item)}</ul>
        </>
      )}
    </section>
  );
};
