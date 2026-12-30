import React, { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { usePulse } from '../context/PulseContext';
import { useMessagingAvailable } from '../lib/capabilities';
import { Btn, Field, inputCls } from './admin/ui';

/** The one thing teachers send home: the day's assignment, to a whole class. */
export const AssignmentForm: React.FC<{ classNames: string[]; onDone: () => void }> = ({ classNames, onDone }) => {
  const { run, busy } = usePulse();
  const whatsapp = useMessagingAvailable();
  const [className, setClassName] = useState(classNames[0] || '');
  const [subject, setSubject] = useState('');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [dueOn, setDueOn] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run('sendAssignment', { className, subject, title, details, dueOn: dueOn || undefined });
    if (r.ok) onDone();
  };

  return (
    <section className="bg-white rounded-xl border border-indigo-200 p-4 sm:p-6 shadow-md">
      <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"><BookOpen className="w-4 h-4 text-[#0040A0]" /> Send an assignment</h2>
      <p className="text-xs text-slate-500 mt-1 mb-4">
        Every student in the class and their parents see it in PULSE{whatsapp ? '. It is also sent to the WhatsApp of parents who agreed to alerts' : ''}.
      </p>
      {classNames.length === 0 ? <p className="text-sm text-slate-600">You have no class yet. Please ask the school office to assign one.</p> : (
        <form onSubmit={submit} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Class"><select value={className} onChange={(e) => setClassName(e.target.value)} className={inputCls}>{classNames.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Subject"><input required maxLength={60} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Mathematics" className={inputCls} /></Field>
            <Field label="Due date (optional)"><input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Assignment"><input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Workbook page 24, questions 1 to 10" className={inputCls} /></Field>
          <Field label="Instructions (optional)"><textarea rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} className={inputCls} /></Field>
          <div className="flex justify-end gap-2">
            <Btn type="button" tone="quiet" onClick={onDone}>Cancel</Btn>
            <Btn type="submit" disabled={busy || !className || !subject.trim() || !title.trim()}>Send assignment</Btn>
          </div>
        </form>
      )}
    </section>
  );
};
