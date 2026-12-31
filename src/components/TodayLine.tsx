import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock } from 'lucide-react';
import { longDate, schoolTime, timeWords } from '../../shared/calendar';
import { schoolDay } from '../../shared/oversight';

/** Today's date and the time at the school, at the top of every page. */
export const TodayLine: React.FC = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    // Turns over with the minute, and at once when a sleeping phone wakes up
    const tick = () => { clearTimeout(timer); const t = Date.now(); setNow(t); timer = setTimeout(tick, 60000 - (t % 60000) + 50); };
    tick();
    const onShow = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onShow); };
  }, []);
  const day = schoolDay(now);
  const time = schoolTime(now);
  const elsewhere = new Date(now).getTimezoneOffset() !== -60;
  return (
    <section aria-label="Date and time" className="print:hidden flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <time dateTime={day} className="inline-flex items-center gap-2 text-sm sm:text-base font-bold text-slate-900"><CalendarDays className="h-4 w-4 shrink-0 text-[#0040A0]" aria-hidden="true" /><span className="hidden sm:inline">{longDate(day)}</span><span className="sm:hidden">{longDate(day).replace(/([A-Z][a-z]{2})[a-z]*( \d{4})$/, '$1$2')}</span></time>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950 px-3.5 py-1.5 text-sm font-bold tabular-nums text-white shadow-md"><Clock className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" /><time dateTime={time}>{timeWords(time)}</time>{elsewhere && <span className="text-xs font-medium text-slate-300">Nigeria</span>}</span>
    </section>
  );
};
