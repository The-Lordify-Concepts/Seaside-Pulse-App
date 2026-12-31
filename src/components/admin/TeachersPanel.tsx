import React, { useState } from 'react';
import { BookOpen, GraduationCap, Plus, Trash2, UserCog, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePulse, type RunResult } from '../../context/PulseContext';
import type { Department, SubjectRule, Teacher, TeachingJob, UserAccount } from '../../types/pulse';
import { SECTIONS, sectionOfClass } from '../../../shared/school';
import { classTeacherClasses, jobLines, shortClasses, unsortedClasses, type Jobs } from '../../../shared/teaching';
import { DEPARTMENTS } from '../../../shared/homework';
import { isLeader, roleTitle } from '../../utils/permissions';
import { useMessagingAvailable } from '../../lib/capabilities';
import { EmptyState } from '../ui/AppStates';
import { EditableAvatar } from '../PhotoDialog';
import { FormCard, FormDialog, FormNote, Segmented } from '../ui/Form';
import { PhoneEditor } from './PhoneEditor';
import { Btn, Card, Field, inputCls } from './ui';

interface Draft { own: string[]; subjects: { subject: string; classes: string[] }[]; others: string[] }

const draftOf = (j: Jobs): Draft => {
  const bySubject = new Map<string, string[]>();
  (j.teaching || []).forEach((t) => bySubject.set(t.subject, [...(bySubject.get(t.subject) || []), t.className]));
  return { own: classTeacherClasses(j), subjects: [...bySubject].map(([subject, classes]) => ({ subject, classes })), others: unsortedClasses(j) };
};
const jobsFrom = (d: Draft) => {
  const teaching: TeachingJob[] = d.subjects.flatMap((s) => (s.subject ? s.classes.map((className) => ({ subject: s.subject, className })) : []));
  return { classTeacherOf: d.own, teaching, otherClasses: d.others.filter((c) => !d.own.includes(c) && !teaching.some((t) => t.className === c)) };
};
/** What still has to be filled in before this can be saved. */
const unfinished = (d: Draft): string => {
  const row = d.subjects.find((s) => !s.subject || !s.classes.length);
  return !row ? '' : row.subject ? `Choose the classes for ${row.subject}` : 'Choose the subject';
};

/** The classes this person may give out: the whole school, or the head's own section. */
const useOwnClasses = () => {
  const { currentUser } = useAuth();
  const { classes } = usePulse();
  const mine = currentUser?.role === 'section_admin' ? currentUser.linkedEntities.section : undefined;
  return classes.filter((c) => !c.isArchived && (!mine || sectionOfClass(c) === mine));
};

const ClassChips: React.FC<{ label: string; value: string[]; onChange: (next: string[]) => void; all?: boolean }> = ({ label, value, onChange, all }) => {
  const classes = useOwnClasses();
  const groups = [...SECTIONS, undefined].map((s) => ({ name: s || 'Other classes', list: classes.filter((c) => (s ? sectionOfClass(c) === s : !SECTIONS.some((x) => x === sectionOfClass(c)))).map((c) => c.name) })).filter((g) => g.list.length);
  return (
    <div role="group" aria-label={label} className="space-y-3">
      {groups.map((g) => {
        const full = g.list.every((c) => value.includes(c));
        return (
          <div key={g.name}>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">{g.name}</span>
              {all && <button type="button" onClick={() => onChange(full ? value.filter((c) => !g.list.includes(c)) : [...new Set([...value, ...g.list])])} className="min-h-[36px] px-2 text-xs font-bold text-[#0040A0]">{full ? 'Clear' : 'Choose all'}</button>}
            </div>
            <div className="flex flex-wrap gap-2">
              {g.list.map((c) => {
                const on = value.includes(c);
                return <button key={c} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== c) : [...value, c])} className={`min-h-[44px] rounded-full px-4 text-sm font-bold ${on ? 'tone-blue text-white' : 'border border-slate-200 bg-white text-slate-800'}`}>{c}</button>;
              })}
            </div>
          </div>
        );
      })}
      {groups.length === 0 && <p className="text-xs text-slate-600">There are no classes yet. Create them under Classes and terms.</p>}
    </div>
  );
};

const JobsEditor: React.FC<{ draft: Draft; onChange: (d: Draft) => void }> = ({ draft, onChange }) => {
  const { settings } = usePulse();
  const left = jobsFrom(draft).otherClasses;
  const setRow = (i: number, patch: Partial<Draft['subjects'][number]>) => onChange({ ...draft, subjects: draft.subjects.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  return (
    <div className="space-y-5">
      {left.length > 0 && (
        <FormNote tone="warn" icon={UserCog}>
          Given earlier without saying why: <strong>{shortClasses(left)}</strong>. Choose below if this person is the class teacher there or teaches a subject there.
          <button type="button" onClick={() => onChange({ ...draft, others: [] })} className="ml-1 min-h-[32px] font-bold underline">Take {left.length === 1 ? 'it' : 'them'} away</button>
        </FormNote>
      )}
      <section className="space-y-2.5">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-950"><GraduationCap className="h-4 w-4 text-[#0040A0]" aria-hidden="true" /> Class teacher of</h3>
        <p className="text-xs text-slate-600">Keeps the register and looks after the whole class. Leave this empty for someone who only teaches subjects.</p>
        <ClassChips label="Class teacher of" value={draft.own} onChange={(own) => onChange({ ...draft, own })} />
      </section>
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-950"><BookOpen className="h-4 w-4 text-[#0040A0]" aria-hidden="true" /> Subjects they teach</h3>
        {draft.subjects.map((s, i) => (
          <div key={i} className="form-track space-y-3 rounded-xl p-3.5">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1"><Field label={`Subject ${i + 1}`}>
                <select value={s.subject} onChange={(e) => setRow(i, { subject: e.target.value })} className={inputCls}>
                  <option value="">Choose…</option>
                  {settings.subjects.filter((x) => x === s.subject || !draft.subjects.some((o) => o.subject === x)).map((x) => <option key={x}>{x}</option>)}
                </select>
              </Field></div>
              <Btn type="button" tone="quiet" className="min-h-[52px] bg-white px-4" aria-label={`Remove ${s.subject || 'this subject'}`} onClick={() => onChange({ ...draft, subjects: draft.subjects.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></Btn>
            </div>
            <ClassChips all label={`Classes for ${s.subject || `subject ${i + 1}`}`} value={s.classes} onChange={(classes) => setRow(i, { classes })} />
          </div>
        ))}
        <Btn type="button" tone="quiet" className="bg-white" onClick={() => onChange({ ...draft, subjects: [...draft.subjects, { subject: '', classes: [] }] })}><Plus className="h-4 w-4" /> Add a subject</Btn>
      </section>
    </div>
  );
};

const JobsDialog: React.FC<{ name: string; ids: { teacherId?: string; userId?: string }; jobs: Jobs; onClose: () => void }> = ({ name, ids, jobs, onClose }) => {
  const { run, busy } = usePulse();
  const [draft, setDraft] = useState(() => draftOf(jobs));
  const missing = unfinished(draft);
  const lines = jobLines({ ...jobsFrom(draft), assignedClasses: [...draft.own, ...draft.subjects.flatMap((s) => s.classes), ...draft.others] });
  return (
    <FormDialog
      title={name} subtitle="What this person does at school" icon={UserCog} size="lg" onClose={onClose}
      onSubmit={async (e) => { e.preventDefault(); if (missing) return; const r = await run('setTeaching', { ...ids, ...jobsFrom(draft) }); if (r.ok) onClose(); }}
      footer={<>
        <p className="min-w-0 flex-1 basis-40 text-xs text-slate-700" aria-live="polite">{missing || lines.join(' · ') || 'No classes'}</p>
        <Btn type="submit" disabled={busy || !!missing} className="min-h-[54px] px-7 text-base">{busy ? 'Saving…' : 'Save'}</Btn>
      </>}
    >
      <JobsEditor draft={draft} onChange={setDraft} />
    </FormDialog>
  );
};

/** Who takes the subject. The lists of students under its teachers follow from this. */
const WhoTakes: React.FC<{ subject: string }> = ({ subject }) => {
  const { settings, run, busy } = usePulse();
  const rule = settings.subjectRules[subject];
  const kind = !rule ? 'everyone' : rule === 'chosen' ? 'chosen' : 'departments';
  const picked: Department[] = Array.isArray(rule) ? rule : [];
  const set = (next: 'everyone' | SubjectRule) => run('setSubjectRule', { subject, rule: next });
  return (
    <div className="mt-4 space-y-3">
      <h3 className="text-sm font-bold text-slate-900">Who takes {subject}?</h3>
      <Segmented label={`Who takes ${subject}?`} value={kind} onChange={(k) => { if (k !== kind) set(k === 'departments' ? [...DEPARTMENTS] : k); }}
        options={[{ id: 'everyone', label: 'Everyone', disabled: busy }, { id: 'departments', label: 'By department', disabled: busy }, { id: 'chosen', label: 'Chosen students', disabled: busy }]} />
      {kind === 'departments' && <div className="flex flex-wrap gap-2">{DEPARTMENTS.map((d) => { const on = picked.includes(d); return <button key={d} type="button" aria-pressed={on} disabled={busy || (on && picked.length === 1)} onClick={() => set(on ? picked.filter((x) => x !== d) : [...picked, d])} className={`min-h-[44px] rounded-full px-5 text-sm font-bold ${on ? 'tone-blue text-white' : 'border border-slate-300 bg-white text-slate-800'}`}>{d}</button>; })}</div>}
      <p className="text-xs text-slate-700">{kind === 'everyone' ? 'Every student in the class appears under the teacher.' : kind === 'chosen' ? 'Nobody appears until the teacher or the office picks the students, under Tick homework. Good for Igbo and Yoruba.' : 'From Year 10, the students of these departments appear under the teacher. In junior classes everyone does.'}</p>
    </div>
  );
};

const SubjectsCard: React.FC = () => {
  const { settings, teachers, run, busy } = usePulse();
  const [next, setNext] = useState('');
  const [open, setOpen] = useState('');
  const [name, setName] = useState('');
  const count = (s: string) => teachers.filter((t) => t.teaching?.some((x) => x.subject === s)).length;
  return (
    <Card title={`Subjects (${settings.subjects.length})`} subtitle="The subjects teachers can be given. Tap one to say who takes it, correct its name or remove it.">
      <form className="mb-4 flex flex-wrap items-end gap-3" onSubmit={async (e) => { e.preventDefault(); const r = await run('editSubjects', { add: next }); if (r.ok) setNext(''); }}>
        <div className="min-w-0 flex-1 basis-56"><Field label="Add a subject"><input required maxLength={60} value={next} onChange={(e) => setNext(e.target.value)} placeholder="Phonics" className={inputCls} /></Field></div>
        <Btn type="submit" disabled={busy || !next.trim()}><Plus className="h-4 w-4" /> Add</Btn>
      </form>
      <div className="flex flex-wrap gap-2">
        {settings.subjects.map((s) => <button key={s} type="button" aria-expanded={open === s} onClick={() => { setOpen(open === s ? '' : s); setName(s); }} className={`min-h-[44px] rounded-full border px-4 text-sm font-semibold ${open === s ? 'border-[#0040A0] text-[#0040A0]' : 'border-slate-200 text-slate-800'}`}>{s}{count(s) > 0 && <span className="ml-1.5 text-xs font-normal text-slate-600">{count(s)} {count(s) === 1 ? 'teacher' : 'teachers'}</span>}</button>)}
      </div>
      {open && settings.subjects.includes(open) && <WhoTakes key={open} subject={open} />}
      {open && (
        <form className="form-track mt-4 flex flex-wrap items-end gap-2 rounded-xl p-3.5" onSubmit={async (e) => { e.preventDefault(); const r = await run('editSubjects', { rename: { from: open, to: name } }); if (r.ok) setOpen(''); }}>
          <div className="min-w-0 flex-1 basis-56"><Field label={`New name for ${open}`}><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field></div>
          <Btn type="submit" disabled={busy || !name.trim() || name.trim() === open}>Save name</Btn>
          <Btn type="button" tone="danger" disabled={busy} onClick={async () => { if (window.confirm(`Remove ${open} from the list of subjects?`)) { const r = await run('editSubjects', { remove: open }); if (r.ok) setOpen(''); } }}><Trash2 className="h-4 w-4" /> Remove</Btn>
          <Btn type="button" tone="quiet" className="bg-white" onClick={() => setOpen('')}><X className="h-4 w-4" /> Close</Btn>
        </form>
      )}
    </Card>
  );
};

/** People, Teachers: who is the class teacher where, and who teaches which subject to whom. */
export const TeachersPanel: React.FC<{ onCredentials: (r: RunResult) => void; match: (...v: (string | undefined)[]) => boolean }> = ({ onCredentials, match }) => {
  const { currentUser } = useAuth();
  const full = currentUser?.role === 'admin';
  const { teachers, accounts, run, busy } = usePulse();
  const messagingOn = useMessagingAvailable();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [draft, setDraft] = useState<Draft>(draftOf({}));
  const [editing, setEditing] = useState<{ name: string; ids: { teacherId?: string; userId?: string }; jobs: Jobs } | null>(null);

  const missing = unfinished(draft);
  const chosen = jobsFrom(draft);
  const some = chosen.classTeacherOf.length + chosen.teaching.length > 0;
  const leaders = accounts.filter((a) => isLeader(a as UserAccount) && a.isActive && !teachers.some((t) => t.leaderUserId === a.id));
  const postOf = (t: Teacher) => { const a = accounts.find((x) => x.id === t.leaderUserId); return a ? roleTitle(a as UserAccount) : t.leaderUserId ? 'School leader' : ''; };

  return (
    <>
      <FormCard icon={UserCog} title="Add a teacher" subtitle="A sign-in is created with a one-time temporary password.">
        <form className="space-y-5" onSubmit={async (e) => {
          e.preventDefault();
          if (missing) return;
          const r = await run('addTeacher', { name, email, classTeacherOf: chosen.classTeacherOf, teaching: chosen.teaching });
          if (r.credentials?.length) onCredentials(r);
          if (r.ok) { setName(''); setEmail(''); setDraft(draftOf({})); }
        }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
            <Field label="Email"><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></Field>
          </div>
          {name.trim() && <JobsEditor draft={draft} onChange={setDraft} />}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <p className="min-w-0 flex-1 basis-40 text-xs text-slate-700" aria-live="polite">{!name.trim() ? 'Type the name, then choose their classes and subjects.' : missing || jobLines(chosen).join(' · ') || (full ? 'No classes yet. You can add them later.' : 'Choose at least one class.')}</p>
            <Btn type="submit" disabled={busy || !name.trim() || !email.trim() || !!missing || (!full && !some)}><Plus className="h-4 w-4" /> Add teacher</Btn>
          </div>
        </form>
      </FormCard>

      <Card title="Who teaches what" subtitle="A teacher can award points and set homework only for the students they teach. One person can be a class teacher and teach several subjects with the same login.">
        {full && leaders.length > 0 && (
          <div className="form-track mb-4 rounded-xl p-3.5">
            <Field label="Does a school leader also teach?" hint="They keep their position and get their classes on the same login.">
              <select value="" onChange={(e) => { const a = leaders.find((x) => x.id === e.target.value); if (a) setEditing({ name: a.name, ids: { userId: a.id }, jobs: {} }); }} className={inputCls}>
                <option value="">Choose a leader…</option>
                {leaders.map((a) => <option key={a.id} value={a.id}>{a.name} ({roleTitle(a as UserAccount)})</option>)}
              </select>
            </Field>
          </div>
        )}
        {teachers.length === 0 ? <EmptyState icon={<UserCog className="h-6 w-6" />} title="No teachers yet" description="Add a teacher above." /> : (
          <ul className="divide-y divide-slate-100">
            {teachers.filter((t) => match(t.name, t.email, ...jobLines(t))).map((t) => {
              const lines = jobLines(t);
              const unsorted = unsortedClasses(t);
              const mayEdit = full || !t.leaderUserId;
              return (
                <li key={t.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <EditableAvatar name={t.name} avatarKey={`teacher:${t.id}`} size="sm" role="teacher" rounded="full" editable={mayEdit} />
                    <div className="min-w-0 space-y-1 text-xs">
                      <div className="text-sm font-bold text-slate-950">{t.name}{t.leaderUserId && <span className="ml-2 rounded-full bg-[#0040A0] px-2.5 py-0.5 text-xs font-semibold text-white">{postOf(t)}</span>}</div>
                      <div className="break-all text-slate-600">{t.email}</div>
                      {lines.slice(0, unsorted.length ? -1 : undefined).map((l) => <div key={l} className="text-sm text-slate-800">{l}</div>)}
                      {unsorted.length > 0 && <div className="text-sm text-amber-800">{shortClasses(unsorted)}: class teacher or subject teacher? Tap Change to say.</div>}
                      {lines.length === 0 && <div className="text-sm text-slate-600">No classes yet</div>}
                      {messagingOn && !t.leaderUserId && <PhoneEditor account={accounts.find((a) => a.linkedEntities?.teacherId === t.id)} />}
                    </div>
                  </div>
                  {mayEdit && <Btn tone="quiet" className="shrink-0" aria-label={`Change what ${t.name} teaches`} onClick={() => setEditing({ name: t.name, ids: { teacherId: t.id }, jobs: t })}>Change</Btn>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {full && <SubjectsCard />}
      {editing && <JobsDialog {...editing} onClose={() => setEditing(null)} />}
    </>
  );
};
