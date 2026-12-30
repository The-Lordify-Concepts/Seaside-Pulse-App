import React, { useState } from 'react';
import { CheckCircle2, ChevronRight, MessageSquareHeart, Send, Vote } from 'lucide-react';
import { usePulse } from '../context/PulseContext';
import type { Poll, PollAnswer, VoiceKind } from '../types/pulse';
import { VOICE_KINDS, VOICE_POINTS, VOICE_POINTS_DAYS, voiceLabel } from '../../shared/voice';
import { shortDate } from '../../shared/calendar';
import { schoolDay } from '../../shared/oversight';
import { EmptyState } from './ui/AppStates';
import { Btn, Card, Field, inputCls, Pill } from './admin/ui';

/** The questions of a poll. Administrators see the same form as a preview. */
export const PollForm: React.FC<{ poll: Pick<Poll, 'id' | 'questions'>; preview?: boolean; onSend?: (a: PollAnswer['answers']) => void; onCancel?: () => void; busy?: boolean }> = ({ poll, preview, onSend, onCancel, busy }) => {
  const [a, setA] = useState<PollAnswer['answers']>({});
  const set = (id: string, v: number | number[] | string) => setA((x) => ({ ...x, [id]: v }));
  const option = 'flex items-center gap-2.5 min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-800 cursor-pointer has-[:checked]:border-[#0040A0] has-[:checked]:bg-blue-50';
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); onSend?.(a); }}>
      {poll.questions.map((q, i) => (
        <fieldset key={q.id} className="min-w-0">
          <legend className="text-sm font-semibold text-slate-900 mb-2">{i + 1}. {q.text}{q.optional && <span className="font-normal text-slate-600"> (optional)</span>}</legend>
          {q.kind === 'choice' && <div className="grid gap-2">{q.options!.map((o, n) => <label key={n} className={option}><input type="radio" required={!q.optional && !preview} name={`${poll.id}-${q.id}`} checked={a[q.id] === n} onChange={() => set(q.id, n)} className="h-4 w-4 shrink-0 accent-[#0040A0]" />{o}</label>)}</div>}
          {q.kind === 'many' && <div className="grid gap-2">{q.options!.map((o, n) => { const v = (a[q.id] as number[]) || []; return <label key={n} className={option}><input type="checkbox" checked={v.includes(n)} onChange={(e) => set(q.id, e.target.checked ? [...v, n] : v.filter((x) => x !== n))} className="h-4 w-4 shrink-0 accent-[#0040A0]" />{o}</label>; })}</div>}
          {q.kind === 'rating' && (
            <div>
              <div className="flex gap-2">{[1, 2, 3, 4, 5].map((n) => <label key={n} className="flex-1 max-w-[64px] min-h-[46px] inline-flex items-center justify-center rounded-lg border border-slate-200 font-bold text-slate-800 cursor-pointer relative has-[:checked]:bg-[#0040A0] has-[:checked]:text-white has-[:checked]:border-[#0040A0] focus-within:ring-2 focus-within:ring-[#0040A0] focus-within:ring-offset-1"><input type="radio" required={!q.optional && !preview} name={`${poll.id}-${q.id}`} checked={a[q.id] === n} onChange={() => set(q.id, n)} className="absolute inset-0 opacity-0 cursor-pointer" />{n}</label>)}</div>
              <div className="flex justify-between max-w-[352px] mt-1 text-xs text-slate-600"><span>Poor</span><span>Excellent</span></div>
            </div>
          )}
          {q.kind === 'text' && <textarea aria-label={q.text} rows={3} maxLength={1000} required={!q.optional && !preview} value={(a[q.id] as string) || ''} onChange={(e) => set(q.id, e.target.value)} className={inputCls} />}
        </fieldset>
      ))}
      {!preview && <div className="flex justify-end gap-2"><Btn type="button" tone="quiet" onClick={onCancel}>Not now</Btn><Btn type="submit" disabled={busy}><Send className="w-4 h-4" /> Send my answers</Btn></div>}
    </form>
  );
};

const WriteForm: React.FC = () => {
  const { currentFamily, students, run, busy } = usePulse();
  const [kind, setKind] = useState<VoiceKind>('suggestion');
  const [text, setText] = useState('');
  const [child, setChild] = useState('');
  const kids = students.filter((s) => s.familyId === currentFamily?.id && s.isActive !== false);
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const r = await run('sendVoice', { kind, text, studentId: child || undefined }); if (r.ok) { setText(''); setChild(''); } }}>
      <fieldset>
        <legend className="text-xs font-semibold text-slate-700 mb-1.5">What would you like to send?</legend>
        <div className="grid sm:grid-cols-2 gap-2">
          {VOICE_KINDS.map((k) => <label key={k.id} className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer has-[:checked]:border-[#0040A0] has-[:checked]:bg-blue-50"><input type="radio" name="voice-kind" checked={kind === k.id} onChange={() => setKind(k.id)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#0040A0]" /><span className="text-xs text-slate-600"><span className="block text-sm font-semibold text-slate-900">{k.label}</span>{k.hint}</span></label>)}
        </div>
      </fieldset>
      <Field label="What is it about?"><select value={child} onChange={(e) => setChild(e.target.value)} className={inputCls}><option value="">The school</option>{kids.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field label="Your message"><textarea required minLength={10} maxLength={3000} rows={5} value={text} onChange={(e) => setText(e.target.value)} className={inputCls} /></Field>
      <p className="text-xs text-slate-600 leading-relaxed">
        Your name is shown with your message. It is read by the school’s leaders{child ? ' and the admin of your child’s section' : ''}, not by teachers or other parents. If a child is in danger, please call the school at once.
      </p>
      <div className="flex justify-end"><Btn type="submit" disabled={busy}><Send className="w-4 h-4" /> Send to the school</Btn></div>
    </form>
  );
};

/** Have Your Say: only parents see this page, and only while the school has it switched on. */
export const VoiceView: React.FC = () => {
  const { polls, voices, settings, run, busy } = usePulse();
  const [openId, setOpenId] = useState<string | null>(null);
  if (!settings.pollsOpen) return <Card title="Have Your Say"><EmptyState icon={<MessageSquareHeart className="w-6 h-6" />} title="Closed at the moment" description="The school will tell you when this section opens again." /></Card>;
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Have Your Say</h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">Your opinion helps the school. Your family earns points for taking part, whatever you say.</p>
      </header>
      <Card title="Polls from the school" subtitle="Your name is shown with your answers to the school’s leaders. Teachers and other parents never see them.">
        {polls.length === 0 ? <p className="text-xs text-slate-600">There is no poll at the moment.</p> : (
          <ul className="divide-y divide-slate-100">
            {polls.map((p) => (
              <li key={p.id} className="py-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0 text-xs text-slate-600">
                    <div className="text-sm font-semibold text-slate-900 break-words">{p.title}</div>
                    <div>{p.questions.length} {p.questions.length === 1 ? 'question' : 'questions'} · {p.points} {p.points === 1 ? 'point' : 'points'} for your family{p.closesOn ? ` · until ${shortDate(p.closesOn)}` : ''}</div>
                  </div>
                  {p.answered ? <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800"><CheckCircle2 className="w-4 h-4" /> You have answered</span> : openId !== p.id && <Btn onClick={() => setOpenId(p.id)}>Answer</Btn>}
                </div>
                {openId === p.id && !p.answered && (
                  <div className="mt-4 rounded-xl border border-slate-200 p-3 sm:p-4">
                    {p.intro && <p className="text-sm text-slate-700 mb-4 whitespace-pre-line break-words">{p.intro}</p>}
                    <PollForm poll={p} busy={busy} onCancel={() => setOpenId(null)} onSend={async (answers) => { const r = await run('answerPoll', { pollId: p.id, answers }); if (r.ok) setOpenId(null); }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Write to the school" subtitle={`Send a suggestion, report, recommendation or complaint. The first one in ${VOICE_POINTS_DAYS} days earns your family ${VOICE_POINTS} points.`}><WriteForm /></Card>
      {voices.length > 0 && (
        <Card title="What you have sent">
          <ul className="divide-y divide-slate-100">
            {voices.map((v) => (
              <li key={v.id} className="py-3 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-slate-900">{voiceLabel(v.kind)}</span><span>{shortDate(schoolDay(v.at))}{v.studentName ? ` · about ${v.studentName}` : ''}</span><Pill tone={v.status === 'new' ? 'blue' : 'green'}>{v.status === 'new' ? 'Received' : 'Handled'}</Pill></div>
                <p className="mt-1 text-sm text-slate-700 whitespace-pre-line break-words">{v.text}</p>
                {v.reply && <div className="mt-2 rounded-lg bg-blue-50 p-3 text-sm text-slate-800 whitespace-pre-line break-words"><span className="block text-xs font-semibold text-blue-900">{v.handledBy}</span>{v.reply}</div>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
};

/** On the parent's first page while there is a poll they have not answered. */
export const PollInvite: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const { polls } = usePulse();
  const waiting = polls.filter((p) => !p.answered);
  if (!waiting.length) return null;
  return (
    <button onClick={onOpen} className="w-full text-left flex items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 hover:bg-blue-100">
      <Vote className="w-6 h-6 shrink-0 text-[#0040A0]" aria-hidden="true" />
      <span className="flex-1 min-w-0"><span className="block text-sm font-bold text-slate-900 break-words">{waiting.length === 1 ? waiting[0].title : `${waiting.length} polls are waiting for you`}</span><span className="block text-xs text-slate-700">The school asks for your opinion. Your family earns points.</span></span>
      <ChevronRight className="w-5 h-5 shrink-0 text-[#0040A0]" aria-hidden="true" />
    </button>
  );
};
