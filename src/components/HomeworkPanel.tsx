import React, { useState } from 'react';
import { BookOpenCheck, Check, ChevronRight, ListChecks, Scale, UserMinus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import type { HomeworkCheck, Message, Student } from '../types/pulse';
import { myClassNames } from '../utils/permissions';
import { homeworkSubjects, jobsOf } from '../../shared/teaching';
import { HOMEWORK_WEEK_POINTS, homeworkClass, mayCheckHomework, takesSubject } from '../../shared/homework';
import { schoolDay } from '../../shared/oversight';
import { Btn, Field, inputCls } from './admin/ui';
import { FormDialog, FormNote } from './ui/Form';

const dayName = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
const DAYS_TO_TICK = 14;

type Target = { check: HomeworkCheck } | { sent: Message } | { blank: true };

/** One student: tap the name for done or not done, "Absent" when it should not count. */
const Row: React.FC<{ student: Student; state?: 'missed' | 'excused'; onToggle: () => void; onExcuse?: () => void }> = ({ student, state, onToggle, onExcuse }) => (
  <li className={`pick flex items-stretch rounded-lg ${state ? '' : 'pick-on'}`}>
    <button type="button" role="checkbox" aria-checked={!state} aria-label={student.name} onClick={onToggle} className="flex min-h-[56px] min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left">
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-2 ${!state ? 'tick border-[#0040A0] bg-[#0040A0] text-white' : 'border-slate-400 bg-white text-slate-700'}`}>{!state ? <Check className="h-5 w-5" aria-hidden="true" /> : state === 'missed' && onExcuse ? <X className="h-4 w-4" aria-hidden="true" /> : null}</span>
      <span className="min-w-0"><span className="block truncate text-sm font-bold text-slate-950">{student.name}</span>{onExcuse && state && <span className="block text-xs text-slate-700">{state === 'missed' ? 'Not done' : 'Does not count'}</span>}</span>
    </button>
    {onExcuse && <button type="button" aria-pressed={state === 'excused'} aria-label={`${student.name} was absent`} onClick={onExcuse} className={`my-1.5 mr-1.5 min-h-[44px] rounded-full px-3 text-xs font-bold ${state === 'excused' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-white'}`}>Absent</button>}
  </li>
);

/** Optional subjects: who in the class takes it. */
const TakersDialog: React.FC<{ className: string; subject: string; onClose: () => void }> = ({ className, subject, onClose }) => {
  const { students, settings, run, busy } = usePulse();
  const all = students.filter((s) => s.className === className && s.isActive !== false).sort((a, b) => a.name.localeCompare(b.name));
  const [out, setOut] = useState<string[]>(() => all.filter((s) => !takesSubject(s, subject, settings.subjectRules)).map((s) => s.id));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((await run('setSubjectStudents', { className, subject, notTaking: out })).ok) onClose();
  };
  return (
    <FormDialog title={`Who takes ${subject}?`} subtitle={`${className}. Untick anyone who does not take it.`} icon={UserMinus} size="lg" onClose={onClose} onSubmit={save}
      footer={<><p className="min-w-0 flex-1 basis-28 text-sm font-bold text-slate-950" aria-live="polite">{all.length - out.length} of {all.length} take it</p><Btn type="submit" disabled={busy || out.length === all.length} className="min-h-[54px] px-7 text-base">Save list</Btn></>}
    >
      <FormNote icon={UserMinus}>They will not appear when you tick {subject}, and new {subject} homework is not sent to them. Homework already ticked stays as it is.</FormNote>
      <ul className="grid gap-2 sm:grid-cols-2">{all.map((s) => <Row key={s.id} student={s} state={out.includes(s.id) ? 'missed' : undefined} onToggle={() => setOut((o) => (o.includes(s.id) ? o.filter((x) => x !== s.id) : [...o, s.id]))} />)}</ul>
    </FormDialog>
  );
};

const TickDialog: React.FC<{ target: Target; classNames: string[]; startClass?: string; onClose: () => void }> = ({ target, classNames, startClass, onClose }) => {
  const { students, settings, run, busy } = usePulse();
  const jobs = jobsOf(useAuth().currentUser);
  const check = 'check' in target ? target.check : undefined;
  const sent = 'sent' in target ? target.sent : undefined;
  const fixed = check || sent?.assignment;
  const [pickedClass, setPickedClass] = useState(startClass && classNames.includes(startClass) ? startClass : classNames[0] || '');
  const className = fixed?.className || pickedClass;
  const mine = homeworkSubjects(jobs, className);
  const choices = mine === 'any' ? settings.subjects : mine;
  const [pickedSubject, setPickedSubject] = useState('');
  const subject = fixed?.subject || (choices.length === 1 ? choices[0] : choices.includes(pickedSubject) ? pickedSubject : '');
  const [title, setTitle] = useState('');
  const [marks, setMarks] = useState<Record<string, 'missed' | 'excused'>>(() => (check ? Object.fromEntries([...check.missed.map((id) => [id, 'missed']), ...check.excused.map((id) => [id, 'excused'])]) : {}));
  const [takers, setTakers] = useState(false);
  const [sure, setSure] = useState(false);

  const ids = check && new Set([...check.done, ...check.missed, ...check.excused]);
  const group = ids ? students.filter((s) => ids.has(s.id)).sort((a, b) => a.name.localeCompare(b.name)) : subject ? homeworkClass(students, className, subject, settings.subjectRules) : [];
  const inClass = students.filter((s) => s.className === className && s.isActive !== false).length;
  const which = (state: 'missed' | 'excused') => group.filter((s) => marks[s.id] === state).map((s) => s.id);
  const missed = which('missed');
  const excused = which('excused');
  const counted = group.length - excused.length;
  const set = (id: string, state?: 'missed' | 'excused') => setMarks(({ [id]: _, ...rest }) => (state ? { ...rest, [id]: state } : rest));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const what = check ? { id: check.id } : sent ? { assignmentId: sent.id } : { className, subject, title: title.trim() };
    if ((await run('checkHomework', { ...what, missed, excused })).ok) onClose();
  };
  const remove = async () => {
    if (!sure) return setSure(true);
    if (check && (await run('removeHomework', { id: check.id })).ok) onClose();
  };

  return (
    <>
      <FormDialog
        title={fixed ? `${subject} homework` : 'Tick homework'} subtitle={fixed ? `${className} · ${check?.title || sent?.title.replace(`${subject}: `, '')}` : 'Everyone is ticked. Untick those who did not do it.'} icon={ListChecks} size="lg" onClose={onClose} onSubmit={save}
        footer={<>
          <p className="min-w-0 flex-1 basis-28 text-sm font-bold text-slate-950" aria-live="polite">{group.length ? <>{counted - missed.length} of {counted} did it{excused.length > 0 && <span className="block text-xs font-medium text-slate-700">{excused.length} absent, not counted</span>}</> : 'Choose the subject'}</p>
          {check && <Btn type="button" tone="quiet" disabled={busy} onClick={remove}>{sure ? 'Yes, remove it' : 'Remove'}</Btn>}
          <Btn type="submit" disabled={busy || !group.length} className="min-h-[54px] px-7 text-base">{busy ? 'Saving…' : 'Save'}</Btn>
        </>}
      >
        {!fixed && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Class"><select value={className} onChange={(e) => { setPickedClass(e.target.value); setMarks({}); }} className={inputCls}>{classNames.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Subject"><select required value={subject} onChange={(e) => { setPickedSubject(e.target.value); setMarks({}); }} className={inputCls}>{choices.length !== 1 && <option value="">Choose…</option>}{choices.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <div className="sm:col-span-2"><Field label="What was the homework? (optional)"><input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Workbook page 24" className={inputCls} /></Field></div>
          </div>
        )}
        {fixed && <p className="text-sm font-medium text-slate-800">Everyone starts ticked. Untick those who did not do it.</p>}
        {subject && !group.length && <FormNote tone="warn">{inClass ? `No one in ${className} takes ${subject} yet.` : `${className} has no students yet.`}</FormNote>}
        {group.length > 0 && <ul className="grid gap-2 sm:grid-cols-2">{group.map((s) => <Row key={s.id} student={s} state={marks[s.id]} onToggle={() => set(s.id, marks[s.id] ? undefined : 'missed')} onExcuse={() => set(s.id, marks[s.id] === 'excused' ? undefined : 'excused')} />)}</ul>}
        {!check && subject && settings.subjects.includes(subject) && inClass > 0 && (
          <button type="button" onClick={() => setTakers(true)} className="min-h-[44px] text-left text-sm font-bold text-[#0040A0]">{group.length < inClass ? `${group.length} of ${inClass} students take ${subject}. Change the list` : `Does everyone in ${className} take ${subject}? Change the list`}</button>
        )}
        <FormNote icon={Scale}>Points come by themselves. A child who does all the week’s homework gets {HOMEWORK_WEEK_POINTS} points, and half of it gives half, whatever the number of subjects. No points are taken away.</FormNote>
      </FormDialog>
      {takers && <TakersDialog className={className} subject={subject} onClose={() => setTakers(false)} />}
    </>
  );
};

/** On "My classes": homework waiting to be ticked, and what was ticked lately. */
export const HomeworkPanel: React.FC<{ className?: string }> = ({ className: shown }) => {
  const { currentUser } = useAuth();
  const { messages, homework, activeTerm } = usePulse();
  const [target, setTarget] = useState<Target | null>(null);
  const [all, setAll] = useState(false);
  const jobs = jobsOf(currentUser);
  const classNames = myClassNames(currentUser).filter((c) => homeworkSubjects(jobs, c).length > 0);
  if (!activeTerm || !classNames.length) return null;

  const mine = (className: string, subject: string) => classNames.includes(className) && (!shown || className === shown) && mayCheckHomework(currentUser, className, subject);
  const done = homework.filter((h) => mine(h.className, h.subject));
  const ticked = new Set(homework.map((h) => h.assignmentId));
  const since = Date.now() - DAYS_TO_TICK * 86400000;
  const today = schoolDay();
  const waiting = messages.filter((m) => m.assignment && !ticked.has(m.id) && mine(m.assignment.className, m.assignment.subject) && Date.parse(m.sentAt) >= Math.max(since, Date.parse(activeTerm.startedAt)))
    .sort((a, b) => (a.assignment!.dueOn || a.sentAt).localeCompare(b.assignment!.dueOn || b.sentAt));
  const due = (d?: string) => (!d ? '' : d === today ? 'Due today' : d < today ? `Was due ${dayName(d)}` : `Due ${dayName(d)}`);
  const row = 'pick flex min-h-[64px] w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left';

  return (
    <section aria-label="Homework" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="tone-gold flex h-11 w-11 items-center justify-center rounded-lg"><BookOpenCheck className="h-6 w-6" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1 basis-40"><h2 className="text-lg font-bold text-slate-950">Homework</h2><p className="text-xs text-slate-700">{waiting.length ? `${waiting.length} waiting to be ticked` : 'Tick who did it. The points come by themselves.'}</p></div>
        <Btn onClick={() => setTarget({ blank: true })} className="min-h-[48px]"><ListChecks className="h-4 w-4" /> Tick homework</Btn>
      </div>
      {waiting.length > 0 && (
        <ul className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {waiting.map((m) => <li key={m.id}><button type="button" onClick={() => setTarget({ sent: m })} className={row}>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-slate-950">{m.title}</span><span className="block text-xs text-slate-700">{[m.assignment!.className, due(m.assignment!.dueOn) || `Sent ${dayName(m.sentAt)}`].join(' · ')}</span></span>
            <span className="shrink-0 rounded-full bg-[#0040A0] px-4 py-2 text-xs font-bold text-white">Tick</span>
          </button></li>)}
        </ul>
      )}
      {done.length > 0 && (
        <>
          <h3 className="mb-2 mt-5 text-sm font-bold text-slate-950">Ticked</h3>
          <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {done.slice(0, all ? undefined : 4).map((h) => <li key={h.id}><button type="button" onClick={() => setTarget({ check: h })} className={row}>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-slate-950">{h.subject}: {h.title}</span><span className="block text-xs text-slate-700">{h.className} · {dayName(h.at)}</span></span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-slate-950">{h.done.length} of {h.done.length + h.missed.length}</span><ChevronRight className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
            </button></li>)}
          </ul>
          {done.length > 4 && <button type="button" onClick={() => setAll(!all)} className="mt-1 min-h-[44px] text-sm font-bold text-[#0040A0]">{all ? 'Show fewer' : `Show all ${done.length}`}</button>}
        </>
      )}
      {target && <TickDialog target={target} classNames={classNames} startClass={shown} onClose={() => setTarget(null)} />}
    </section>
  );
};
