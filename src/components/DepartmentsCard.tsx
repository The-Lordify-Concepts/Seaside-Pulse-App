import React, { useState } from 'react';
import { Layers } from 'lucide-react';
import { usePulse } from '../context/PulseContext';
import { DEPARTMENTS, isSenior } from '../../shared/homework';
import type { Department } from '../types/pulse';
import { Btn, Field, inputCls } from './admin/ui';
import { FormCard } from './ui/Form';

/** Senior classes: which department each student is in. Subject lists follow from it. */
export const DepartmentsCard: React.FC<{ classNames: string[] }> = ({ classNames }) => {
  const { students, run, busy } = usePulse();
  const active = students.filter((s) => s.isActive !== false);
  const senior = classNames.filter((c) => isSenior(c) && active.some((s) => s.className === c));
  const [picked, setPicked] = useState('');
  const [changes, setChanges] = useState<Record<string, Department | ''>>({});
  if (!senior.length) return null;
  const left = (c: string) => active.filter((s) => s.className === c && !s.department).length;
  const className = senior.includes(picked) ? picked : senior.find(left) || senior[0];
  const group = active.filter((s) => s.className === className).sort((a, b) => a.name.localeCompare(b.name));
  const now = (id: string, saved?: Department) => (id in changes ? changes[id] : saved || '');
  const changed = group.filter((s) => now(s.id, s.department) !== (s.department || ''));
  const unsorted = senior.reduce((n, c) => n + left(c), 0);
  const save = async () => {
    const r = await run('setDepartments', { className, departments: Object.fromEntries(changed.map((s) => [s.id, now(s.id, s.department)])) });
    if (r.ok) { setPicked(className); setChanges({}); }
  };
  return (
    <FormCard icon={Layers} title="Departments" subtitle={unsorted ? `${unsorted} senior ${unsorted === 1 ? 'student has' : 'students have'} no department yet.` : 'Every senior student has a department.'}>
      <div className="space-y-4">
        <Field label="Class"><select value={className} onChange={(e) => { setPicked(e.target.value); setChanges({}); }} className={inputCls}>{senior.map((c) => <option key={c} value={c}>{c}{left(c) ? ` (${left(c)} to do)` : ''}</option>)}</select></Field>
        <ul className="grid gap-2.5 lg:grid-cols-2">
          {group.map((s) => (
            <li key={s.id} className="form-track rounded-xl p-3">
              <p className="mb-2 truncate text-sm font-bold text-slate-950">{s.name}</p>
              <div role="group" aria-label={`Department for ${s.name}`} className="flex gap-1.5">
                {DEPARTMENTS.map((d) => { const on = now(s.id, s.department) === d; return <button key={d} type="button" aria-pressed={on} onClick={() => setChanges({ ...changes, [s.id]: on ? '' : d })} className={`min-h-[44px] flex-1 rounded-full px-1 text-xs font-bold ${on ? 'tone-blue text-white' : 'bg-white text-slate-800'}`}>{d}</button>; })}
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-48 text-xs text-slate-700">Students appear by themselves under the teachers of the subjects their department offers. Until a student has a department, they appear under every subject.</p>
          <Btn disabled={busy || !changed.length} onClick={save}>{changed.length ? `Save ${changed.length} ${changed.length === 1 ? 'change' : 'changes'}` : 'Saved'}</Btn>
        </div>
      </div>
    </FormCard>
  );
};
