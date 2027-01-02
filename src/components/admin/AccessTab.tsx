import React, { useState } from 'react';
import { Eye, Hand, Search } from 'lucide-react';
import { usePulse } from '../../context/PulseContext';
import { FEATURES, GROUPS, featuresFor, groupOf, hintFor, type Feature, type Group } from '../../../shared/access';
import { roleTitle } from '../../utils/permissions';
import type { UserAccount } from '../../types/pulse';
import { Btn, Card, Pill, inputCls } from './ui';

const Switch: React.FC<{ on: boolean; label: string; hint?: string; locked?: string; disabled?: boolean; onChange: (on: boolean) => void }> = ({ on, label, hint, locked, disabled, onChange }) => (
  <li className="flex items-center justify-between gap-4 py-3">
    <span className="min-w-0">
      <span className="block text-sm font-semibold text-slate-900">{label}</span>
      {(locked || hint) && <span className="block text-xs text-slate-600 mt-0.5">{locked || hint}</span>}
    </span>
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled || !!locked} onClick={() => onChange(!on)}
      className={`relative shrink-0 h-8 w-14 rounded-full border transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0040A0] ${on ? 'bg-[#0040A0] border-[#0040A0]' : 'bg-slate-300 border-slate-300'}`}>
      <span aria-hidden="true" className={`absolute top-[3px] left-[3px] h-6 w-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-6' : ''}`} />
    </button>
  </li>
);

/** The switches of one group, or of one person in it. `groupOff` is what the whole group has lost already. */
const Switches: React.FC<{ group: Group; off: Feature[]; groupOff?: Feature[]; lookOnly?: boolean; onChange: (f: Feature, allowed: boolean) => void; busy: boolean }> = ({ group, off, groupOff = [], lookOnly, onChange, busy }) => {
  const list = featuresFor(group);
  const label = (id: Feature) => FEATURES.find((f) => f.id === id)!.label;
  const why = (f: (typeof list)[number]): string | undefined => {
    if (groupOff.includes(f.id)) return `Off for all ${GROUPS.find((g) => g.id === group)!.label.toLowerCase()}.`;
    if (lookOnly && f.kind === 'do') return 'Off while this person can only look.';
    if (f.needs && list.some((x) => x.id === f.needs) && [...off, ...groupOff].includes(f.needs)) return `Off because “${label(f.needs)}” is off.`;
    return undefined;
  };
  const part = (kind: 'see' | 'do', title: string, icon: React.ReactNode) => (
    <section aria-label={title} className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">{icon}{title}</h3>
      <ul className="divide-y divide-slate-100">
        {list.filter((f) => f.kind === kind).map((f) => { const locked = why(f); return <Switch key={f.id} label={f.label} hint={hintFor(f, group)} on={!off.includes(f.id) && !locked} locked={locked} disabled={busy} onChange={(on) => onChange(f.id, on)} />; })}
      </ul>
      {kind === 'see' && (group === 'head_of_schools' || group === 'section_head') && <p className="text-xs text-slate-600 pb-2">Messages stays on, because this is where class teachers’ messages are approved.</p>}
    </section>
  );
  return <div className="grid gap-4 xl:grid-cols-2 items-start">{part('see', 'Can see', <Eye className="w-4 h-4 text-[#0040A0]" />)}{part('do', 'Can do', <Hand className="w-4 h-4 text-[#0040A0]" />)}</div>;
};

/** The Super Admin decides what each group, and each person, can see and do. */
export const AccessTab: React.FC = () => {
  const { access, accounts, run, busy } = usePulse();
  const [group, setGroup] = useState<Group>('head_of_schools');
  const [q, setQ] = useState('');
  const [id, setId] = useState<string | null>(null);

  const people = accounts.filter((a) => groupOf(a));
  const person = people.find((a) => a.id === id);
  const words = q.trim().toLowerCase();
  const limited = (a: (typeof people)[number]) => !a.isActive || a.viewOnly || !!a.switchedOff?.length;
  const shown = (words ? people.filter((a) => `${a.name} ${a.username || ''} ${roleTitle(a as UserAccount)}`.toLowerCase().includes(words)) : people.filter(limited)).slice(0, 20);
  const status = (a: (typeof people)[number]) => (!a.isActive ? <Pill tone="rose">Locked out</Pill> : a.viewOnly ? <Pill tone="amber">Can only look</Pill> : a.switchedOff?.length ? <Pill tone="amber">{a.switchedOff.length} switched off</Pill> : <Pill tone="green">Full use</Pill>);

  const use = person && (!person.isActive ? 'out' : person.viewOnly ? 'look' : 'full');
  const setUse = async (next: 'full' | 'look' | 'out') => {
    if (!person || next === use) return;
    if (next === 'out') { if (window.confirm(`Lock out ${person.name}? They are signed out at once and cannot sign in until you allow it.`)) await run('setAccountActive', { userId: person.id, active: false }); return; }
    if (!person.isActive && !(await run('setAccountActive', { userId: person.id, active: true })).ok) return;
    if (!!person.viewOnly !== (next === 'look')) await run('setAccess', { userId: person.id, viewOnly: next === 'look' });
  };

  return (
    <div className="space-y-5">
      <Card title="What each group can see and do" subtitle="A change counts at once for everyone in the group. Only the Super Admin sees this page.">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Group">
            {GROUPS.map((g) => (
              <button key={g.id} type="button" aria-pressed={group === g.id} onClick={() => setGroup(g.id)}
                className={`px-4 min-h-[46px] rounded-full text-xs font-semibold border ${group === g.id ? 'bg-slate-950 text-white border-slate-950' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'}`}>
                {g.label}{access[g.id]?.length ? ` · ${access[g.id]!.length} off` : ''}
              </button>
            ))}
          </div>
          <Switches group={group} off={access[group] || []} busy={busy} onChange={(feature, allowed) => void run('setAccess', { group, feature, allowed })} />
        </div>
      </Card>

      <Card title="Restrict one person" subtitle="Find the person, then choose how they can use PULSE.">
        {person ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-base font-bold text-slate-900">{person.name}</p><p className="text-xs text-slate-600">{roleTitle(person as UserAccount)}</p></div>
              <div className="flex items-center gap-2">{status(person)}<Btn tone="quiet" onClick={() => setId(null)}>Choose someone else</Btn></div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3" role="radiogroup" aria-label={`How ${person.name} can use PULSE`}>
              {([['full', 'Full use', 'Everything their role allows.'], ['look', 'Can only look', 'Can read, but not send or change anything.'], ['out', 'Locked out', 'Signed out, and cannot sign in.']] as const).map(([v, title, text]) => (
                <label key={v} className="pick flex items-start gap-3 p-3.5 rounded-lg"><input type="radio" name="use" disabled={busy} checked={use === v} onChange={() => void setUse(v)} className="mt-0.5" /><span><span className="block text-sm font-semibold text-slate-900">{title}</span><span className="block text-xs text-slate-600">{text}</span></span></label>
              ))}
            </div>
            {use === 'look' && (groupOf(person) === 'head_of_schools' || groupOf(person) === 'section_head') && <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">This person cannot approve class teachers’ messages while they can only look.</p>}
            {person.isActive && <Switches group={groupOf(person)!} off={person.switchedOff || []} groupOff={access[groupOf(person)!] || []} lookOnly={person.viewOnly} busy={busy} onChange={(feature, allowed) => void run('setAccess', { userId: person.id, feature, allowed })} />}
          </div>
        ) : (
          <div className="space-y-3">
            <label className="relative block"><span className="sr-only">Search by name</span><Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" /><input className={`${inputCls} !pl-10`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" /></label>
            {!words && <p className="text-xs text-slate-600">{shown.length ? 'Restricted now:' : 'Nobody is restricted now.'}</p>}
            {!!words && !shown.length && <p className="text-xs text-slate-600">Nobody with that name.</p>}
            <ul className="divide-y divide-slate-100">
              {shown.map((a) => (
                <li key={a.id}><button type="button" onClick={() => { setId(a.id); setQ(''); }} className="w-full flex items-center justify-between gap-3 py-3 text-left hover:bg-slate-50 rounded-lg px-2">
                  <span className="min-w-0"><span className="block text-sm font-semibold text-slate-900">{a.name}</span><span className="block text-xs text-slate-600">{roleTitle(a as UserAccount)}</span></span>{status(a)}
                </button></li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
};
