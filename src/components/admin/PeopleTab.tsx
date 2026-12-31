import React, { useState } from 'react';
import { Link2, Plus, UserCog, Users, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { roleTitle } from '../../utils/permissions';
import type { UserAccount } from '../../types/pulse';
import { LeadershipCard } from './LeadershipCard';
import { usePulse, type RunResult } from '../../context/PulseContext';
import { EmptyState } from '../ui/AppStates';
import { EditableAvatar } from '../PhotoDialog';
import { PhoneEditor } from './PhoneEditor';
import { FamilyReview } from './FamilyReview';
import { useMessagingAvailable } from '../../lib/capabilities';
import { isPlaceholderEmail } from '../../../shared/engine';
import { Btn, Card, Field, Pill, inputCls } from './ui';
import { FormCard } from '../ui/Form';

type Sub = 'families' | 'students' | 'parents' | 'staff' | 'accounts';

export const PeopleTab: React.FC<{ onCredentials: (r: RunResult) => void }> = ({ onCredentials }) => {
  const { currentUser } = useAuth();
  const full = currentUser?.role === 'admin'; // section admins look after their own students and teachers
  const { families, students, parents, teachers, classes, accounts, run, busy } = usePulse();
  const messagingOn = useMessagingAvailable();
  const [sub, setSub] = useState<Sub>(full ? 'families' : 'students');
  const [editFamily, setEditFamily] = useState<string | null>(null);

  const [famTitle, setFamTitle] = useState('');
  const [famParents, setFamParents] = useState('');
  const [stuName, setStuName] = useState('');
  const [stuClass, setStuClass] = useState('');
  const [stuFamily, setStuFamily] = useState('');
  const [parName, setParName] = useState('');
  const [parEmail, setParEmail] = useState('');
  const [parPhone, setParPhone] = useState('');
  const [parConsent, setParConsent] = useState(false);
  const [parFamily, setParFamily] = useState('');
  const [parAccount, setParAccount] = useState(true);
  const [tName, setTName] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tClass, setTClass] = useState('');
  const [q, setQ] = useState('');

  const activeClasses = classes.filter((c) => !c.isArchived);
  const famName = (id: string) => families.find((f) => f.id === id)?.displayTitle || '—';
  const wrap = async (name: Parameters<typeof run>[0], args: unknown) => {
    const r = await run(name, args);
    if (r.credentials?.length) onCredentials(r);
    return r;
  };
  const match = (...v: (string | undefined)[]) => !q.trim() || v.some((x) => (x || '').toLowerCase().includes(q.trim().toLowerCase()));

  const tabs: [Sub, string][] = [...(full ? [['families', 'Families'] as [Sub, string]] : []), ['students', 'Students'], ['parents', 'Parents'], ['staff', 'Teachers'], ['accounts', 'Accounts']];

  return (
    <div className="space-y-5">
      <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="People">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={sub === id} onClick={() => setSub(id)} className={`shrink-0 px-3.5 min-h-[40px] rounded-lg text-xs font-semibold ${sub === id ? 'bg-[#0040A0] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>{label}</button>
        ))}
        <input aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className={`${inputCls} ml-auto max-w-[200px]`} />
      </div>

      {sub === 'families' && (
        <>
          <FamilyReview />
          <FormCard icon={Users} title="Add a family">
            <form className="grid sm:grid-cols-3 gap-3 items-end" onSubmit={async (e) => { e.preventDefault(); const r = await wrap('addFamily', { displayTitle: famTitle, parentNames: famParents }); if (r.ok) { setFamTitle(''); setFamParents(''); } }}>
              <Field label="Family name"><input required value={famTitle} onChange={(e) => setFamTitle(e.target.value)} placeholder="The Okoro Family" className={inputCls} /></Field>
              <Field label="Parents or guardians"><input value={famParents} onChange={(e) => setFamParents(e.target.value)} placeholder="Ngozi and Emeka Okoro" className={inputCls} /></Field>
              <Btn type="submit" disabled={busy || !famTitle.trim()}><Plus className="w-4 h-4" /> Add family</Btn>
            </form>
          </FormCard>
          <Card title={`Families (${families.length})`}>
            {families.length === 0 ? <EmptyState icon={<Users className="w-6 h-6" />} title="No families yet" description="Add a family above, or import students from a CSV file." /> : (
              <ul className="divide-y divide-slate-100">
                {families.filter((f) => match(f.displayTitle, f.parentNames)).map((f) => (
                  <li key={f.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    {editFamily === f.id ? (
                      <form className="flex-1 grid sm:grid-cols-3 gap-2 items-end" onSubmit={async (e) => { e.preventDefault(); const d = new FormData(e.currentTarget); await wrap('updateFamily', { id: f.id, displayTitle: d.get('t'), parentNames: d.get('p') }); setEditFamily(null); }}>
                        <input name="t" defaultValue={f.displayTitle} aria-label="Family name" className={inputCls} />
                        <input name="p" defaultValue={f.parentNames} aria-label="Parents" className={inputCls} />
                        <div className="flex gap-2"><Btn type="submit">Save</Btn><Btn tone="quiet" type="button" onClick={() => setEditFamily(null)}>Cancel</Btn></div>
                      </form>
                    ) : (
                      <>
                        <div><div className="font-semibold text-slate-900">{f.displayTitle}</div><div className="text-slate-500">{f.parentNames || 'No parents listed'} · {f.children.length} {f.children.length === 1 ? 'child' : 'children'}</div></div>
                        <Btn tone="quiet" onClick={() => setEditFamily(f.id)}>Edit</Btn>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      {sub === 'students' && (
        <>
          {full && <FormCard icon={UserPlus} title="Add a student">
            <form className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 items-end" onSubmit={async (e) => { e.preventDefault(); const cls = activeClasses.find((c) => c.name === stuClass); const r = await wrap('addStudent', { name: stuName, className: stuClass, yearGroup: cls?.yearGroup, familyId: stuFamily }); if (r.ok) setStuName(''); }}>
              <Field label="Student name"><input required value={stuName} onChange={(e) => setStuName(e.target.value)} className={inputCls} /></Field>
              <Field label="Class"><select required value={stuClass} onChange={(e) => setStuClass(e.target.value)} className={inputCls}><option value="">Choose…</option>{activeClasses.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select></Field>
              <Field label="Family"><select required value={stuFamily} onChange={(e) => setStuFamily(e.target.value)} className={inputCls}><option value="">Choose…</option>{families.map((f) => <option key={f.id} value={f.id}>{f.displayTitle}</option>)}</select></Field>
              <Btn type="submit" disabled={busy || !stuName.trim() || !stuClass || !stuFamily}><Plus className="w-4 h-4" /> Add student</Btn>
            </form>
          </FormCard>}
          <Card title={`Students (${students.length})`}>
            {students.length === 0 ? <EmptyState icon={<Users className="w-6 h-6" />} title="No students yet" description="Add a student above or import a CSV." /> : (
              <div className="relative overflow-x-auto"><table className="w-full text-xs min-w-[560px]"><thead><tr className="text-left text-slate-500 border-b border-slate-100"><th className="py-2 pr-3 font-medium">Student</th><th className="py-2 pr-3 font-medium">Class</th><th className="py-2 pr-3 font-medium">Family</th><th className="py-2 pr-3 font-medium">Status</th><th /></tr></thead>
                <tbody>{students.filter((s) => match(s.name, s.className, famName(s.familyId))).map((s) => (
                  <tr key={s.id} className="border-b border-slate-50">
                    <td className="py-2 pr-3 font-medium text-slate-800"><span className="inline-flex items-center gap-2"><EditableAvatar name={s.name} avatarKey={`student:${s.id}`} size="sm" role="student" editable />{s.name}</span></td>
                    <td className="py-2 pr-3"><select aria-label={`Class for ${s.name}`} value={s.className} onChange={(e) => run('updateStudent', { id: s.id, className: e.target.value })} className="min-h-[44px] px-3 rounded-md border border-slate-200 text-xs">{[...new Set([s.className, ...activeClasses.map((c) => c.name)])].map((n) => <option key={n}>{n}</option>)}</select></td>
                    <td className="py-2 pr-3 text-slate-600">{famName(s.familyId)}</td>
                    <td className="py-2 pr-3">{s.isActive === false ? <Pill tone="slate">Inactive</Pill> : <Pill tone="green">Active</Pill>}</td>
                    <td className="py-2 text-right"><Btn tone="quiet" className="min-h-[34px]" onClick={() => run('setStudentActive', { id: s.id, active: s.isActive === false })}>{s.isActive === false ? 'Reactivate' : 'Deactivate'}</Btn></td>
                  </tr>))}</tbody></table></div>
            )}
          </Card>
        </>
      )}

      {sub === 'parents' && (
        <>
          {full && <FormCard icon={UserPlus} title="Add a parent" subtitle="Tick the box to create a sign-in. You will be shown a temporary password once.">
            <form className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 items-end" onSubmit={async (e) => { e.preventDefault(); const r = await wrap('addParent', { name: parName, email: parEmail || undefined, phone: parPhone || undefined, whatsappConsent: parConsent, familyId: parFamily, createAccount: parAccount && (!!parEmail || !!parPhone) }); if (r.ok) { setParName(''); setParEmail(''); setParPhone(''); setParConsent(false); } }}>
              <Field label="Name"><input required value={parName} onChange={(e) => setParName(e.target.value)} className={inputCls} /></Field>
              <Field label="Email"><input type="email" value={parEmail} onChange={(e) => setParEmail(e.target.value)} className={inputCls} /></Field>
              {messagingOn && <Field label="Phone (WhatsApp)"><input type="tel" inputMode="tel" value={parPhone} onChange={(e) => setParPhone(e.target.value)} placeholder="0803 123 4567" className={inputCls} /></Field>}
              <Field label="Family"><select required value={parFamily} onChange={(e) => setParFamily(e.target.value)} className={inputCls}><option value="">Choose…</option>{families.map((f) => <option key={f.id} value={f.id}>{f.displayTitle}</option>)}</select></Field>
              {messagingOn && <div className="space-y-2 sm:col-span-2"><label className="flex items-start gap-2 text-xs text-slate-700"><input type="checkbox" className="mt-0.5" checked={parConsent} onChange={(e) => setParConsent(e.target.checked)} /> <span>This parent agreed to WhatsApp alerts (for example on the registration form)</span></label></div>}
              <div className="space-y-2"><label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={parAccount} onChange={(e) => setParAccount(e.target.checked)} /> Create sign-in</label><Btn type="submit" disabled={busy || !parName.trim() || !parFamily}><Plus className="w-4 h-4" /> Add parent</Btn></div>
            </form>
          </FormCard>}
          <Card title={`Parents (${parents.length})`}>
            {parents.length === 0 ? <EmptyState icon={<Users className="w-6 h-6" />} title="No parents yet" description="Add a parent above to link them to a family." /> : (
              <ul className="divide-y divide-slate-100">
                {parents.filter((p) => match(p.name, p.email, famName(p.familyId))).map((p) => (
                  <li key={p.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3"><EditableAvatar name={p.name} avatarKey={`parent:${p.id}`} size="sm" role="parent" rounded="full" editable /><div><div className="font-semibold text-slate-900">{p.name}</div><div className="text-slate-500">{p.email || 'No email'}</div>{messagingOn && <PhoneEditor account={accounts.find((a) => a.linkedEntities?.parentId === p.id)} fallbackPhone={p.phone} />}</div></div>
                    <label className="flex items-center gap-2 text-slate-600"><Link2 className="w-3.5 h-3.5" /><span className="sr-only">Linked family for {p.name}</span>
                      <select disabled={!full} value={p.familyId} onChange={(e) => run('linkParent', { parentId: p.id, familyId: e.target.value })} className="min-h-[44px] px-3 rounded-md border border-slate-200 text-xs max-w-[220px]">{families.map((f) => <option key={f.id} value={f.id}>{f.displayTitle}</option>)}</select></label>
                  </li>))}
              </ul>
            )}
          </Card>
        </>
      )}

      {sub === 'staff' && (
        <>
          <FormCard icon={UserCog} title="Add a teacher" subtitle="A sign-in is created with a one-time temporary password.">
            <form className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 items-end" onSubmit={async (e) => { e.preventDefault(); const r = await wrap('addTeacher', { name: tName, email: tEmail, assignedClasses: tClass ? [tClass] : [] }); if (r.ok) { setTName(''); setTEmail(''); } }}>
              <Field label="Name"><input required value={tName} onChange={(e) => setTName(e.target.value)} className={inputCls} /></Field>
              <Field label="Email"><input required type="email" value={tEmail} onChange={(e) => setTEmail(e.target.value)} className={inputCls} /></Field>
              <Field label={full ? 'Class (optional)' : 'Class'}><select required={!full} value={tClass} onChange={(e) => setTClass(e.target.value)} className={inputCls}><option value="">Choose…</option>{activeClasses.map((c) => <option key={c.id}>{c.name}</option>)}</select></Field>
              <Btn type="submit" disabled={busy || !tName.trim() || !tEmail.trim() || (!full && !tClass)}><Plus className="w-4 h-4" /> Add teacher</Btn>
            </form>
          </FormCard>
          <Card title="Who teaches which class" subtitle="Teachers can only award points to students in the classes ticked here.">
            {teachers.length === 0 ? <EmptyState icon={<UserCog className="w-6 h-6" />} title="No teachers yet" description="Add a teacher above." /> : (
              <ul className="divide-y divide-slate-100">
                {teachers.filter((t) => match(t.name, t.email)).map((t) => (
                  <li key={t.id} className="py-3 text-xs space-y-2">
                    <div className="font-semibold text-slate-900 flex items-center gap-3"><EditableAvatar name={t.name} avatarKey={`teacher:${t.id}`} size="sm" role="teacher" rounded="full" editable /><span>{t.name} <span className="font-normal text-slate-500">{t.email}</span></span></div>
                    {messagingOn && <PhoneEditor account={accounts.find((a) => a.linkedEntities?.teacherId === t.id)} />}
                    <div className="flex flex-wrap gap-2">
                      {activeClasses.map((c) => {
                        const on = t.assignedClasses.includes(c.name);
                        return <label key={c.id} className={`pick inline-flex items-center gap-2 px-3 min-h-[46px] rounded-lg font-bold ${on ? 'text-[#0040A0]' : 'text-slate-700'}`}><input type="checkbox" checked={on} onChange={() => run('assignTeacher', { teacherId: t.id, classNames: on ? t.assignedClasses.filter((n) => n !== c.name) : [...t.assignedClasses, c.name] })} />{c.name}</label>;
                      })}
                      {activeClasses.length === 0 && <span className="text-slate-500">Create a class first (Classes and terms).</span>}
                    </div>
                  </li>))}
              </ul>
            )}
          </Card>
        </>
      )}

      {sub === 'accounts' && full && <LeadershipCard busy={busy} onAdd={(args) => wrap('addLeader', args)} />}
      {sub === 'accounts' && (
        <Card title={`Sign-in accounts (${accounts.length})`} subtitle={full ? "Deactivating an account signs the person out straight away and stops them signing back in. Their history is kept." : "The teachers, parents and students of your section."}>
          {accounts.length === 0 ? <EmptyState icon={<UserCog className="w-6 h-6" />} title="No accounts" /> : (
            <div className="relative overflow-x-auto"><table className="w-full text-xs min-w-[680px]"><thead><tr className="text-left text-slate-500 border-b border-slate-100"><th className="py-2 pr-3 font-medium">Name</th><th className="py-2 pr-3 font-medium">Username</th><th className="py-2 pr-3 font-medium">Email</th><th className="py-2 pr-3 font-medium">Role</th><th className="py-2 pr-3 font-medium">Status</th><th /></tr></thead>
              <tbody>{accounts.filter((a) => match(a.name, a.email, a.role, a.username)).map((a) => (
                <tr key={a.id} className="border-b border-slate-50"><td className="py-2 pr-3 font-medium text-slate-800">{a.name}</td><td className="py-2 pr-3 font-mono text-slate-800">{a.username || '—'}</td><td className="py-2 pr-3 text-slate-600">{isPlaceholderEmail(a.email) ? (a.phone || '—') : a.email}</td><td className="py-2 pr-3">{roleTitle(a as UserAccount)}</td><td className="py-2 pr-3">{a.isActive ? <Pill tone="green">Active</Pill> : <Pill tone="rose">Deactivated</Pill>}</td>
                  <td className="py-2 text-right whitespace-nowrap">{a.isActive && <Btn tone="quiet" className="min-h-[34px] mr-1.5" disabled={busy} onClick={async () => { if (window.confirm(`Reset the password for ${a.name}? Their old password stops working and they will be signed out.`)) { await wrap('resetPassword', { userId: a.id }); } }}>Reset password</Btn>}{full && a.isActive && <Btn tone="quiet" className="min-h-[34px] mr-1.5" disabled={busy} onClick={async () => { if (window.confirm(`Reset the username for ${a.name} to an automatic one? They will need the new username to sign in.`)) { await run('resetUsername', { userId: a.id }); } }}>Reset username</Btn>}{full && <Btn tone={a.isActive ? 'danger' : 'quiet'} className="min-h-[34px]" onClick={() => { if (!a.isActive || window.confirm(`Deactivate ${a.name}? They will be signed out immediately.`)) void run('setAccountActive', { userId: a.id, active: !a.isActive }); }}>{a.isActive ? 'Deactivate' : 'Reactivate'}</Btn>}</td></tr>))}</tbody></table></div>
          )}
        </Card>
      )}
    </div>
  );
};
