import React, { useState } from 'react';
import { CalendarCheck, ChevronRight, Scale } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import type { AttendanceMark } from '../types/pulse';
import { DAY_POINTS, markOf, registerDays } from '../../shared/register';
import { schoolDay } from '../../shared/oversight';
import { sectionOfClass } from '../../shared/school';
import { classTeacherClasses, jobsOf } from '../../shared/teaching';
import { Btn, Field, inputCls } from './admin/ui';
import { FormDialog, FormNote } from './ui/Form';

const today = () => schoolDay();
const dayName = (d: string) => `${d === today() ? 'Today, ' : ''}${new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}`;
const CHOICES: { id: AttendanceMark; label: string; on: string }[] = [
  { id: 'present', label: 'On time', on: 'bg-emerald-700 text-white' },
  { id: 'late', label: 'Late', on: 'bg-amber-300 text-slate-950' },
  { id: 'absent', label: 'Absent', on: 'bg-[#B01808] text-white' }
];

const RegisterDialog: React.FC<{ className: string; days: string[]; start: string; onClose: () => void }> = ({ className, days, start, onClose }) => {
  const { students, registers, run, busy } = usePulse();
  const saved = (date: string) => registers.find((r) => r.className === className && r.date === date);
  const marksFor = (date: string): Record<string, AttendanceMark> => { const r = saved(date); return r ? Object.fromEntries([...r.late.map((id) => [id, 'late']), ...r.absent.map((id) => [id, 'absent'])]) : {}; };
  const [date, setDate] = useState(start);
  const [marks, setMarks] = useState(() => marksFor(start));
  const [sure, setSure] = useState(false);
  const old = saved(date);
  const group = students.filter((s) => (s.className === className && s.isActive !== false) || (old && markOf(old, s.id))).sort((a, b) => a.name.localeCompare(b.name));
  const which = (m: AttendanceMark) => group.filter((s) => (marks[s.id] || 'present') === m).map((s) => s.id);
  const [late, absent] = [which('late'), which('absent')];
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((await run('takeRegister', { className, date, late, absent })).ok) onClose();
  };
  const remove = async () => {
    if (!sure) return setSure(true);
    if (old && (await run('removeRegister', { id: old.id })).ok) onClose();
  };
  return (
    <FormDialog title="Daily register" subtitle={`${className}. Everyone starts on time. Mark only those who were late or absent.`} icon={CalendarCheck} size="lg" onClose={onClose} onSubmit={save}
      footer={<>
        <p className="min-w-0 flex-1 basis-28 text-sm font-bold text-slate-950" aria-live="polite">{group.length - late.length - absent.length} on time<span className="block text-xs font-medium text-slate-700">{late.length} late, {absent.length} absent</span></p>
        {old && <Btn type="button" tone="quiet" disabled={busy} onClick={remove}>{sure ? 'Yes, remove it' : 'Remove'}</Btn>}
        <Btn type="submit" disabled={busy || !group.length} className="min-h-[54px] px-7 text-base">{busy ? 'Saving…' : old ? 'Save changes' : 'Save register'}</Btn>
      </>}
    >
      <Field label="Day"><select value={date} onChange={(e) => { setDate(e.target.value); setMarks(marksFor(e.target.value)); setSure(false); }} className={inputCls}>{days.map((d) => <option key={d} value={d}>{dayName(d)}{saved(d) ? ' (taken)' : ''}</option>)}</select></Field>
      {!group.length && <FormNote tone="warn">{className} has no students yet.</FormNote>}
      <ul className="grid gap-2 lg:grid-cols-2">
        {group.map((s) => (
          <li key={s.id} className="pick flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2.5">
            <span className="min-w-0 flex-1 basis-32 truncate text-sm font-bold text-slate-950">{s.name}</span>
            <span role="group" aria-label={s.name} className="flex gap-1">
              {CHOICES.map((c) => { const on = (marks[s.id] || 'present') === c.id; return <button key={c.id} type="button" aria-pressed={on} onClick={() => setMarks((m) => ({ ...m, [s.id]: c.id }))} className={`min-h-[44px] rounded-full px-3 text-xs font-bold ${on ? c.on : 'bg-white text-slate-800 hover:bg-slate-100'}`}>{c.label}</button>; })}
            </span>
          </li>
        ))}
      </ul>
      <FormNote icon={Scale}>Points come by themselves: {DAY_POINTS.present} for a day on time and {DAY_POINTS.late} for a late one. An absent child gets none for the day, and no points are taken away. Parents can see the register of their own child.</FormNote>
    </FormDialog>
  );
};

/** On "My classes", for the class teacher: today's register, and school days that were missed. */
export const RegisterPanel: React.FC<{ className?: string }> = ({ className: shown }) => {
  const { currentUser } = useAuth();
  const { registers, classes, calendar, activeTerm } = usePulse();
  const [open, setOpen] = useState<{ className: string; date: string; days: string[] } | null>(null);
  const mine = classTeacherClasses(jobsOf(currentUser)).filter((c) => !shown || c === shown);
  if (!activeTerm || !mine.length) return null;
  const now = today();
  return (
    <section aria-label="Daily register" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="tone-blue flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white"><CalendarCheck className="h-6 w-6" aria-hidden="true" /></span>
        <div className="min-w-0"><h2 className="text-lg font-bold text-slate-950">Daily register</h2><p className="text-xs text-slate-700">Mark who is late or absent. The points come by themselves.</p></div>
      </div>
      <ul className="mt-4 space-y-3">
        {mine.map((className) => {
          const days = registerDays(calendar, sectionOfClass(classes.find((c) => c.name === className) || { name: className }), activeTerm.startedAt);
          const of = (d: string) => registers.find((r) => r.className === className && r.date === d);
          const r = of(now);
          const school = days.includes(now);
          // a class that has only just begun using the register is not told off for the days before it
          const first = registers.filter((r) => r.className === className).map((r) => r.date).sort()[0];
          const missed = days.filter((d) => d !== now && !!first && d > first && !of(d));
          const start = (date: string) => setOpen({ className, date, days });
          return (
            <li key={className} className="rounded-xl bg-slate-50 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1 basis-40">
                  <h3 className="text-sm font-bold text-slate-950">{className}</h3>
                  <p className="text-sm text-slate-800">{r ? `Today: ${r.present.length} on time, ${r.late.length} late, ${r.absent.length} absent` : school ? 'Today’s register has not been taken' : 'No school today'}</p>
                </div>
                {(school || days.length > 0) && <Btn tone={r || !school ? 'quiet' : undefined} onClick={() => start(school ? now : days[0])} className="min-h-[48px]">{r ? 'Change' : school ? 'Take register' : 'Earlier days'}</Btn>}
              </div>
              {missed.length > 0 && <button type="button" onClick={() => start(missed[0])} className="mt-2 flex min-h-[44px] items-center gap-1 text-left text-sm font-bold text-[#0040A0]">{missed.length === 1 ? `Not taken: ${dayName(missed[0])}` : `${missed.length} earlier school days not taken`}<ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" /></button>}
            </li>
          );
        })}
      </ul>
      {open && <RegisterDialog {...open} start={open.date} onClose={() => setOpen(null)} />}
    </section>
  );
};
