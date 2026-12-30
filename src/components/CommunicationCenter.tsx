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
  ShieldCheck
} from 'lucide-react';
import { MessageInbox } from './MessageInbox';
import { AssignmentForm } from './AssignmentForm';
import { Field, inputCls } from './admin/ui';
import { isLeader } from '../utils/permissions';
import { useMessagingAvailable } from '../lib/capabilities';

export const CommunicationCenter: React.FC = () => {
  const { currentUser } = useAuth();
  const messagingOn = useMessagingAvailable();
  const { 
    messages, 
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
  const assignedClasses = currentUser?.linkedEntities.assignedClasses || [];

  const mySection = role === 'section_admin' ? currentUser?.linkedEntities.section : undefined;
  const sections: string[] = mySection ? [mySection] : [...SECTIONS];
  const canCompose = isLeader(currentUser);
  const myClasses = role === 'teacher' ? assignedClasses : [];

  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [showCompose, setShowCompose] = useState<boolean>(false);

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
          <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Critical Urgent
          </span>
        );
      case 'important':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded whitespace-nowrap">
            <Info className="w-3.5 h-3.5 shrink-0" />
            Important
          </span>
        );
      case 'personal':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded whitespace-nowrap">
            <User className="w-3.5 h-3.5 shrink-0" />
            Personal
          </span>
        );
      case 'general':
      default:
        return (
          <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded whitespace-nowrap">
            General
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header and Controls */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 md:p-8 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
          <div>
            <div className="flex items-center gap-2 text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-indigo-600">
              <span>Communication centre</span>
              <span aria-hidden="true">·</span>
              <span>Your inbox</span>
            </div>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-slate-900 mt-1">
              Messages from the school
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-2xl leading-relaxed">
              School-wide news, class notes and personal updates. Anything that needs your confirmation is marked clearly.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {(canCompose || role === 'teacher') && (
              <button
                onClick={() => setShowCompose(!showCompose)}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-xs whitespace-nowrap"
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
            <p className="text-rose-700 mt-1 text-[11px] sm:text-xs">Closures, security alerts, emergency announcements.</p>
          </div>
          <div className="p-3 rounded-lg border border-amber-100 bg-amber-50/40">
            <div className="font-semibold text-amber-900 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-600 shrink-0" />
              <span>Important</span>
            </div>
            <p className="text-amber-700 mt-1 text-[11px] sm:text-xs">Exams, Open Day, deadlines, timetable updates.</p>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-600 shrink-0" />
              <span>General</span>
            </div>
            <p className="text-slate-600 mt-1 text-[11px] sm:text-xs">Weekly newsletters, school events, achievements.</p>
          </div>
          <div className="p-3 rounded-lg border border-indigo-100 bg-indigo-50/40">
            <div className="font-semibold text-indigo-900 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />
              <span>Personal</span>
            </div>
            <p className="text-indigo-700 mt-1 text-[11px] sm:text-xs">Late arrivals, points earned, individual reminders.</p>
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
                <p className="text-xs text-slate-400">
                  Simulate automated notifications dispatched by school rules and student milestones.
                </p>
              </div>
            </div>
            <span className="text-[11px] sm:text-xs text-slate-400 font-mono self-start sm:self-auto">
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
              <p className="text-slate-400 mt-1 text-[11px]">Dispatches personal notification & SMS reminder for morning tardiness.</p>
            </button>

            <button
              onClick={() => triggerAutomatedAlert('assignment_reminder')}
              className="text-left p-3 rounded-lg bg-slate-800 hover:bg-slate-700/80 border border-slate-700 transition-colors text-xs"
            >
              <div className="font-semibold text-blue-300 flex items-center justify-between">
                <span>Assignment 48h Reminder</span>
                <Info className="w-3.5 h-3.5 shrink-0" />
              </div>
              <p className="text-slate-400 mt-1 text-[11px]">Sends proactive notice before project deadline to encourage points.</p>
            </button>

            <button
              onClick={() => triggerAutomatedAlert('event_reminder')}
              className="text-left p-3 rounded-lg bg-slate-800 hover:bg-slate-700/80 border border-slate-700 transition-colors text-xs"
            >
              <div className="font-semibold text-purple-300 flex items-center justify-between">
                <span>Event Reminder</span>
                <Bell className="w-3.5 h-3.5 shrink-0" />
              </div>
              <p className="text-slate-400 mt-1 text-[11px]">Broadcasts reminder for upcoming STEM Fair & parent attendance points.</p>
            </button>

            <button
              onClick={() => triggerAutomatedAlert('milestone_congratulations')}
              className="text-left p-3 rounded-lg bg-slate-800 hover:bg-slate-700/80 border border-slate-700 transition-colors text-xs"
            >
              <div className="font-semibold text-emerald-300 flex items-center justify-between">
                <span>Milestone Celebration</span>
                <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              </div>
              <p className="text-slate-400 mt-1 text-[11px]">Congratulates family upon surpassing Impact Score milestone.</p>
            </button>
          </div>
        </div>
      )}

      {/* DISPATCH / COMPOSE COMPONENT */}
      {showCompose && role === 'teacher' && <AssignmentForm classNames={myClasses} onDone={() => setShowCompose(false)} />}
      {showCompose && canCompose && (
        <div className="bg-white rounded-xl border border-indigo-200 p-4 sm:p-6 md:p-8 shadow-md">
          <div className="flex items-center justify-between pb-3 sm:pb-4 border-b border-slate-100 mb-5 sm:mb-6">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <Send className="w-4 h-4 text-indigo-600" />
              <span>New message</span>
            </h2>
            <button
              onClick={() => setShowCompose(false)}
              className="text-slate-400 hover:text-slate-600 text-sm p-1"
            >
              ✕ Cancel
            </button>
          </div>

          <form onSubmit={handleSendMessage} className="space-y-4 sm:space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
              {/* Audience */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Target Audience
                </label>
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
                  className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-white focus:ring-2 focus:ring-indigo-500"
                >
                  {!mySection && <option value="all">Whole School (All Families & Students)</option>}
                  <option value="section">{mySection ? 'All parents in my section' : 'Parents in one section'}</option>
                  <option value="staff">Teachers</option>
                  <option value="year">Specific Year Group</option>
                  <option value="class">Specific Class</option>
                  <option value="family">Specific Family</option>
                  <option value="individual">Specific Parent</option>
                  <option value="student">Specific Student</option>
                </select>
              </div>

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
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Year Group
                  </label>
                  <select
                    value={targetFilter}
                    onChange={(e) => setTargetFilter(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-white focus:ring-2 focus:ring-indigo-500"
                  >
                    {yearGroups.length === 0 && <option value="">No students yet</option>}
                    {yearGroups.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
              )}

              {newAudience === 'class' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Class
                  </label>
                  <select
                    value={targetFilter}
                    onChange={(e) => setTargetFilter(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-white focus:ring-2 focus:ring-indigo-500"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name} ({c.yearGroup} · {c.studentIds.length} pupils)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {newAudience === 'family' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Target Family
                  </label>
                  <select
                    value={selectedFamilyId}
                    onChange={(e) => setSelectedFamilyId(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-white focus:ring-2 focus:ring-indigo-500"
                  >
                    {families.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.displayTitle} ({f.parentNames})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {newAudience === 'individual' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Target Parent
                  </label>
                  <select
                    value={selectedParentId}
                    onChange={(e) => setSelectedParentId(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-white focus:ring-2 focus:ring-indigo-500"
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
                </div>
              )}

              {newAudience === 'student' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Target Student
                  </label>
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-white focus:ring-2 focus:ring-indigo-500"
                  >
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.className} · {s.yearGroup})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Priority */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Priority Level
                </label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as MessagePriority)}
                  className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-white focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="general">General (Routine news & updates)</option>
                  <option value="important">Important (Deadlines, exams, Open Day)</option>
                  <option value="critical">Critical (Emergency & security)</option>
                  <option value="personal">Personal (Child-specific)</option>
                </select>
              </div>
            </div>

            {/* Channels Multi-Select */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Delivery Channels
              </label>
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 text-xs">
                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-not-allowed">
                  <input type="checkbox" checked disabled className="rounded text-indigo-600" />
                  <Bell className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span className="font-medium text-slate-800">App Notification (Saved in History)</span>
                </label>

                {messagingOn && (<label 
                  onClick={() => toggleChannel('whatsapp')}
                  className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                    channels.includes('whatsapp')
                      ? 'border-indigo-400 bg-indigo-50/60 text-indigo-900 font-semibold'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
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

                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed">
                  <input type="checkbox" disabled className="rounded" />
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>Email (coming soon)</span>
                </label>
              </div>
            </div>

            {/* Message Title & Body */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Title
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Science Fair Schedule Confirmation or Emergency Weather Protocol"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full text-xs p-2.5 sm:p-3 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Message Content
              </label>
              <textarea
                rows={4}
                required
                placeholder="Write your message..."
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                className="w-full text-xs p-2.5 sm:p-3 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {newAudience !== 'staff' && <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 sm:p-4 space-y-2">
              <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                <input type="checkbox" checked={needsConfirm} onChange={(e) => setNeedsConfirm(e.target.checked)} className="mt-0.5 rounded text-indigo-600" />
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
                    className="w-16 p-1.5 rounded-md border border-slate-200 text-center"
                  />
                  <span className="text-slate-500">(0 to 10)</span>
                </div>
              )}
            </div>}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCompose(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg text-center"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-xs text-center"
              >
                Send message
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MESSAGES: the server already limits this to what the signed-in person may see */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900">Message history</h2>
          <p className="text-xs text-slate-500">Everything sent to you, kept in one place.</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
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
