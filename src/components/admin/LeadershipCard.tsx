import React, { useState } from 'react';
import { Plus, UserCog } from 'lucide-react';
import { SECTIONS } from '../../../shared/school';
import { sectionHead } from '../../../shared/privacy';
import { LEADER_TITLES } from '../../../shared/engine';
import { Btn, Field, inputCls } from './ui';
import { FormCard } from '../ui/Form';

/** Super admin only: logins for section heads and the school's leaders. */
export const LeadershipCard: React.FC<{ busy: boolean; onAdd: (args: unknown) => Promise<{ ok: boolean }> }> = ({ busy, onAdd }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [post, setPost] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const [role, detail] = post.split(':');
    const r = await onAdd({ name, email, role, section: role === 'section_admin' ? detail : undefined, title: role === 'executive' ? detail : undefined });
    if (r.ok) { setName(''); setEmail(''); setPost(''); }
  };

  return (
    <FormCard icon={UserCog} tone="ink" title="Add an administrator or school leader" subtitle="The heads of Nursery, Grade School and Secondary School each run their own section. The Head of Schools, HR Manager and Managing Director see every section, send messages and can reject awards, but change nothing else. A temporary password is shown once.">
      <form className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 items-end" onSubmit={submit}>
        <Field label="Name"><input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
        <Field label="Email"><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></Field>
        <Field label="Position">
          <select required value={post} onChange={(e) => setPost(e.target.value)} className={inputCls}>
            <option value="">Choose…</option>
            <optgroup label="Section heads">{SECTIONS.map((s) => <option key={s} value={`section_admin:${s}`}>{sectionHead(s)}</option>)}</optgroup>
            <optgroup label="School leaders">{LEADER_TITLES.map((t) => <option key={t} value={`executive:${t}`}>{t}</option>)}</optgroup>
            <optgroup label="Full control"><option value="admin:">Super Admin</option></optgroup>
          </select>
        </Field>
        <Btn type="submit" disabled={busy || !name.trim() || !email.trim() || !post}><Plus className="w-4 h-4" /> Add login</Btn>
      </form>
    </FormCard>
  );
};
