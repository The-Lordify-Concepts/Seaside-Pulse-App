import React, { useState } from 'react';
import { CalendarCheck, Check, ChevronDown, Clock, NotebookPen, UserMinus, X } from 'lucide-react';
import { usePulse } from '../context/PulseContext';
import { awardsInTerm } from '../../shared/badges';
import { homeworkTotal, inPeriod, subjectRecords, type Period, type SubjectRecord } from '../../shared/classbook';
import { weekOf } from '../../shared/homework';
import { effectivePoints } from '../../shared/points';
import { attendanceTotal, attendanceWords } from '../../shared/register';
import type { AttendanceMark, Family, HomeworkItem, PointEntry } from '../types/pulse';
import { Segmented } from './ui/Form';

const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const share = (r: { set: number; done: number }) => (r.set ? r.done / r.set : 0);
/** The number is always written too, so the colour is never the only sign. */
export const barColour = (r: { set: number; done: number }) => (r.done === r.set ? 'bg-emerald-600' : share(r) > 0.5 ? 'bg-amber-500' : 'bg-[#D02010]');
export const HomeworkBar: React.FC<{ set: number; done: number }> = (r) => (
  <span className="block h-2.5 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden="true"><span className={`block h-full rounded-full ${barColour(r)}`} style={{ width: `${share(r) * 100}%` }} /></span>
);

const RESULT: Record<HomeworkItem['result'], { word: string; icon: typeof Check; look: string }> = {
  done: { word: 'Done', icon: Check, look: 'bg-emerald-100 text-emerald-900' },
  missed: { word: 'Not done', icon: X, look: 'bg-red-100 text-red-900' },
  excused: { word: 'Absent, not counted', icon: UserMinus, look: 'bg-slate-200 text-slate-800' }
};

const MARK: Record<AttendanceMark, { word: string; icon: typeof Check; look: string }> = {
  present: { word: 'On time', icon: Check, look: 'bg-emerald-100 text-emerald-900' },
  late: { word: 'Late', icon: Clock, look: 'bg-amber-100 text-amber-950' },
  absent: { word: 'Absent', icon: UserMinus, look: 'bg-red-100 text-red-900' }
};
/** One child's days in the register. Nothing is shown until a day has been marked. */
export const AttendanceDays: React.FC<{ awards: PointEntry[] }> = ({ awards }) => {
  const total = attendanceTotal(awards);
  if (!total.days) return null;
  const days = awards.flatMap((a) => a.attendance?.days || []).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <details className="group rounded-xl bg-slate-50 px-4">
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
        <CalendarCheck className="h-5 w-5 shrink-0 text-[#0040A0]" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm font-bold text-slate-950">{attendanceWords(total)}</span>
        <ChevronDown className="h-5 w-5 shrink-0 text-slate-600 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <ul aria-label="Days in the register" className="grid gap-2 pb-4 sm:grid-cols-2">
        {days.map((d) => { const { word, icon: Icon, look } = MARK[d.mark]; return <li key={d.date} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-sm text-slate-950">{day(`${d.date}T12:00:00Z`)}<span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${look}`}><Icon className="h-3.5 w-3.5" aria-hidden="true" />{word}</span></li>; })}
      </ul>
    </details>
  );
};

export const PeriodSwitch: React.FC<{ value: 'week' | 'term'; onChange: (v: 'week' | 'term') => void }> = ({ value, onChange }) => (
  <div className="w-full sm:w-72"><Segmented label="Which time?" value={value} onChange={onChange} options={[{ id: 'week', label: 'This week' }, { id: 'term', label: 'This term' }]} /></div>
);
export const periodOf = (v: 'week' | 'term'): Period => (v === 'term' ? 'term' : { week: weekOf() });

/** One child's subjects. Tap one to see each piece of homework and each award. */
export const SubjectList: React.FC<{ records: SubjectRecord[] }> = ({ records }) => (
  <ul className="divide-y divide-slate-200">
    {records.map((r) => {
      const more = r.items.length + r.awards.length > 0;
      const head = (
        <span className="flex w-full items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-bold text-slate-950">{r.subject}</span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-slate-950">{r.set ? `${r.done} of ${r.set} done` : ''}</span>
            </span>
            {r.set > 0 && <span className="mt-1.5 block"><HomeworkBar set={r.set} done={r.done} /></span>}
            <span className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-slate-700">
              <span>{r.teachers.join(', ')}</span>
              <span>{[!r.set && 'No homework counted yet', r.points > 0 && `+${r.points} for good work`].filter(Boolean).join(' · ')}</span>
            </span>
          </span>
          {more && <ChevronDown className="h-5 w-5 shrink-0 text-slate-600 transition-transform group-open:rotate-180" aria-hidden="true" />}
        </span>
      );
      if (!more) return <li key={r.subject} className="py-3.5 pr-8">{head}</li>;
      return (
        <li key={r.subject}>
          <details className="group">
            <summary className="flex min-h-[56px] cursor-pointer list-none items-center py-3.5 [&::-webkit-details-marker]:hidden">{head}</summary>
            <ul className="mb-4 space-y-2">
              {r.items.map((i, n) => {
                const { word, icon: Icon, look } = RESULT[i.result];
                return (
                  <li key={n} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 basis-40"><span className="block break-words font-semibold text-slate-950">{i.title}</span><span className="block text-xs text-slate-700">{day(i.at)}</span></span>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${look}`}><Icon className="h-3.5 w-3.5" aria-hidden="true" />{word}</span>
                  </li>
                );
              })}
              {r.awards.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-blue-50 px-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 basis-40"><span className="block break-words font-semibold text-slate-950">{a.title}</span><span className="block text-xs text-slate-700">{day(a.timestamp)}, by {a.recordedByTeacher}</span></span>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-[#0040A0]">{effectivePoints(a) > 0 ? '+' : ''}{effectivePoints(a)} points</span>
                </li>
              ))}
            </ul>
          </details>
        </li>
      );
    })}
  </ul>
);

/** For parents: every child, subject by subject. */
export const SubjectsCard: React.FC<{ family: Family }> = ({ family }) => {
  const { activities, students, terms, settings, classTeam } = usePulse();
  const [picked, setPicked] = useState(family.children[0]?.id);
  const [time, setTime] = useState<'week' | 'term'>('term');
  const child = family.children.find((c) => c.id === picked) || family.children[0];
  if (!child) return null;
  const student = students.find((s) => s.id === child.id) || child;
  const own = awardsInTerm(activities, terms.find((t) => t.status === 'active')?.id).filter((a) => a.studentId === child.id);
  const records = subjectRecords(student, own, classTeam, settings.subjectRules, periodOf(time));
  const total = homeworkTotal(records);
  const missed = records.filter((r) => r.done < r.set).map((r) => r.subject);
  const first = child.name.split(' ')[0];
  const teacher = classTeam.filter((m) => m.className === child.className && !m.subject).map((m) => m.name).join(', ');
  return (
    <section aria-label="Subject by subject" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden="true" className="tone-blue raised flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white"><NotebookPen className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-950">{first}, subject by subject</h2>
            <p className="text-sm text-slate-700">{child.className}{teacher && `. Class teacher: ${teacher}`}</p>
          </div>
        </div>
        <PeriodSwitch value={time} onChange={setTime} />
      </div>
      {family.children.length > 1 && (
        <div role="group" aria-label="Choose a child" className="mt-4 flex flex-wrap gap-2">
          {family.children.map((c) => <button key={c.id} type="button" aria-pressed={c.id === child.id} onClick={() => setPicked(c.id)} className={`min-h-[44px] rounded-full px-4 text-sm font-bold ${c.id === child.id ? 'bg-slate-950 text-white' : 'bg-slate-100 text-slate-900 hover:bg-slate-200'}`}>{c.name.split(' ')[0]}</button>)}
        </div>
      )}
      <p role="status" className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-900">
        {!total.set ? `No homework has been checked for ${first} ${time === 'week' ? 'this week' : 'this term'} yet.`
          : total.done === total.set ? <><b>{first} did all {total.set === 1 ? 'the homework' : `${total.set} pieces of homework`}</b> {time === 'week' ? 'this week' : 'this term'}. Well done!</>
          : <><b>{first} did {total.done} of {total.set} pieces of homework</b> {time === 'week' ? 'this week' : 'this term'}. Something was not done in {missed.length > 1 ? `${missed.slice(0, -1).join(', ')} and ${missed[missed.length - 1]}` : missed[0]}.</>}
      </p>
      <div className="mt-3" key={`days-${child.id}-${time}`}><AttendanceDays awards={inPeriod(own, periodOf(time))} /></div>
      {records.length > 0 && <div className="mt-2" key={`${child.id}-${time}`}><SubjectList records={records} /></div>}
    </section>
  );
};
