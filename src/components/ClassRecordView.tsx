import React, { useMemo, useState } from 'react';
import { BookOpenCheck, ChevronRight, HeartHandshake, NotebookPen, TrendingUp, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { awardsInTerm } from '../../shared/badges';
import { classBook, inPeriod, needsAWord, type ClassRow } from '../../shared/classbook';
import { attendanceWords } from '../../shared/register';
import { classTeacherClasses, jobsOf } from '../../shared/teaching';
import { EmptyState } from './ui/AppStates';
import { Btn } from './admin/ui';
import { FormDialog } from './ui/Form';
import { StatTile, ToneCard } from './ui/Kit';
import { AttendanceDays, HomeworkBar, PeriodSwitch, SubjectList, periodOf } from './SubjectRecord';

const cellLook = (r: { set: number; done: number }) => (r.done === r.set ? 'bg-emerald-100 text-emerald-950' : r.done * 2 > r.set ? 'bg-amber-100 text-amber-950' : 'bg-red-100 text-red-950');
const Cell: React.FC<{ r?: { set: number; done: number }; none: string }> = ({ r, none }) =>
  r?.set ? <span className={`inline-block min-w-[52px] rounded-md px-2 py-1.5 text-sm font-bold tabular-nums ${cellLook(r)}`}>{r.done}/{r.set}</span> : <span className="text-xs text-slate-600">{none}</span>;

/** The class teacher's page: every student against every subject, whoever teaches it. */
export const ClassRecordView: React.FC = () => {
  const { currentUser } = useAuth();
  const { students, activities, terms, settings, classTeam, logRecordView } = usePulse();
  const mine = classTeacherClasses(jobsOf(currentUser));
  const [picked, setPicked] = useState(mine[0] || '');
  const [time, setTime] = useState<'week' | 'term'>('week');
  const [open, setOpen] = useState<string | null>(null);
  const className = mine.includes(picked) ? picked : mine[0] || '';
  const termId = terms.find((t) => t.status === 'active')?.id;
  const book = useMemo(() => classBook(className, students, awardsInTerm(activities, termId), classTeam, settings.subjectRules, periodOf(time)), [className, students, activities, termId, classTeam, settings.subjectRules, time]);
  const { rows, subjects, quiet } = book;
  const all = rows.reduce((n, r) => ({ set: n.set + r.set, done: n.done + r.done }), { set: 0, done: 0 });
  const present = rows.reduce((n, r) => ({ set: n.set + r.attendance.days, done: n.done + r.attendance.days - r.attendance.absent }), { set: 0, done: 0 });
  const perfect = rows.filter((r) => r.set > 0 && r.done === r.set).length;
  const worry = rows.filter(needsAWord).sort((a, b) => a.done / a.set - b.done / b.set);
  const when = time === 'week' ? 'this week' : 'this term';
  const shown = rows.find((r) => r.student.id === open);
  const show = (r: ClassRow) => { setOpen(r.student.id); logRecordView('student', r.student.id, r.student.name); };

  return (
    <div className="space-y-6 sm:space-y-8">
      <ToneCard tone="ink" pulse label="Class record" className="p-5 sm:p-7">
        <h1 className="text-3xl sm:text-4xl font-extrabold">{className || 'Class record'}</h1>
        <p className="mt-1.5 text-sm font-medium text-blue-50">You are the class teacher. This is how your {rows.length === 1 ? 'student is' : `${rows.length} students are`} doing in every subject, whoever teaches it.</p>
        {mine.length > 1 && (
          <div role="group" aria-label="Choose a class" className="mt-5 flex flex-wrap gap-2">
            {mine.map((c) => <button key={c} type="button" aria-pressed={c === className} onClick={() => setPicked(c)} className={`min-h-[44px] rounded-full px-4 text-sm font-bold ${c === className ? 'bg-white text-slate-950' : 'bg-white/15 text-white hover:bg-white/25'}`}>{c}</button>)}
          </div>
        )}
      </ToneCard>

      <PeriodSwitch value={time} onChange={setTime} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile label="Homework done" value={all.set ? `${Math.round((all.done / all.set) * 100)}%` : '–'} hint={all.set ? `${all.done} of ${all.set} pieces ${when}` : `None ticked ${when}`} icon={<BookOpenCheck />} />
        <StatTile label="Did all their homework" value={perfect} hint={`${perfect === 1 ? 'student' : 'students'} ${when}`} icon={<Users />} tone="gold" />
        <StatTile label="May need a word" value={worry.length} hint="Half or less of the homework done" icon={<HeartHandshake />} tone="red" />
        <StatTile label="Points earned" value={rows.reduce((n, r) => n + r.points, 0)} hint={`From all teachers ${when}`} icon={<TrendingUp />} tone="ink" />
      </div>

      {worry.length > 0 && (
        <section aria-label="Students who may need a word" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-lg font-bold text-slate-950">May need a word</h2>
          <ul className="mt-2 divide-y divide-slate-200">
            {worry.map((r) => (
              <li key={r.student.id}>
                <button type="button" onClick={() => show(r)} className="flex min-h-[60px] w-full items-center gap-3 py-3 text-left">
                  <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-slate-950">{r.student.name}</span><span className="block text-xs text-slate-700">{r.done} of {r.set} done. Not done: {r.records.filter((x) => x.done < x.set).map((x) => x.subject).join(', ')}</span></span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Homework by student and subject" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-lg font-bold text-slate-950">Attendance and homework, student by student</h2>
        <p className="mt-0.5 text-sm text-slate-700">Homework done, out of what was given {when}. Tap a student to see everything.</p>
        {!rows.length ? <div className="mt-4"><EmptyState icon={<Users className="h-6 w-6" />} title="No students in this class yet" description="The school office adds students to a class." /></div> : (
          <>
            <ul className="mt-3 divide-y divide-slate-200 lg:hidden">
              {rows.map((r) => (
                <li key={r.student.id}>
                  <button type="button" onClick={() => show(r)} className="flex min-h-[64px] w-full items-center gap-3 py-3 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3"><span className="truncate text-sm font-bold text-slate-950">{r.student.name}</span><span className="shrink-0 text-sm font-bold tabular-nums text-slate-950">{r.set ? `${r.done} of ${r.set}` : 'None yet'}</span></span>
                      {r.set > 0 && <span className="mt-1.5 block"><HomeworkBar set={r.set} done={r.done} /></span>}
                      <span className="mt-1.5 block text-xs text-slate-700">{r.attendance.days > 0 && `${attendanceWords(r.attendance)} · `}{r.points} {r.points === 1 ? 'point' : 'points'} {when}</span>
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-4 hidden overflow-x-auto lg:block">
              <table className="w-full border-separate border-spacing-0 text-left">
                <thead>
                  <tr className="align-bottom text-xs font-bold text-slate-800">
                    <th scope="col" className="sticky left-0 z-10 min-w-[180px] border-b border-slate-300 bg-white py-2 pr-3">Student</th>
                    <th scope="col" className="border-b border-slate-300 px-2 py-2 text-center">Days in school</th>
                    <th scope="col" className="border-b border-slate-300 px-2 py-2 text-center">All homework</th>
                    {subjects.map((s) => <th key={s.subject} scope="col" title={s.teachers.join(', ')} className="min-w-[92px] border-b border-slate-300 px-2 py-2 text-center">{s.subject}</th>)}
                    <th scope="col" className="border-b border-slate-300 px-2 py-2 text-right">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.student.id} className="group">
                      <th scope="row" className="sticky left-0 z-10 border-b border-slate-200 bg-white pr-3 group-hover:bg-slate-50"><button type="button" onClick={() => show(r)} className="min-h-[48px] w-full text-left text-sm font-bold text-slate-950 underline-offset-4 hover:underline">{r.student.name}</button></th>
                      <td className="border-b border-slate-200 px-2 py-1.5 text-center group-hover:bg-slate-50"><Cell r={{ set: r.attendance.days, done: r.attendance.days - r.attendance.absent }} none="–" />{r.attendance.late > 0 && <span className="block text-xs text-slate-700">late {r.attendance.late}</span>}</td>
                      <td className="border-b border-slate-200 px-2 text-center group-hover:bg-slate-50"><Cell r={r} none="None yet" /></td>
                      {subjects.map((s) => { const x = r.records.find((y) => y.subject === s.subject); return <td key={s.subject} className="border-b border-slate-200 px-2 text-center group-hover:bg-slate-50"><Cell r={x} none={x?.absent ? 'Absent' : x ? '–' : 'Not taking'} /></td>; })}
                      <td className="border-b border-slate-200 px-2 text-right text-sm font-bold tabular-nums text-slate-950 group-hover:bg-slate-50">{r.points}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="text-sm">
                    <th scope="row" className="sticky left-0 z-10 bg-white py-3 pr-3 font-bold text-slate-950">Whole class</th>
                    <td className="px-2 text-center font-bold tabular-nums">{present.set ? `${Math.round((present.done / present.set) * 100)}%` : '–'}</td>
                    <td className="px-2 text-center font-bold tabular-nums">{all.set ? `${Math.round((all.done / all.set) * 100)}%` : '–'}</td>
                    {subjects.map((s) => <td key={s.subject} className="px-2 text-center font-bold tabular-nums">{s.set ? `${Math.round((s.done / s.set) * 100)}%` : '–'}</td>)}
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </section>

      {quiet.length > 0 && (
        <section aria-label="Subjects with no homework ticked" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-lg font-bold text-slate-950">No homework ticked {when}</h2>
          <p className="mt-0.5 text-sm text-slate-700">There may have been none, or the teacher has not ticked it yet.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{quiet.map((q) => <li key={q.subject} className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm"><span className="block font-bold text-slate-950">{q.subject}</span><span className="block text-xs text-slate-700">{q.teachers.join(', ')}</span></li>)}</ul>
        </section>
      )}

      {shown && (
        <FormDialog title={shown.student.name} subtitle={`${className}, ${when}: ${shown.set ? `${shown.done} of ${shown.set} pieces of homework done` : 'no homework counted yet'}`} icon={NotebookPen} size="lg" onClose={() => setOpen(null)} footer={<Btn type="button" onClick={() => setOpen(null)}>Close</Btn>}>
          <AttendanceDays awards={inPeriod(activities.filter((a) => a.studentId === shown.student.id && a.termId === termId), periodOf(time))} />
          {shown.records.length ? <SubjectList records={shown.records} /> : <p className="text-sm text-slate-800">Nothing has been recorded in any subject {when}.</p>}
        </FormDialog>
      )}
    </div>
  );
};
