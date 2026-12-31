import React, { useState } from 'react';
import { classTeacherClasses, subjectsIn, unsortedClasses } from '../../../shared/teaching';
import { Archive, CalendarPlus, Layers } from 'lucide-react';
import { usePulse } from '../../context/PulseContext';
import { EmptyState } from '../ui/AppStates';
import { Btn, Card, Field, Pill, inputCls } from './ui';

export const ClassesTermsTab: React.FC = () => {
  const { classes, terms, activeTerm, run, busy, teachers, students } = usePulse();
  const [cName, setCName] = useState('');
  const [cYear, setCYear] = useState('');
  const [tName, setTName] = useState('');
  const [carry, setCarry] = useState(0);
  const [confirmStart, setConfirmStart] = useState(false);

  const count = (name: string) => students.filter((s) => s.className === name && s.isActive !== false).length;
  const staffOf = (name: string) => {
    const here = teachers.filter((t) => t.assignedClasses.includes(name));
    const own = here.filter((t) => classTeacherClasses(t).includes(name)).map((t) => t.name);
    const taught = here.flatMap((t) => subjectsIn(t, name).map((s) => `${s} (${t.name})`)).sort();
    const rest = here.filter((t) => unsortedClasses(t).includes(name)).map((t) => t.name);
    return { own: own.length ? `Class teacher: ${own.join(', ')}` : rest.length ? `Teachers: ${rest.join(', ')}` : 'No class teacher yet', taught };
  };

  return (
    <div className="space-y-5">
      <Card title="Current term" subtitle="Starting a new term saves this term's final standings and then resets scores. You can keep part of each family's score.">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          <div>
            {activeTerm ? (<><div className="text-sm font-bold text-slate-900">{activeTerm.name} <Pill tone="green">Active</Pill></div><div className="text-slate-500">Started {new Date(activeTerm.startedAt).toLocaleDateString()}</div></>) : (<div className="text-sm font-semibold text-amber-800">No term is active. Start one so points can be awarded.</div>)}
          </div>
          {activeTerm && <Btn tone="quiet" disabled={busy} onClick={() => { if (window.confirm(`Archive ${activeTerm.name}? Awards will pause until you start a new term.`)) void run('archiveTerm'); }}><Archive className="w-4 h-4" /> Archive this term</Btn>}
        </div>

        <form className="mt-4 pt-4 border-t border-slate-100 grid sm:grid-cols-3 gap-3 items-end" onSubmit={async (e) => { e.preventDefault(); if (!confirmStart) { setConfirmStart(true); return; } const r = await run('startTerm', { name: tName, carryForwardPercent: carry }); if (r.ok) { setTName(''); setConfirmStart(false); } }}>
          <Field label="New term name"><input required value={tName} onChange={(e) => { setTName(e.target.value); setConfirmStart(false); }} placeholder="Term 2 2027" className={inputCls} /></Field>
          <Field label={`Carry forward ${carry}% of each score`} hint="0% starts everyone from zero.">
            <input type="range" min={0} max={100} step={5} value={carry} onChange={(e) => { setCarry(Number(e.target.value)); setConfirmStart(false); }} className="w-full" />
          </Field>
          <Btn type="submit" tone={confirmStart ? 'danger' : 'primary'} disabled={busy || !tName.trim()}><CalendarPlus className="w-4 h-4" /> {confirmStart ? 'Click again to confirm' : 'Start new term'}</Btn>
        </form>
      </Card>

      <Card title="Classes" subtitle="Nursery Section: Preschool, Transition, Nursery 1 and 2. Grade School: Grade 1 to 5. Secondary School: Year 7 to 12, each with an Alpha and a Beta arm." right={<Btn tone="quiet" disabled={busy} onClick={() => void run('setupSchoolClasses')}><Layers className="w-4 h-4" /> Set up all Seaside classes</Btn>}>
        <form className="grid sm:grid-cols-3 gap-3 items-end mb-4" onSubmit={async (e) => { e.preventDefault(); const r = await run('createClass', { name: cName, yearGroup: cYear || undefined }); if (r.ok) { setCName(''); setCYear(''); } }}>
          <Field label="Class name"><input required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="6A" className={inputCls} /></Field>
          <Field label="Year group"><input value={cYear} onChange={(e) => setCYear(e.target.value)} placeholder="Year 6" className={inputCls} /></Field>
          <Btn type="submit" disabled={busy || !cName.trim()}>Create class</Btn>
        </form>
        {classes.length === 0 ? <EmptyState icon={<Layers className="w-6 h-6" />} title="No classes yet" description="Create your first class above." /> : (
          <ul className="divide-y divide-slate-100">
            {classes.map((c) => (
              <li key={c.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div><div className="font-semibold text-slate-900">{c.name} <span className="font-normal text-slate-500">{c.section || c.yearGroup}</span> {c.isArchived && <Pill tone="slate">Archived</Pill>}</div><div className="text-slate-500">{count(c.name)} students · {staffOf(c.name).own}</div>{staffOf(c.name).taught.length > 0 && <div className="text-slate-600 mt-0.5">{staffOf(c.name).taught.join(', ')}</div>}</div>
                <Btn tone="quiet" onClick={() => run('archiveClass', { classId: c.id, archived: !c.isArchived })}>{c.isArchived ? 'Restore' : 'Archive'}</Btn>
              </li>))}
          </ul>
        )}
      </Card>

      {terms.some((t) => t.status === 'archived') && (
        <Card title="Past terms">
          <ul className="divide-y divide-slate-100 text-xs">
            {terms.filter((t) => t.status === 'archived').map((t) => (
              <li key={t.id} className="py-2.5"><div className="font-semibold text-slate-900">{t.name}</div><div className="text-slate-500">{t.endedAt ? `Ended ${new Date(t.endedAt).toLocaleDateString()}` : ''} · {t.standings?.length ?? 0} families recorded{t.standings?.[0] ? ` · top: ${t.standings[0].displayTitle} (${t.standings[0].score})` : ''}</div></li>))}
          </ul>
        </Card>
      )}
    </div>
  );
};
