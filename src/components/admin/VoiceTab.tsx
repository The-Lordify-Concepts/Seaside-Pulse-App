import { can } from '../../../shared/access';
import React, { useState } from 'react';
import { ArrowLeft, Download, Pencil, Plus, Trash2, Vote } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePulse } from '../../context/PulseContext';
import { SECTIONS } from '../../../shared/school';
import { shortDate } from '../../../shared/calendar';
import { schoolDay } from '../../../shared/oversight';
import { safeFileName } from '../../../shared/reports';
import { pollIsOpen, pollResults, pollRows, QUESTION_KINDS, VOICE_KINDS, voiceLabel, voiceRows } from '../../../shared/voice';
import type { Poll, PollQuestion, VoiceNote } from '../../types/pulse';
import { downloadCsv } from '../../utils/download';
import { EmptyState } from '../ui/AppStates';
import { PollForm } from '../VoiceView';
import { Btn, Card, Field, inputCls, Pill } from './ui';

type Draft = { kind: PollQuestion['kind']; text: string; options: string[]; optional: boolean };
const blank = (): Draft => ({ kind: 'choice', text: '', options: ['', ''], optional: false });

const PollEditor: React.FC<{ start?: Poll; locked: boolean; mySection?: string; onDone: () => void }> = ({ start, locked, mySection, onDone }) => {
  const { run, busy } = usePulse();
  const [p, setP] = useState({ title: start?.title || '', intro: start?.intro || '', section: mySection || start?.section || '', points: start?.points || 5, closesOn: start?.closesOn || '', whatsapp: !!start?.whatsapp });
  const [qs, setQs] = useState<Draft[]>(start ? start.questions.map((q) => ({ kind: q.kind, text: q.text, options: q.options?.length ? q.options : ['', ''], optional: !!q.optional })) : [blank()]);
  const [preview, setPreview] = useState(false);
  const change = (i: number, patch: Partial<Draft>) => setQs((all) => all.map((q, n) => (n === i ? { ...q, ...patch } : q)));
  const questions = qs.map((q, i) => ({ id: `q${i + 1}`, kind: q.kind, text: q.text || 'Your question', optional: q.optional, options: q.kind === 'choice' || q.kind === 'many' ? q.options.filter((o) => o.trim()) : undefined }));
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const r = await run('savePoll', { ...p, id: start?.id, section: p.section || undefined, closesOn: p.closesOn || undefined, questions: qs }); if (r.ok) onDone(); }}>
      <Field label="Title"><input required maxLength={120} value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} placeholder="How was our Open Day?" className={inputCls} /></Field>
      <Field label="A few words to parents (optional)"><textarea rows={2} maxLength={1000} value={p.intro} onChange={(e) => setP({ ...p, intro: e.target.value })} className={inputCls} /></Field>
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="For the parents of">{mySection || locked ? <input readOnly value={p.section || 'The whole school'} className={`${inputCls} bg-slate-50`} /> : <select value={p.section} onChange={(e) => setP({ ...p, section: e.target.value })} className={inputCls}><option value="">The whole school</option>{SECTIONS.map((s) => <option key={s}>{s}</option>)}</select>}</Field>
        <Field label="Points for each family"><input type="number" required min={1} max={20} disabled={locked} value={p.points || ''} onChange={(e) => setP({ ...p, points: Number(e.target.value) })} className={inputCls} /></Field>
        <Field label="Last day (optional)"><input type="date" value={p.closesOn} onChange={(e) => setP({ ...p, closesOn: e.target.value })} className={inputCls} /></Field>
      </div>
      {!start?.announcedAt && <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer"><input type="checkbox" checked={p.whatsapp} onChange={(e) => setP({ ...p, whatsapp: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[#0040A0]" /><span><span className="font-semibold text-slate-800">Tell parents by WhatsApp too</span><br />WhatsApp charges the school for each message. The app and phone notifications are free.</span></label>}
      {locked ? <p className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">Parents have already answered, so the questions and points stay as they are.</p> : (
        <div className="space-y-3">
          {qs.map((q, i) => (
            <fieldset key={i} className="form-track min-w-0 rounded-xl p-4 space-y-4">
              <legend className="tone-ink float-left mb-3 rounded-full px-4 py-1.5 text-xs font-bold text-white">Question {i + 1}</legend>
              <div className="clear-both grid sm:grid-cols-[1fr_200px] gap-3">
                <Field label="Question"><input required maxLength={300} value={q.text} onChange={(e) => change(i, { text: e.target.value })} className={inputCls} /></Field>
                <Field label="How parents answer"><select value={q.kind} onChange={(e) => change(i, { kind: e.target.value as Draft['kind'] })} className={inputCls}>{QUESTION_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></Field>
              </div>
              {(q.kind === 'choice' || q.kind === 'many') && (
                <div className="space-y-2">
                  {q.options.map((o, n) => <div key={n} className="flex gap-2"><input aria-label={`Question ${i + 1}, answer ${n + 1}`} placeholder={`Answer ${n + 1}`} maxLength={120} value={o} onChange={(e) => change(i, { options: q.options.map((x, k) => (k === n ? e.target.value : x)) })} className={inputCls} />{q.options.length > 2 && <button type="button" aria-label={`Remove answer ${n + 1}`} onClick={() => change(i, { options: q.options.filter((_, k) => k !== n) })} className="w-10 shrink-0 inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><Trash2 className="w-4 h-4" /></button>}</div>)}
                  {q.options.length < 12 && <Btn type="button" tone="quiet" onClick={() => change(i, { options: [...q.options, ''] })}><Plus className="w-4 h-4" /> Add an answer</Btn>}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-h-[36px]"><input type="checkbox" checked={q.optional} onChange={(e) => change(i, { optional: e.target.checked })} className="h-4 w-4 accent-[#0040A0]" /> Parents may skip it</label>
                {qs.length > 1 && <button type="button" onClick={() => setQs(qs.filter((_, n) => n !== i))} className="inline-flex items-center gap-1 min-h-[36px] text-xs font-semibold text-rose-700"><Trash2 className="w-4 h-4" /> Remove question</button>}
              </div>
            </fieldset>
          ))}
          {qs.length < 15 && <Btn type="button" tone="quiet" onClick={() => setQs([...qs, blank()])}><Plus className="w-4 h-4" /> Add a question</Btn>}
        </div>
      )}
      {preview && <div className="rounded-xl border-2 border-dashed border-slate-300 p-3 sm:p-4"><div className="text-xs font-semibold text-slate-600 mb-3">What parents will see</div><div role="presentation" onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}><PreviewBody questions={questions} /></div></div>}
      <div className="flex flex-wrap justify-end gap-2"><Btn type="button" tone="quiet" onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview'}</Btn><Btn type="button" tone="quiet" onClick={onDone}>Cancel</Btn><Btn type="submit" disabled={busy}>Save poll</Btn></div>
    </form>
  );
};

/** Read-only look at the questions (a form cannot sit inside the editor's form). */
const PreviewBody: React.FC<{ questions: PollQuestion[] }> = ({ questions }) => (
  <ol className="space-y-3 text-sm text-slate-800 list-decimal pl-5">
    {questions.map((q) => <li key={q.id}><span className="font-semibold">{q.text}</span>{q.optional && ' (optional)'}{q.options ? <ul className="mt-1 list-disc pl-4 text-slate-700">{q.options.map((o, i) => <li key={i}>{o}</li>)}</ul> : <div className="mt-1 text-slate-600">{q.kind === 'rating' ? 'A rating from 1 (poor) to 5 (excellent)' : 'A written answer'}</div>}</li>)}
  </ol>
);

const Results: React.FC<{ poll: Poll; onBack: () => void }> = ({ poll, onBack }) => {
  const { pollAnswers } = usePulse();
  const mine = pollAnswers.filter((a) => a.pollId === poll.id);
  return (
    <Card title={poll.title} subtitle={`${mine.length} ${mine.length === 1 ? 'parent has' : 'parents have'} answered · ${poll.section || 'whole school'}`} right={<div className="flex flex-wrap gap-2"><Btn tone="quiet" onClick={onBack}><ArrowLeft className="w-4 h-4" /> All polls</Btn>{mine.length > 0 && <Btn tone="quiet" onClick={() => downloadCsv(safeFileName(`poll-${poll.title}`), pollRows(poll, pollAnswers))}><Download className="w-4 h-4" /> Excel (CSV)</Btn>}</div>}>
      {mine.length === 0 ? <div className="pointer-events-none"><PollForm poll={poll} preview /></div> : (
        <ol className="space-y-6">
          {pollResults(poll, pollAnswers).map((r, i) => (
            <li key={r.question.id}>
              <h3 className="text-sm font-semibold text-slate-900 break-words">{i + 1}. {r.question.text}</h3>
              <p className="text-xs text-slate-600 mb-2">{r.answered} answered{r.average !== undefined ? ` · ${r.average} out of 5 on average` : ''}</p>
              {r.counts.map((c) => {
                const pct = r.answered ? Math.round((c.count / r.answered) * 100) : 0;
                return <div key={c.label} className="mb-2 text-xs text-slate-700"><div className="flex justify-between gap-3"><span className="break-words min-w-0">{c.label}</span><span className="tabular-nums shrink-0">{c.count} ({pct}%)</span></div><div className="mt-1 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[#0040A0]" style={{ width: `${pct}%` }} /></div></div>;
              })}
              {r.texts.length > 0 && <ul className="space-y-2 max-h-96 overflow-y-auto">{r.texts.map((t, n) => <li key={n} className="rounded-lg bg-slate-50 p-3 text-sm text-slate-800 whitespace-pre-line break-words">{t.text}<span className="block mt-1 text-xs text-slate-600">{t.by}</span></li>)}</ul>}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
};

const Note: React.FC<{ v: VoiceNote; readOnly: boolean }> = ({ v, readOnly }) => {
  const { run, busy } = usePulse();
  const [reply, setReply] = useState<string | null>(null);
  return (
    <li className="py-4 text-xs text-slate-600">
      <div className="flex flex-wrap items-center gap-2"><Pill tone={v.kind === 'complaint' ? 'rose' : v.kind === 'report' ? 'amber' : 'blue'}>{voiceLabel(v.kind)}</Pill><span className="text-sm font-semibold text-slate-900">{v.byName}</span><span>{v.familyName} · {shortDate(schoolDay(v.at))}{v.studentName ? ` · about ${v.studentName} (${v.section || 'no section'})` : ''}</span></div>
      <p className="mt-2 text-sm text-slate-800 whitespace-pre-line break-words">{v.text}</p>
      {v.status === 'handled' && <div className="mt-2 rounded-lg bg-slate-50 p-3"><span className="font-semibold text-slate-800">Handled by {v.handledBy}{v.handledAt ? `, ${shortDate(schoolDay(v.handledAt))}` : ''}</span>{v.reply && <p className="mt-1 text-sm text-slate-800 whitespace-pre-line break-words">{v.reply}</p>}</div>}
      {!readOnly && (reply !== null ? (
        <form className="mt-3 space-y-2" onSubmit={async (e) => { e.preventDefault(); const r = await run('answerVoice', { id: v.id, reply }); if (r.ok) setReply(null); }}>
          <Field label={`Your reply to ${v.byName}`} hint="Only this parent receives it."><textarea autoFocus required rows={3} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} className={inputCls} /></Field>
          <div className="flex justify-end gap-2"><Btn type="button" tone="quiet" onClick={() => setReply(null)}>Cancel</Btn><Btn type="submit" disabled={busy}>Send reply</Btn></div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn tone="quiet" onClick={() => setReply('')}>Reply</Btn>
          <Btn tone="quiet" disabled={busy} onClick={() => run('answerVoice', { id: v.id, reopen: v.status === 'handled' })}>{v.status === 'handled' ? 'Mark as new' : 'Mark as handled'}</Btn>
        </div>
      ))}
    </li>
  );
};

/** Administrators prepare polls and read what parents send. The school's leaders read along. */
export const VoiceTab: React.FC = () => {
  const { currentUser } = useAuth();
  const { polls, pollAnswers, voices, settings, run, busy } = usePulse();
  const [edit, setEdit] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('new');
  const role = currentUser?.role;
  const mySection = role === 'section_admin' ? currentUser?.linkedEntities.section : undefined;
  const readOnly = role === 'executive' || !can(currentUser, 'polls');
  const count = (id: string) => pollAnswers.filter((a) => a.pollId === id).length;
  const result = polls.find((p) => p.id === shown);
  const notes = voices.filter((v) => (!kind || v.kind === kind) && (!status || v.status === status));

  return (
    <div className="space-y-5">
      <Card title="Have Your Say" subtitle="The parents’ own section: polls, suggestions, reports, recommendations and complaints. Teachers and students never see it."
        right={role === 'admin' && <Btn tone={settings.pollsOpen ? 'danger' : 'primary'} disabled={busy} onClick={() => run('updateSettings', { patch: { pollsOpen: !settings.pollsOpen } })}>{settings.pollsOpen ? 'Turn off' : 'Turn on'}</Btn>}>
        <p className="text-xs text-slate-700">{settings.pollsOpen ? <><Pill tone="green">On</Pill> Parents see the section now.</> : <><Pill>Off</Pill> Parents do not see the section. You can prepare polls{role === 'admin' ? ', then turn it on' : ''}.</>}</p>
      </Card>

      {result ? <Results poll={result} onBack={() => setShown(null)} /> : edit ? (
        <Card title={edit === 'new' ? 'New poll' : 'Change poll'}><PollEditor key={edit} start={polls.find((p) => p.id === edit)} locked={edit !== 'new' && count(edit) > 0} mySection={mySection} onDone={() => setEdit(null)} /></Card>
      ) : (
        <Card title="Polls" right={!readOnly && <Btn onClick={() => setEdit('new')}><Plus className="w-4 h-4" /> New poll</Btn>}>
          {polls.length === 0 ? <EmptyState icon={<Vote className="w-6 h-6" />} title="No polls yet" description={readOnly ? 'The administrators have not prepared one.' : 'Prepare one, look it over, then open it for parents.'} /> : (
            <ul className="divide-y divide-slate-100">
              {polls.map((p) => {
                const open = p.status === 'open' && (!p.closesOn || p.closesOn >= schoolDay());
                const live = pollIsOpen(p, settings);
                return (
                  <li key={p.id} className="py-3 space-y-2">
                    <div className="text-xs text-slate-600">
                      <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-slate-900 break-words min-w-0">{p.title}</span><Pill tone={live ? 'green' : 'slate'}>{live ? 'Open' : open ? 'Hidden while the section is off' : p.status === 'draft' ? 'Not opened yet' : 'Closed'}</Pill></div>
                      <div className="mt-0.5">{p.section || 'Whole school'} · {p.points} points · {count(p.id)} answered{p.closesOn ? ` · until ${shortDate(p.closesOn)}` : ''}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Btn tone="quiet" onClick={() => setShown(p.id)}>{count(p.id) ? 'See answers' : 'Look at it'}</Btn>
                      {!readOnly && <>
                        <Btn tone={open ? 'quiet' : 'primary'} disabled={busy} onClick={() => { if (open || p.announcedAt || window.confirm(`Open “${p.title}” and tell the parents${p.whatsapp ? ', by WhatsApp too' : ''}?`)) void run('setPollStatus', { id: p.id, open: !open }); }}>{open ? 'Close' : p.announcedAt ? 'Open again' : 'Open for parents'}</Btn>
                        <button aria-label={`Change ${p.title}`} onClick={() => setEdit(p.id)} className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><Pencil className="w-4 h-4" /></button>
                        <button aria-label={`Remove ${p.title}`} disabled={busy} onClick={() => { if (window.confirm(`Remove “${p.title}”${count(p.id) ? ` and its ${count(p.id)} answers` : ''}? This cannot be undone.`)) void run('deletePoll', { id: p.id }); }} className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
                      </>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      <Card title="Messages from parents" subtitle={mySection ? `What parents wrote about their children in the ${mySection}. Messages about the school go to the super admin.` : 'Suggestions, reports, recommendations and complaints.'} right={voices.length > 0 && <Btn tone="quiet" onClick={() => downloadCsv('messages-from-parents.csv', voiceRows(voices))}><Download className="w-4 h-4" /> Excel (CSV)</Btn>}>
        <div className="grid grid-cols-2 gap-3 max-w-md">
          <Field label="Kind"><select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}><option value="">All kinds</option>{VOICE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></Field>
          <Field label="Status"><select value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}><option value="new">New</option><option value="handled">Handled</option><option value="">All</option></select></Field>
        </div>
        {notes.length === 0 ? <p className="mt-4 text-xs text-slate-600">{voices.length ? 'Nothing here with this choice.' : 'No parent has written yet.'}</p> : <ul className="mt-2 divide-y divide-slate-100">{notes.map((v) => <Note key={v.id} v={v} readOnly={readOnly} />)}</ul>}
      </Card>
    </div>
  );
};
