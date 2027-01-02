import { can } from '../../shared/access';
import React, { useState } from 'react';
import { SECTIONS, sortYearGroups } from '../../shared/school';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { 
  MessagePriority, 
  MessageChannel, 
  MessageAudienceType 
} from '../types/pulse';
import { 
  Send, 
  AlertTriangle, 
  Info, 
  User, 
  CheckCircle, 
  Smartphone, 
  Mail, 
  Bell, 
  Zap, 
  Filter,
  Lock,
  ShieldCheck,
  Users,
  BookOpen
} from 'lucide-react';
import { MessageInbox } from './MessageInbox';
import { AssignmentForm } from './AssignmentForm';
import { ClassMessageForm, ClassMessagesPanel, type Draft } from './ClassMessages';
import { Btn, Field, inputCls } from './admin/ui';
import { FormCard } from './ui/Form';
import { isLeader, myClassNames } from '../utils/permissions';
import { mayApprove } from '../../shared/messages';
import { classTeacherClasses, jobsOf, postSubjects } from '../../shared/teaching';
import { useMessagingAvailable } from '../lib/capabilities';

export const CommunicationCenter: React.FC = () => {
  const { currentUser } = useAuth();
  const messagingOn = useMessagingAvailable();
  const { 
    messages, 
    classMessages,
    currentFamily, 
    families, 
    classes,
    students,
    parents,
    teachers,
    busy,
    sendMessage, 
    markMessageRead, 
    acknowledgeMessage,
    triggerAutomatedAlert,
    mode
  } = usePulse();

  const role = currentUser?.role || 'parent';

  const mySection = role === 'section_admin' ? currentUser?.linkedEntities.section : undefined;
  const sections: string[] = mySection ? [mySection] : [...SECTIONS];
  const leads = isLeader(currentUser);
  const canCompose = leads && can(currentUser, 'sendMessages');
  const jobs = jobsOf(currentUser);
  const homeworkClasses = (can(currentUser, 'assignments') ? myClassNames(currentUser) : []).filter((c) => postSubjects(jobs, c).length > 0);
  const teaches = can(currentUser, 'assignments') && (role === 'teacher' || homeworkClasses.length > 0);

  const [filterPriority, setFilterPriority] = useState<string>('all');
  // a class teacher can write to the parents of the class; the school approves it first
  const ownClasses = role === 'teacher' ? classTeacherClasses(jobs).filter((c) => classes.some((x) => x.name === c)) : [];
  const mayWrite = ownClasses.length > 0 && can(currentUser, 'writeParents');
  const [draft, setDraft] = useState<Draft>({});
  const writeToParents = (d: Draft) => { setDraft(d); setComposing('parents'); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const [composing, setComposing] = useState<'message' | 'assignment' | 'parents' | null>(null);
  const showCompose = composing !== null;
  const setShowCompose = (open: boolean) => setComposing(open ? (canCompose ? 'message' : 'assignment') : null);

  // New message form state
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newPriority, setNewPriority] = useState<MessagePriority>('general');
  const [newAudience, setNewAudience] = useState<MessageAudienceType>(mySection ? 'section' : 'all');
  const [targetFilter, setTargetFilter] = useState(mySection || '');
  const yearGroups = sortYearGroups(students.filter((s) => s.isActive !== false).map((s) => s.yearGroup));
  const [selectedFamilyId, setSelectedFamilyId] = useState(families[0]?.id || '');
  const [selectedStudentId, setSelectedStudentId] = useState(students[0]?.id || '');
  const [selectedParentId, setSelectedParentId] = useState(parents[0]?.id || '');
  const [staffTarget, setStaffTarget] = useState(mySection ? `section:${mySection}` : ''); // '' = every teacher
  const [channels, setChannels] = useState<MessageChannel[]>(['app']);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [confirmPoints, setConfirmPoints] = useState(5);

  const toggleChannel = (ch: MessageChannel) => {
    if (ch === 'app') return; // App notification is mandatory
    if (channels.includes(ch)) {
      setChannels(channels.filter((c) => c !== ch));
    } else {
      setChannels([...channels, ch]);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newBody.trim()) return;

    let targetFamily = families.find((f) => f.id === selectedFamilyId);
    let targetStudent = students.find((s) => s.id === selectedStudentId);
    let targetParent = parents.find((p) => p.id === selectedParentId);

    if (newAudience === 'student' && targetStudent) {
      targetFamily = families.find((f) => f.id === targetStudent?.familyId);
    }
    if (newAudience === 'individual' && targetParent) {
      targetFamily = families.find((f) => f.id === targetParent?.familyId);
    }

    const matchedClass = classes.find((c) => c.name === targetFilter);

    const toStaff = newAudience === 'staff';
    const result = await sendMessage({
      sender: role === 'admin' ? 'The Seaside Schools Leadership' : `${currentUser?.name || 'Class Teacher'}`,
      targetAudience: newAudience,
      targetClassId: newAudience === 'class' ? matchedClass?.id : undefined,
      targetFilter: newAudience === 'year' || newAudience === 'class' || newAudience === 'section' ? targetFilter : toStaff && staffTarget.startsWith('section:') ? staffTarget.slice(8) : undefined,
      recipientStaffId: toStaff && staffTarget.startsWith('teacher:') ? staffTarget.slice(8) : undefined,
      recipientFamilyId: (newAudience === 'family' || newAudience === 'individual' || newAudience === 'student') ? targetFamily?.id : undefined,
      recipientParentId: newAudience === 'individual' ? selectedParentId : undefined,
      recipientStudentId: newAudience === 'student' ? selectedStudentId : undefined,
      recipientName: newAudience === 'student' 
        ? targetStudent?.name 
        : (newAudience === 'individual' ? targetParent?.name : targetFamily?.displayTitle),
      relatedStudentId: targetStudent?.id,
      relatedChildName: targetStudent?.name,
      title: newTitle.trim(),
      body: newBody.trim(),
      priority: newPriority,
      channels,
      actionRequired: needsConfirm && !toStaff,
      requiresAcknowledgement: needsConfirm && !toStaff,
      pointsOnAcknowledge: needsConfirm && !toStaff ? confirmPoints : 0
    });
    if (!result.ok) return; // keep what was written

    setNewTitle('');
    setNewBody('');
    setNeedsConfirm(false);
    setShowCompose(false);
  };

  const getPriorityBadge = (priority: MessagePriority) => {
    switch (priority) {
      case 'critical':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Critical Urgent
          </span>
        );
      case 'important':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded whitespace-nowrap">
            <Info className="w-3.5 h-3.5 shrink-0" />
            Important
          </span>
        );
      case 'personal':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded whitespace-nowrap">
            <User className="w-3.5 h-3.5 shrink-0" />
            Personal
          </span>
        );
      case 'general':
      default:
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded whitespace-nowrap">
            General
          </span>
        );
    }
  };

  const classMail = (ownClasses.length > 0 || leads) && <ClassMessagesPanel onWrite={mayWrite ? writeToParents : undefined} />;
  const approvalsFirst = classMessages.some((r) => mayApprove(r, currentUser)); // at the top, where it is seen at once

  return (
    <div className="space-y-6 sm:space-y-8">
      {approvalsFirst && classMail}
      {/* Header and Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 md:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
          <div>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-slate-900 mt-1">
              Messages from the school
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-2xl leading-relaxed">
              School-wide news, class notes and personal updates. Anything that needs your confirmation is marked clearly.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {leads && teaches && !showCompose && (
              <button onClick={() => setComposing('assignment')} className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 min-h-[44px] text-xs font-bold rounded-full border border-slate-200 bg-white text-slate-800 whitespace-nowrap"><BookOpen className="w-3.5 h-3.5" /> Send assignment</button>
            )}
            {mayWrite && !showCompose && (
              <button onClick={() => writeToParents({})} className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 min-h-[44px] text-xs font-bold rounded-full border border-slate-200 bg-white text-slate-800 whitespace-nowrap"><Users className="w-3.5 h-3.5" /> Write to parents</button>
            )}
            {(canCompose || (role === 'teacher' && (teaches || showCompose)) || (leads && showCompose)) && (
              <button
                onClick={() => setShowCompose(!showCompose)}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 min-h-[44px] text-xs font-bold text-white bg-indigo-600 rounded-full hover:bg-indigo-700 transition-colors  whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{showCompose ? 'Close' : role === 'teacher' ? 'Send assignment' : 'New message'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Priority & Channel Reference Strip */}
        <div className="mt-6 sm:mt-8 pt-5 sm:pt-6 border-t border-slate-100 grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg border border-rose-100 bg-rose-50/40">
            <div className="font-semibold text-rose-900 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0" />
              <span>Critical (Urgent)</span>
            </div>
            <p className="text-rose-700 mt-1 text-xs">Closures, security alerts, emergency announcements.</p>
          </div>
          <div className="p-3 rounded-lg border border-amber-100 bg-amber-50/40">
            <div className="font-semibold text-amber-900 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-600 shrink-0" />
              <span>Important</span>
            </div>
            <p className="text-amber-700 mt-1 text-xs">Exams, Open Day, deadlines, timetable updates.</p>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-600 shrink-0" />
              <span>General</span>
            </div>
            <p className="text-slate-600 mt-1 text-xs">Weekly newsletters, school events, achievements.</p>
          </div>
          <div className="p-3 rounded-lg border border-indigo-100 bg-indigo-50/40">
            <div className="font-semibold text-indigo-900 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />
              <span>Personal</span>
            </div>
            <p className="text-indigo-700 mt-1 text-xs">Late arrivals, points earned, individual reminders.</p>
          </div>
        </div>
      </div>

      {/* AUTOMATED TRIGGERS SIMULATOR (Administrative Testing Console) */}
      {role === 'admin' && mode === 'demo' && (
        <div className="bg-slate-900 text-white rounded-xl p-4 sm:p-6 border border-slate-800 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center border border-indigo-500/30 shrink-0">
                <Zap className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">
                  PULSE Automated Notification Triggers
                </h2>
                <p className="text-xs text-slate-500">
                  Simulate automated notifications dispatched by school rules and student milestones.
                </p>
              </div>
            </div>
            <span className="text-xs text-slate-500 font-mono self-start sm:self-auto">
              Administrator Console
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4">
            <button
              onClick={() => triggerAutomatedAlert('late_arrival')}
              className="text-left p-3 rounded-lg bg-slate-800 hover:bg-slate-700/80 border border-slate-700 transition-colors text-xs"
            >
              <div className="font-semibold text-amber-300 flex items-center justify-between">
                <span>Late-Arrival Alert</span>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              </div>
              <p className="text-slate-500 mt-1 text-xs">Dispatches personal notification & SMS reminder for morning tardiness.</p>
            </button>

            <button
              onClick={() => triggerAutomatedAlert('assignment_reminder')}
              className="text-left p-3 rounded-lg bg-slate-800 hover:bg-slate-700/80 border border-slate-700 transition-colors text-xs"
            >
              <div className="font-semibold text-blue-300 flex items-center justify-between">
                <span>Assignment 48h Reminder</span>
                <Info className="w-3.5 h-3.5 shrink-0" />
              </div>
              <p className="text-slate-500 mt-1 text-xs">Sends proactive notice before project deadline to encourage points.</p>
            </button>

            <button
              onClick={() => triggerAutomatedAlert('event_reminder')}
              className="text-left p-3 rounded-lg bg-slate-800 hover:bg-slate-700/80 border border-slate-700 transition-colors text-xs"
            >
              <div className="font-semibold text-purple-300 flex items-center justify-between">
                <span>Event Reminder</span>
                <Bell className="w-3.5 h-3.5 shrink-0" />
              </div>
              <p className="text-slate-500 mt-1 text-xs">Broadcasts reminder for upcoming STEM Fair & parent attendance points.</p>
            </button>

            <button
              onClick={() => triggerAutomatedAlert('milestone_congratulations')}
              className="text-left p-3 rounded-lg bg-slate-800 hover:bg-slate-700/80 border border-slate-700 transition-colors text-xs"
            >
              <div className="font-semibold text-emerald-300 flex items-center justify-between">
                <span>Milestone Celebration</span>
                <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              </div>
              <p className="text-slate-500 mt-1 text-xs">Congratulates family upon surpassing Impact Score milestone.</p>
            </button>
          </div>
        </div>
      )}

      {/* DISPATCH / COMPOSE COMPONENT */}
      {composing === 'assignment' && <AssignmentForm classNames={homeworkClasses} onDone={() => setShowCompose(false)} />}
      {composing === 'parents' && <ClassMessageForm key={JSON.stringify(draft)} classNames={ownClasses} draft={draft} onDone={() => setShowCompose(false)} />}
      {composing === 'message' && canCompose && (
        <FormCard title="New message" subtitle="Choose who gets it, then write" icon={Send} onClose={() => setShowCompose(false)}>
          <form onSubmit={handleSendMessage} className="space-y-4 sm:space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
              {/* Audience */}
              <Field label="Who gets it?">
                <select
                  value={newAudience}
                  onChange={(e) => {
                    const next = e.target.value as MessageAudienceType;
                    setNewAudience(next);
                    // start from a real choice, so a message never goes to a group that is not on the list
                    if (next === 'year') setTargetFilter(yearGroups[0] || '');
                    if (next === 'class') setTargetFilter(classes[0]?.name || '');
                    if (next === 'section') setTargetFilter(sections[0]);
                  }}
                  className={inputCls}
                >
                  {!mySection && <option value="all">The whole school</option>}
                  <option value="section">{mySection ? 'All parents in my section' : 'Parents in one section'}</option>
                  <option value="staff">Teachers</option>
                  <option value="year">Specific Year Group</option>
                  <option value="class">Specific Class</option>
                  <option value="family">Specific Family</option>
                  <option value="individual">Specific Parent</option>
                  <option value="student">Specific Student</option>
                </select>
              </Field>

              {newAudience === 'section' && !mySection && (
                <Field label="Select Section">
                  <select value={targetFilter} onChange={(e) => setTargetFilter(e.target.value)} className={inputCls}>{sections.map((s) => <option key={s}>{s}</option>)}</select>
                </Field>
              )}
              {newAudience === 'staff' && (
                <Field label="Which teachers?">
                  <select value={staffTarget} onChange={(e) => setStaffTarget(e.target.value)} className={inputCls}>
                    {!mySection && <option value="">Every teacher in the school</option>}
                    {sections.map((s) => <option key={s} value={`section:${s}`}>All {s} teachers</option>)}
                    <optgroup label="One teacher">{teachers.map((t) => <option key={t.id} value={`teacher:${t.id}`}>{t.name}</option>)}</optgroup>
                  </select>
                </Field>
              )}

              {/* Conditional Target Filter for Year or Class */}
              {newAudience === 'year' && (
                <Field label="Year group">
                  <select
                    value={targetFilter}
                    onChange={(e) => setTargetFilter(e.target.value)}
                    className={inputCls}
                  >
                    {yearGroups.length === 0 && <option value="">No students yet</option>}
                    {yearGroups.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </Field>
              )}

              {newAudience === 'class' && (
                <Field label="Class">
                  <select
                    value={targetFilter}
                    onChange={(e) => setTargetFilter(e.target.value)}
                    className={inputCls}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name} ({c.yearGroup} · {c.studentIds.length} pupils)
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              {newAudience === 'family' && (
                <Field label="Family">
                  <select
                    value={selectedFamilyId}
                    onChange={(e) => setSelectedFamilyId(e.target.value)}
                    className={inputCls}
                  >
                    {families.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.displayTitle} ({f.parentNames})
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              {newAudience === 'individual' && (
                <Field label="Parent">
                  <select
                    value={selectedParentId}
                    onChange={(e) => setSelectedParentId(e.target.value)}
                    className={inputCls}
                  >
                    {parents.map((p) => {
                      const fam = families.find((f) => f.id === p.familyId);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.relationship ? `${p.relationship} · ` : ''}{fam?.displayTitle})
                        </option>
                      );
                    })}
                  </select>
                </Field>
              )}

              {newAudience === 'student' && (
                <Field label="Student">
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className={inputCls}
                  >
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.className} · {s.yearGroup})
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              {/* Priority */}
              <Field label="How important is it?">
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as MessagePriority)}
                  className={inputCls}
                >
                  <option value="general">General news</option>
                  <option value="important">Important (exams, deadlines)</option>
                  <option value="critical">Critical (emergencies)</option>
                  <option value="personal">Personal (one child)</option>
                </select>
              </Field>
            </div>

            {/* Channels Multi-Select */}
            <div>
              <label className="block text-sm font-bold text-slate-900 mb-2">
                How it is sent
              </label>
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 text-xs">
                <label className="pick pick-on flex items-center gap-2.5 rounded-lg p-3.5">
                  <input type="checkbox" checked disabled className="rounded text-indigo-600" />
                  <Bell className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span className="font-medium text-slate-800">In the app (always)</span>
                </label>

                {messagingOn && (<label 
                  onClick={() => toggleChannel('whatsapp')}
                  className={`pick flex items-center gap-2.5 rounded-lg p-3.5 ${
                    channels.includes('whatsapp')
                      ? 'pick-on font-bold text-slate-950'
                      : 'text-slate-700'
                  }`}
                >
                  <input 
                    type="checkbox" 
                    checked={channels.includes('whatsapp')} 
                    onChange={() => {}} 
                    className="rounded text-indigo-600 pointer-events-none" 
                  />
                  <Smartphone className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                  <span>WhatsApp (people who agreed to alerts)</span>
                </label>)}

                <label className="flex items-center gap-2.5 rounded-lg border-2 border-dashed border-slate-300 p-3.5 text-slate-600">
                  <input type="checkbox" disabled className="rounded" />
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>Email (coming soon)</span>
                </label>
              </div>
            </div>

            {/* Message Title & Body */}
            <Field label="Title">
              <input
                type="text"
                required
                placeholder="Science Fair on Friday"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className={inputCls}
              />
            </Field>

            <Field label="Message">
              <textarea
                rows={4}
                required
                placeholder="Write your message..."
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                className={inputCls}
              />
            </Field>

            {newAudience !== 'staff' && <div className="form-track rounded-xl p-4 space-y-3">
              <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                <input type="checkbox" role="switch" checked={needsConfirm} onChange={(e) => setNeedsConfirm(e.target.checked)} className="mt-0.5 rounded text-indigo-600" />
                <span>
                  <span className="font-semibold">Ask parents to confirm</span>
                  <span className="block text-slate-500">Each family sees a Confirm button. Confirming is recorded and earns the family participation points.</span>
                </span>
              </label>
              {needsConfirm && (
                <div className="flex items-center gap-2 pl-6 text-xs text-slate-700">
                  <label htmlFor="confirm-points" className="font-medium">Points for confirming</label>
                  <input
                    id="confirm-points"
                    type="number"
                    min={0}
                    max={10}
                    value={confirmPoints}
                    onChange={(e) => setConfirmPoints(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
                    className="w-20 min-h-[46px] rounded-md text-center"
                  />
                  <span className="text-slate-500">(0 to 10)</span>
                </div>
              )}
            </div>}

            <div className="flex flex-wrap justify-end gap-2.5"><Btn type="button" tone="quiet" onClick={() => setShowCompose(false)}>Cancel</Btn><Btn type="submit" disabled={busy}><Send className="h-4 w-4" /> Send message</Btn></div>
          </form>
        </FormCard>
      )}

      {!approvalsFirst && classMail}

      {/* MESSAGES: the server already limits this to what the signed-in person may see */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900">Message history</h2>
          <p className="text-xs text-slate-500">Everything sent to you, kept in one place.</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Filter className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <label className="sr-only" htmlFor="priority-filter">Filter by priority</label>
          <select
            id="priority-filter"
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            className="text-xs p-2 rounded-lg border border-slate-200 bg-white text-slate-700 w-full sm:w-auto"
          >
            <option value="all">All priorities</option>
            <option value="critical">Urgent</option>
            <option value="important">Important</option>
            <option value="general">General</option>
            <option value="personal">Personal</option>
          </select>
        </div>
      </div>
      <MessageInbox priorityFilter={filterPriority} />
    </div>
  );
};
