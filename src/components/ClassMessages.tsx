import React, { useState } from 'react';
import { Check, ChevronDown, Clock, MessageSquareReply, Send, ShieldCheck, Users, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { isWaiting, mayApprove } from '../../shared/messages';
import { sectionHead } from '../../shared/privacy';
import { sectionOfClass } from '../../shared/school';
import type { ClassMessage, ClassMessageStatus } from '../types/pulse';
import { Btn, Field, Pill, inputCls } from './admin/ui';
import { FormCard, FormDialog, Segmented } from './ui/Form';

/** What the form starts with: an answer to a parent, or a declined message to change. */
export interface Draft { className?: string; studentId?: string; title?: string; body?: string }

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** A class teacher writes to the parents of the class, or of one child. */
export const ClassMessageForm: React.FC<{ classNames: string[]; draft: Draft; onDone: () => void }> = ({ classNames, draft, onDone }) => {
  const { run, busy, students, classes } = usePulse();
  const [className, setClassName] = useState(draft.className && classNames.includes(draft.className) ? draft.className : classNames[0] || '');
  const [who, setWho] = useState<'class' | 'child'>(draft.studentId ? 'child' : 'class');
  const [picked, setPicked] = useState(draft.studentId || '');
  const [title, setTitle] = useState(draft.title || '');
  const [body, setBody] = useState(draft.body || '');
  const pupils = students.filter((s) => s.className === className && s.isActive !== false).sort((a, b) => a.name.localeCompare(b.name));
  const studentId = pupils.some((s) => s.id === picked) ? picked : '';
  const head = sectionHead(sectionOfClass(classes.find((c) => c.name === className) || { name: className }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run('writeToParents', { className, studentId: who === 'child' ? studentId : undefined, title, body });
    if (r.ok) onDone();
  };

  return (
    <FormCard title="Write to parents" subtitle="The school reads and approves it before parents get it" icon={Users} onClose={onDone}>
      <form onSubmit={submit} className="space-y-4">
        {classNames.length > 1 && <Field label="Class"><select value={className} onChange={(e) => setClassName(e.target.value)} className={inputCls}>{classNames.map((c) => <option key={c}>{c}</option>)}</select></Field>}
        <Segmented label="Who gets it?" value={who} onChange={setWho} options={[{ id: 'class', label: `All parents of ${className}` }, { id: 'child', label: 'One child’s parents' }]} />
        {who === 'child' && <Field label="Whose parents?"><select required value={studentId} onChange={(e) => setPicked(e.target.value)} className={inputCls}><option value="">Choose a student…</option>{pupils.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
        <Field label="Title"><input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Materials for Friday’s art lesson" className={inputCls} /></Field>
        <Field label="Message"><textarea required rows={5} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your message…" className={inputCls} /></Field>
        <p className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-800"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" /> It goes to the {head} first, then to the Head of Schools. Parents get it when both have approved. The school’s other leaders can read it too.</p>
        <div className="flex flex-wrap justify-end gap-2"><Btn type="button" tone="quiet" onClick={onDone}>Cancel</Btn><Btn type="submit" disabled={busy || !title.trim() || !body.trim() || (who === 'child' && !studentId)}><Send className="h-4 w-4" /> Send for approval</Btn></div>
      </form>
    </FormCard>
  );
};

const LOOK: Record<ClassMessageStatus, ['amber' | 'green' | 'rose' | 'slate', string]> = {
  section: ['amber', 'Waiting'], head: ['amber', 'Waiting'], sent: ['green', 'Sent to parents'], declined: ['rose', 'Not approved'], withdrawn: ['slate', 'Taken back']
};

/** Who has approved it so far, and whose turn it is. */
const Steps: React.FC<{ r: ClassMessage }> = ({ r }) => {
  const turn = r.status === 'section' ? sectionHead(r.section) : r.status === 'head' ? 'Head of Schools' : '';
  return (
    <ul className="space-y-1 text-xs text-slate-700">
      {r.approvals.map((a) => <li key={a.byId} className="flex items-start gap-1.5"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" /> <span>Approved by {a.by}, {a.position} · {when(a.at)}</span></li>)}
      {r.declined && <li className="flex items-start gap-1.5 text-rose-800"><X className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> <span>Not approved by {r.declined.by}, {r.declined.position} · {when(r.declined.at)}<br /><strong>Reason:</strong> {r.declined.reason}</span></li>}
      {turn && <li className="flex items-start gap-1.5 font-semibold text-amber-800"><Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Waiting for the {turn}</li>}
    </ul>
  );
};

/** Every message class teachers wrote to parents, who approved it, and what parents answered. */
export const ClassMessagesPanel: React.FC<{ onWrite?: (d: Draft) => void }> = ({ onWrite }) => {
  const { currentUser } = useAuth();
  const { classMessages, messages, families, run, busy } = usePulse();
  const [limit, setLimit] = useState(5);
  const [openId, setOpenId] = useState('');
  const [declining, setDeclining] = useState<ClassMessage | null>(null);
  const [reason, setReason] = useState('');

  const mine = (r: ClassMessage) => mayApprove(r, currentUser);
  const rank = (r: ClassMessage) => (mine(r) ? 0 : isWaiting(r) ? 1 : 2);
  const list = [...classMessages].sort((a, b) => rank(a) - rank(b) || b.at.localeCompare(a.at));
  const todo = list.filter(mine).length;
  if (!list.length && onWrite) return null;

  const decline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declining) return;
    const r = await run('decideClassMessage', { id: declining.id, approve: false, reason });
    if (r.ok) { setDeclining(null); setReason(''); }
  };

  return (
    <section aria-label="Class teachers’ messages to parents" className="rounded-xl border border-slate-200 bg-white shadow-xs">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4 sm:px-5">
        <div><h2 className="text-sm font-bold text-slate-900 sm:text-base">{onWrite ? 'My messages to parents' : 'Class teachers’ messages to parents'}</h2><p className="text-xs text-slate-600">Parents get a message after the head of the section and the Head of Schools approve it.</p></div>
        {todo > 0 && <Pill tone="rose">{todo} {todo === 1 ? 'needs' : 'need'} your approval</Pill>}
      </header>
      {!list.length && <p className="p-5 text-sm text-slate-600">No class teacher has written to parents yet.</p>}
      <div className="divide-y divide-slate-100">
        {list.slice(0, Math.max(limit, todo)).map((r) => {
          const act = mine(r);
          const open = act || openId === r.id;
          const answers = r.messageId ? messages.filter((m) => m.replyToId === r.messageId).sort((a, b) => a.sentAt.localeCompare(b.sentAt)) : [];
          return (
            <article key={r.id} className={`p-4 sm:px-5 ${act ? 'bg-amber-50/60' : ''}`}>
              <button type="button" disabled={act} aria-expanded={open} onClick={() => setOpenId(open ? '' : r.id)} className="flex w-full items-start justify-between gap-3 text-left">
                <span className="min-w-0"><span className="block text-sm font-bold text-slate-900">{r.title}</span><span className="block text-xs text-slate-600">{onWrite ? '' : `${r.byName} · `}To: {r.to} · {when(r.at)}</span></span>
                <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">{answers.length > 0 && <Pill tone="blue">{answers.length} {answers.length === 1 ? 'reply' : 'replies'}</Pill>}<Pill tone={LOOK[r.status][0]}>{LOOK[r.status][1]}</Pill>{!act && <ChevronDown className={`h-4 w-4 text-slate-500 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />}</span>
              </button>
              {open && (
                <div className="mt-3 space-y-3">
                  {!onWrite && <p className="text-xs text-slate-600">Class teacher of {r.className}</p>}
                  <p className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed text-slate-800">{r.body}</p>
                  <Steps r={r} />
                  {answers.map((m) => (
                    <div key={m.id} className="ml-3 rounded-lg border-l-4 border-indigo-300 bg-indigo-50/50 p-3 text-sm text-slate-800">
                      <p className="text-xs font-semibold text-slate-700">{m.sender} replied · {when(m.sentAt)}</p>
                      <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                      {onWrite && (() => {
                        const child = r.studentId || families.find((f) => f.id === m.senderFamilyId)?.children.find((c) => c.className === r.className)?.id;
                        return child ? <button type="button" onClick={() => onWrite({ className: r.className, studentId: child, title: r.title.startsWith('Re: ') ? r.title : `Re: ${r.title}`.slice(0, 120) })} className="mt-2 inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#0040A0] hover:underline"><MessageSquareReply className="h-3.5 w-3.5" /> Write back</button> : null;
                      })()}
                    </div>
                  ))}
                  {act && <div className="flex flex-wrap gap-2"><Btn disabled={busy} onClick={() => void run('decideClassMessage', { id: r.id, approve: true })}><Check className="h-4 w-4" /> {r.status === 'head' ? 'Approve and send to parents' : 'Approve'}</Btn><Btn tone="danger" disabled={busy} onClick={() => { setReason(''); setDeclining(r); }}>Do not approve</Btn></div>}
                  {onWrite && isWaiting(r) && <Btn tone="quiet" disabled={busy} onClick={() => void run('withdrawClassMessage', { id: r.id })}>Take it back</Btn>}
                  {onWrite && (r.status === 'declined' || r.status === 'withdrawn') && <Btn tone="quiet" onClick={() => onWrite({ className: r.className, studentId: r.studentId, title: r.title, body: r.body })}>Change it and send again</Btn>}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {list.length > Math.max(limit, todo) && <div className="border-t border-slate-100 p-3 text-center"><Btn tone="quiet" onClick={() => setLimit(Math.max(limit, todo) + 20)}>Show more ({list.length - Math.max(limit, todo)} left)</Btn></div>}
      {declining && (
        <FormDialog title="Do not approve" subtitle={`${declining.byName} sees your reason. Nothing goes to parents.`} icon={X} tone="red" size="sm" onClose={() => setDeclining(null)} onSubmit={decline}
          footer={<><Btn type="button" tone="quiet" onClick={() => setDeclining(null)}>Cancel</Btn><Btn type="submit" tone="danger" disabled={busy || !reason.trim()}>Send back to the teacher</Btn></>}>
          <Field label="What should the teacher change?"><textarea required autoFocus rows={4} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Please leave out the other child’s name." className={inputCls} /></Field>
        </FormDialog>
      )}
    </section>
  );
};
