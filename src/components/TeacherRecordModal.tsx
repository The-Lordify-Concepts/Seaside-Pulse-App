import React, { useEffect, useState } from 'react';
import { Award, BookOpen, Check, PartyPopper, Search, ShieldCheck, User, Users, UsersRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import type { CategoryId, Student } from '../types/pulse';
import { alsoTeaches, getPermittedStudentsForAwarding, isAdmin, myClassNames } from '../utils/permissions';
import { isSubjectOnly, jobsOf, subjectsIn } from '../../shared/teaching';
import { HOMEWORK_EXTRA_POINTS, isMyStudent } from '../../shared/homework';
import { sectionOfClass } from '../../shared/school';
import { Btn, Field, inputCls } from './admin/ui';
import { CategoryPicker, FormDialog, FormNote, PointsPicker, Segmented } from './ui/Form';
import { Confetti } from './ui/Kit';
import { PersonAvatar } from './ui/Visuals';

interface TeacherRecordModalProps {
  isOpen: boolean;
  onClose: () => void;
  preselectedStudentId?: string;
}

type Who = 'student' | 'class' | 'parent';

/** Ideas for the title, one tap away. The school's own examples come first when it has some. */
const IDEAS: Record<CategoryId, string[]> = {
  attendance_punctuality: ['Early all week', 'Full attendance this week', 'Ready to learn on time'],
  assignments: ['Excellent homework', 'Very neat work', 'Great improvement'],
  projects: ['Excellent project', 'Confident presentation', 'Great teamwork'],
  behaviour_character: ['Helped a classmate', 'Showed respect', 'Good leadership'],
  participation: ['Answered well in class', 'Active in a club', 'Joined in with energy'],
  pta_meetings: ['Attended Open Day'],
  event_attendance: ['Attended a school event'],
  communication: ['Replied to the school promptly'],
  volunteering: ['Helped at a school event', 'Gave time to the school']
};

const SHOWN = 40;

const StudentList: React.FC<{ students: Student[]; chosen: string[]; many?: boolean; onPick: (id: string) => void }> = ({ students, chosen, many, onPick }) => {
  const [q, setQ] = useState('');
  const found = students.filter((s) => `${s.name} ${s.className}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="form-track rounded-xl p-2.5">
      {students.length > 6 && (
        <div className="relative mb-2.5">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600" aria-hidden="true" />
          <input type="search" aria-label="Find a student" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} placeholder="Find a student" className={`${inputCls} pl-11`} />
        </div>
      )}
      <div role="group" aria-label="Students" className="grid max-h-60 gap-2 overflow-y-auto p-1 sm:grid-cols-2">
        {found.slice(0, SHOWN).map((s) => {
          const on = chosen.includes(s.id);
          return (
            <button key={s.id} type="button" aria-pressed={on} onClick={() => onPick(s.id)} className={`pick flex min-h-[60px] items-center gap-3 rounded-lg px-3 py-2 text-left ${on ? 'pick-on' : ''}`}>
              <PersonAvatar name={s.name} avatarKey={`student:${s.id}`} size="sm" role="student" />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-slate-950">{s.name}</span><span className="block text-xs text-slate-600">{s.className}</span></span>
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center border-2 ${many ? 'rounded-md' : 'rounded-full'} ${on ? 'tick border-[#0040A0] bg-[#0040A0] text-white' : 'border-slate-400 bg-white'}`}>{on && <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />}</span>
            </button>
          );
        })}
      </div>
      {found.length === 0 && <p className="p-3 text-center text-xs text-slate-700">No student with that name.</p>}
      {found.length > SHOWN && <p className="px-3 pt-2 text-center text-xs text-slate-700">Showing {SHOWN} of {found.length}. Type a name to find the others.</p>}
    </div>
  );
};

const AwardForm: React.FC<Omit<TeacherRecordModalProps, 'isOpen'>> = ({ onClose, preselectedStudentId }) => {
  const { currentUser } = useAuth();
  const { families, students, categoryRules, awardPoints, batchAwardPoints, classes, settings, busy } = usePulse();
  const [who, setWho] = useState<Who>('student');
  const [studentId, setStudentId] = useState(preselectedStudentId || '');
  const [group, setGroup] = useState<string[]>([]);
  const [familyId, setFamilyId] = useState('');
  const [categoryId, setCategoryId] = useState<CategoryId>('attendance_punctuality');
  const [allKinds, setAllKinds] = useState(false);
  const [title, setTitle] = useState('');
  const [pickedSubject, setPickedSubject] = useState('');
  const [note, setNote] = useState('');
  const [points, setPoints] = useState(10);
  const [sent, setSent] = useState<{ points: number; to: string } | null>(null);
  useEffect(() => { if (preselectedStudentId) { setWho('student'); setStudentId(preselectedStudentId); } }, [preselectedStudentId]);

  const permitted = getPermittedStudentsForAwarding(currentUser, students).filter((s) => s.isActive !== false && (isAdmin(currentUser) || currentUser?.role === 'section_admin' || isMyStudent(currentUser, s, settings.subjectRules)));
  const classNames = (currentUser?.role === 'teacher' || (currentUser?.role === 'executive' && alsoTeaches(currentUser)) ? myClassNames(currentUser) : classes.filter((c) => !c.isArchived).map((c) => c.name)).filter((c) => permitted.some((s) => s.className === c));
  const student = permitted.find((s) => s.id === studentId);
  const family = families.find((f) => f.id === familyId);
  const wanted = who === 'parent' ? 'parent' : 'student';
  // the classes this award is for, and what I teach there
  const jobs = jobsOf(currentUser);
  const chosenClasses = who === 'student' ? (student ? [student.className] : []) : who === 'class' ? [...new Set(permitted.filter((s) => group.includes(s.id)).map((s) => s.className))] : [];
  const runs = (c: string) => isAdmin(currentUser) || (currentUser?.role === 'section_admin' && sectionOfClass(classes.find((k) => k.name === c) || { name: c }) === currentUser.linkedEntities.section);
  // the class teacher keeps the register, so a subject teacher does not see it
  const noRegister = chosenClasses.length ? chosenClasses.some((c) => !runs(c) && isSubjectOnly(jobs, c)) : who !== 'parent' && classNames.length > 0 && classNames.every((c) => !runs(c) && isSubjectOnly(jobs, c));
  const rules = categoryRules.filter((r) => (allKinds || r.type === wanted) && !(noRegister && r.id === 'attendance_punctuality'));
  const rule = rules.find((r) => r.id === categoryId) || (noRegister ? rules.find((r) => r.id === 'participation') : undefined) || rules[0];
  const mySubjects = rule?.id === 'attendance_punctuality' || !chosenClasses.length ? [] : subjectsIn(jobs, chosenClasses[0]).filter((s) => chosenClasses.every((c) => subjectsIn(jobs, c).includes(s)));
  const subject = mySubjects.includes(pickedSubject) ? pickedSubject : mySubjects.length === 1 && chosenClasses.every((c) => isSubjectOnly(jobs, c)) ? mySubjects[0] : undefined;

  const change = (next: Who) => {
    setWho(next);
    setAllKinds(false);
    const type = next === 'parent' ? 'parent' : 'student';
    if (rule?.type !== type) setCategoryId(categoryRules.find((r) => r.type === type)?.id || categoryId);
  };
  const toggle = (id: string) => setGroup((g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]));
  const toggleClass = (name: string) => {
    const ids = permitted.filter((s) => s.className === name).map((s) => s.id);
    setGroup((g) => (ids.every((id) => g.includes(id)) ? g.filter((id) => !ids.includes(id)) : [...new Set([...g, ...ids])]));
  };
  const fill = (idea: string) => {
    const pts = idea.match(/\(\+(\d+)\s*pts\)/);
    setTitle(idea.replace(/\s*\(\+\d+\s*pts\)/, ''));
    if (pts) setPoints(Number(pts[1]));
  };

  const to = who === 'student' ? student?.name : who === 'parent' ? family?.displayTitle : group.length ? `${group.length} ${group.length === 1 ? 'student' : 'students'}` : undefined;
  const missing = !to ? (who === 'student' ? 'Choose a student' : who === 'class' ? 'Choose the students' : 'Choose a family') : !(points >= 1 && points <= 50) ? 'Choose from 1 to 50 points' : '';
  const cap = rule?.maxPointsPerEntry;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing || !rule || !to) return;
    const award = { subject, categoryId: rule.id, title: title.trim(), points, description: note.trim() || (who === 'class' ? 'Classroom group recognition.' : 'Verified school-approved activity.') };
    const r = who === 'class'
      ? await batchAwardPoints({ ...award, studentIds: group })
      : await awardPoints({ ...award, familyId: who === 'student' ? student!.familyId : familyId, studentId: who === 'student' ? studentId : undefined, timeframe: 'weekly' });
    if (!r.ok) return;
    const done = (r.data as { done?: number } | undefined)?.done;
    setSent({ points, to: who === 'class' && done ? `${done} ${done === 1 ? 'student' : 'students'}` : to });
  };

  if (sent) return (
    <FormDialog title="Points given" icon={PartyPopper} tone="gold" size="sm" onClose={onClose} footer={<><Btn tone="quiet" onClick={() => { setSent(null); setStudentId(''); setGroup([]); setFamilyId(''); setTitle(''); setNote(''); }}>Award again</Btn><Btn onClick={onClose}>Done</Btn></>}>
      <div className="relative py-6 text-center" role="status">
        <Confetti />
        <div className="pop-in text-6xl font-extrabold tabular-nums text-[#0040A0]">+{sent.points}</div>
        <p className="mt-2 text-lg font-bold text-slate-950">{sent.to}</p>
        {who === 'class' && <p className="text-sm text-slate-600">{sent.points} points each</p>}
      </div>
    </FormDialog>
  );

  const nobody = who !== 'parent' && permitted.length === 0;
  return (
    <FormDialog
      title="Award points" subtitle="Celebrate something good today" icon={Award} size="lg" onClose={onClose} onSubmit={submit}
      footer={<>
        <div className="min-w-0 flex-1 basis-28 text-sm" aria-live="polite">
          {missing ? <span className="font-semibold text-slate-700">{missing}</span> : <><span className="block truncate font-bold text-slate-950">{to}</span><span className="block truncate text-xs text-slate-600">{rule?.name}</span></>}
        </div>
        <Btn type="submit" disabled={busy || !!missing} className="min-h-[54px] px-7 text-base">{busy ? 'Saving…' : `Give ${points || 0} ${points === 1 ? 'point' : 'points'}${who === 'class' ? ' each' : ''}`}</Btn>
      </>}
    >
      <Segmented label="Who earned it?" value={who} onChange={change} options={[{ id: 'student', label: 'Student', icon: User }, { id: 'class', label: 'Group', icon: Users }, { id: 'parent', label: 'Parent', icon: UsersRound }]} />

      {nobody ? <FormNote tone="warn" icon={Users}>{currentUser?.role === 'teacher' ? 'You have no students yet. Please ask the school office to give you a class.' : 'There are no students yet. Add them under Admin, People.'}</FormNote>
        : who === 'student' ? (
          student ? (
            <div className="pick pick-on flex items-center gap-3 rounded-xl p-3">
              <PersonAvatar name={student.name} avatarKey={`student:${student.id}`} size="md" role="student" />
              <span className="min-w-0 flex-1"><span className="block truncate text-base font-bold text-slate-950">{student.name}</span><span className="block text-xs text-slate-700">{student.className} · {families.find((f) => f.id === student.familyId)?.displayTitle}</span></span>
              <Btn type="button" tone="quiet" className="bg-white" onClick={() => setStudentId('')}>Change</Btn>
            </div>
          ) : <StudentList students={permitted} chosen={[]} onPick={setStudentId} />
        ) : who === 'class' ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-2">
              {classNames.map((c) => { const ids = permitted.filter((s) => s.className === c); const on = ids.every((s) => group.includes(s.id)); return <button key={c} type="button" aria-pressed={on} onClick={() => toggleClass(c)} className={`min-h-[42px] rounded-full px-4 text-sm font-bold ${on ? 'tone-blue text-white' : 'border border-slate-200 bg-white text-slate-800'}`}>All of {c}</button>; })}
              {group.length > 0 && <button type="button" onClick={() => setGroup([])} className="min-h-[42px] px-3 text-sm font-bold text-[#0040A0]">Clear</button>}
            </div>
            <StudentList many students={permitted} chosen={group} onPick={toggle} />
          </div>
        ) : (
          <Field label="Which family?"><select required value={familyId} onChange={(e) => setFamilyId(e.target.value)} className={inputCls}><option value="">Choose…</option>{families.map((f) => <option key={f.id} value={f.id}>{f.displayTitle}{f.parentNames ? ` (${f.parentNames})` : ''}</option>)}</select></Field>
        )}

      <div>
        <h3 className="mb-2 text-sm font-bold text-slate-900">What is it for?</h3>
        <CategoryPicker rules={rules} value={rule?.id || categoryId} onChange={setCategoryId} />
        {!allKinds && <button type="button" onClick={() => setAllKinds(true)} className="mt-1 min-h-[44px] text-sm font-bold text-[#0040A0]">{wanted === 'parent' ? 'Show student activities too' : 'Show parent activities too'}</button>}
      </div>

      {rule?.id === 'assignments' && who !== 'parent' && <FormNote icon={BookOpen}>This is extra praise, up to {HOMEWORK_EXTRA_POINTS} points a week for each child from all teachers together. Homework that was simply done is ticked under My Classes.</FormNote>}

      {mySubjects.length > 0 && (
        <Field label={`Subject${mySubjects.some((_, i) => i > 0) || !subject ? ' (optional)' : ''}`} hint="The family sees which subject it was for.">
          <select value={subject || ''} onChange={(e) => setPickedSubject(e.target.value)} className={inputCls}>
            {!(mySubjects.length === 1 && subject && !pickedSubject) && <option value="">Not for a subject</option>}
            {mySubjects.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
      )}

      <PointsPicker label={who === 'class' ? 'Points for each student' : 'Points'} value={points} onChange={setPoints} hint={cap ? (points > cap ? `This is more than the usual ${cap} for ${rule?.name}. An administrator may look at it.` : `Up to ${cap} is usual for ${rule?.name}.`) : undefined} />

      <div>
        <Field label="What did they do?"><input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Early all week" className={inputCls} /></Field>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {(rule?.examples?.length && rule.id !== 'assignments' ? rule.examples : IDEAS[rule?.id || categoryId] || []).map((idea) => <button key={idea} type="button" onClick={() => fill(idea)} className="min-h-[42px] rounded-full border border-slate-200 bg-white px-4 text-left text-xs font-bold text-slate-800">{idea}</button>)}
        </div>
      </div>
      <Field label="Note for the family (optional)"><textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="She was ready before 8:35 every morning." className={inputCls} /></Field>
      <FormNote icon={ShieldCheck}>Your name and the time are saved with every award. Very large awards go to an administrator to check.</FormNote>
    </FormDialog>
  );
};

export const TeacherRecordModal: React.FC<TeacherRecordModalProps> = ({ isOpen, ...rest }) => (isOpen ? <AwardForm {...rest} /> : null);
