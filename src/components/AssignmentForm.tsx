import React, { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { usePulse } from '../context/PulseContext';
import { useMessagingAvailable } from '../lib/capabilities';
import { useAuth } from '../context/AuthContext';
import { homeworkSubjects, jobsOf, postSubjects } from '../../shared/teaching';
import { Btn, Field, inputCls } from './admin/ui';
import { FormCard } from './ui/Form';

/** The one thing teachers send home: the day's assignment, to a whole class. */
export const AssignmentForm: React.FC<{ classNames: string[]; onDone: () => void }> = ({ classNames, onDone }) => {
  const { run, busy, settings, teachers, classTeam } = usePulse();
  const jobs = jobsOf(useAuth().currentUser);
  const whatsapp = useMessagingAvailable();
  const [className, setClassName] = useState(classNames[0] || '');
  const [picked, setSubject] = useState('');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [dueOn, setDueOn] = useState('');

  // a subject teacher chooses from their own subjects in this class; the class teacher, from the whole list
  const mine = postSubjects(jobs, className);
  const choices = mine === 'any' ? settings.subjects : mine;
  const subject = choices.length === 1 ? choices[0] : choices.includes(picked) ? picked : '';

  const ticks = homeworkSubjects(jobs, className);
  const mineToTick = ticks === 'any' || ticks.includes(subject);
  const ticker = [...new Set([...teachers.filter((t) => t.isActive !== false && t.teaching?.some((x) => x.className === className && x.subject === subject)).map((t) => t.name), ...classTeam.filter((m) => m.className === className && m.subject === subject).map((m) => m.name)])];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run('sendAssignment', { className, subject, title, details, dueOn: dueOn || undefined });
    if (r.ok) onDone();
  };

  return (
    <FormCard title="Send an assignment" icon={BookOpen} onClose={onDone} subtitle={`Every student in the class and their parents see it${whatsapp ? '. It is also sent to the WhatsApp of parents who agreed' : ''}.`}>
      {classNames.length === 0 ? <p className="text-sm text-slate-600">You have no subject to set homework in yet. Please ask the school office to add the subjects you teach.</p> : (
        <form onSubmit={submit} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Class"><select value={className} onChange={(e) => setClassName(e.target.value)} className={inputCls}>{classNames.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Subject"><select required value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls}>{choices.length !== 1 && <option value="">Choose…</option>}{choices.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Due date (optional)"><input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Assignment"><input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Workbook page 24, questions 1 to 10" className={inputCls} /></Field>
          <Field label="Instructions (optional)"><textarea rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} className={inputCls} /></Field>
          {subject && !mineToTick && <p role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-800">{ticker.length ? `${ticker.join(' and ')} will tick who did it.` : `No one is recorded as the ${subject} teacher of ${className} yet, so nobody can tick it. Please tell the school office.`}</p>}
          <div className="flex justify-end gap-2">
            <Btn type="button" tone="quiet" onClick={onDone}>Cancel</Btn>
            <Btn type="submit" disabled={busy || !className || !subject.trim() || !title.trim()}>Send assignment</Btn>
          </div>
        </form>
      )}
    </FormCard>
  );
};
