import React, { useMemo, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Info, Inbox, MailOpen, MessageSquareReply, Send, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { KIND_LABEL, hasFamilyAcknowledged, isReadBy, messageKind, needsConfirmationFrom, normalizePriority } from '../../shared/messages';
import { isLeader } from '../utils/permissions';
import type { Message } from '../types/pulse';
import { EmptyState } from './ui/AppStates';
import { Btn } from './admin/ui';

const PAGE = 30;

type Tab = 'all' | 'action' | 'unread' | 'sent' | 'replies';

const PRIORITY_STYLE: Record<string, string> = {
  critical: 'text-rose-700 bg-rose-50 border-rose-200',
  important: 'text-amber-700 bg-amber-50 border-amber-200',
  personal: 'text-indigo-700 bg-indigo-50 border-indigo-200',
  general: 'text-slate-700 bg-slate-100 border-slate-200'
};

const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

export const MessageInbox: React.FC<{ priorityFilter: string }> = ({ priorityFilter }) => {
  const { currentUser } = useAuth();
  const { messages, families, students, classes, markMessageRead, acknowledgeMessage, replyToMessage, busy } = usePulse();
  const role = currentUser?.role || 'parent';
  const staff = role === 'teacher' || isLeader(currentUser);
  const ctx = useMemo(() => ({ families, students, classes }), [families, students, classes]);
  const familyId = currentUser?.linkedEntities.familyId;

  const [tab, setTab] = useState<Tab>('all');
  const [limit, setLimit] = useState(PAGE);
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  const user = currentUser as unknown as Parameters<typeof isReadBy>[1];
  const isMine = (m: Message) => !!currentUser && m.senderId === currentUser.id;

  const counts = useMemo(
    () => ({
      action: messages.filter((m) => needsConfirmationFrom(m, user, ctx)).length,
      unread: messages.filter((m) => !isReadBy(m, user)).length,
      sent: messages.filter((m) => isMine(m) && m.senderRole !== 'parent').length,
      replies: messages.filter((m) => m.senderRole === 'parent').length
    }),
    [messages, user, ctx]
  );

  const shown = messages.filter((m) => {
    if (priorityFilter !== 'all' && normalizePriority(m.priority) !== priorityFilter) return false;
    if (tab === 'action') return needsConfirmationFrom(m, user, ctx);
    if (tab === 'unread') return !isReadBy(m, user);
    if (tab === 'sent') return isMine(m) && m.senderRole !== 'parent';
    if (tab === 'replies') return m.senderRole === 'parent';
    return true;
  });

  const tabs: { id: Tab; label: string; count?: number; show: boolean; alert?: boolean }[] = [
    { id: 'all', label: role === 'parent' ? 'Family inbox' : role === 'student' ? 'My messages' : 'All messages', show: true },
    { id: 'action', label: 'Needs confirmation', count: counts.action, show: role === 'parent', alert: true },
    { id: 'unread', label: 'Unread', count: counts.unread, show: true },
    { id: 'sent', label: 'Sent by me', count: counts.sent, show: staff },
    { id: 'replies', label: 'Family replies', count: counts.replies, show: staff }
  ];

  const sendReply = async (id: string) => {
    const res = await replyToMessage(id, replyText);
    if (res.ok) {
      setReplyFor(null);
      setReplyText('');
    }
  };

  const emptyCopy: Record<Tab, { title: string; text: string }> = {
    all: { title: 'No messages yet', text: 'Announcements, class news and notes from the school will appear here.' },
    action: { title: 'Nothing to confirm', text: 'You are all caught up. Messages that need a quick confirmation will show here.' },
    unread: { title: 'All read', text: 'You have read everything that has been sent to you.' },
    sent: { title: 'Nothing sent yet', text: 'Messages you send will be kept here with their confirmation status.' },
    replies: { title: 'No replies yet', text: 'When families reply to your messages, their replies will show here.' }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs">
      <div className="flex gap-1 overflow-x-auto px-3 pt-3 border-b border-slate-100" role="tablist" aria-label="Message folders">
        {tabs.filter((t) => t.show).map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => { setTab(t.id); setLimit(PAGE); }}
            className={`shrink-0 px-3 py-2.5 text-xs font-semibold border-b-2 -mb-px transition-colors ${
              tab === t.id ? 'border-[#0040A0] text-[#0040A0]' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
            {!!t.count && (
              <span className={`ml-1.5 px-1.5 rounded-full text-[10px] font-mono ${t.alert ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>{t.count}</span>
            )}
          </button>
        ))}
      </div>

      <div className="divide-y divide-slate-100">
        {shown.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={<Inbox className="w-6 h-6" />} title={emptyCopy[tab].title} description={emptyCopy[tab].text} />
          </div>
        ) : (
          shown.slice(0, limit).map((m) => {
            const kind = messageKind(m);
            const pr = normalizePriority(m.priority);
            const needs = needsConfirmationFrom(m, user, ctx);
            const confirmed = role === 'parent' && m.requiresAcknowledgement && hasFamilyAcknowledged(m, familyId);
            const unread = !isReadBy(m, user);
            const acks = m.acknowledgements || [];
            const reward = m.pointsOnAcknowledge ?? 0;
            return (
              <article
                key={m.id}
                onClick={() => unread && markMessageRead(m.id)}
                className={`p-4 sm:p-5 space-y-2.5 ${needs ? 'bg-amber-50/50' : unread ? 'bg-indigo-50/30' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-semibold ${PRIORITY_STYLE[pr]}`}>
                    {pr === 'critical' ? <AlertTriangle className="w-3 h-3" /> : pr === 'personal' ? <User className="w-3 h-3" /> : <Info className="w-3 h-3" />}
                    {pr === 'critical' ? 'Urgent' : pr[0].toUpperCase() + pr.slice(1)}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">{KIND_LABEL[kind]}</span>
                  {unread && <span className="inline-flex items-center gap-1 text-indigo-700 font-semibold"><span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />New</span>}
                  <span className="ml-auto">{m.sender} · {when(m.sentAt)}</span>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-slate-900">{m.title}</h3>
                  <p className="mt-1 text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{m.body}</p>
                  {m.recipientName && m.targetAudience !== 'all' && staff && (
                    <p className="mt-1 text-[11px] text-slate-500">To: {m.recipientName}</p>
                  )}
                </div>

                {needs && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-amber-900 leading-relaxed">
                      <div className="font-bold">Please confirm you have read this</div>
                      <div>{reward > 0 ? `Your family earns +${reward} participation points when you confirm.` : 'The school is waiting for your confirmation.'}</div>
                    </div>
                    <button
                      disabled={busy}
                      onClick={(e) => { e.stopPropagation(); void acknowledgeMessage(m.id); }}
                      className="min-h-[44px] px-5 rounded-lg bg-[#0040A0] hover:bg-[#003080] disabled:opacity-60 text-white text-sm font-semibold shadow-xs whitespace-nowrap"
                    >
                      {reward > 0 ? `Confirm and earn +${reward}` : 'Confirm'}
                    </button>
                  </div>
                )}

                {confirmed && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" /> Confirmed{reward > 0 ? ` · +${reward} points recorded for your family` : ''}
                  </div>
                )}

                {staff && m.requiresAcknowledgement && isMine(m) || (isLeader(currentUser) && m.requiresAcknowledgement) ? (
                  <div className="text-xs text-slate-600 rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <MailOpen className="w-3.5 h-3.5" /> {acks.length} {acks.length === 1 ? 'family has' : 'families have'} confirmed
                    </div>
                    {acks.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5">
                        {acks.slice(0, 8).map((a) => (
                          <li key={a.familyId + a.at}>{a.byName} · {when(a.at)}</li>
                        ))}
                        {acks.length > 8 && <li>and {acks.length - 8} more</li>}
                      </ul>
                    )}
                  </div>
                ) : null}

                {role === 'parent' && kind !== 'reply' && kind !== 'automated' && m.senderRole !== 'parent' && (
                  replyFor === m.id ? (
                    <form
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={(e) => { e.preventDefault(); void sendReply(m.id); }}
                      className="space-y-2"
                    >
                      <label className="sr-only" htmlFor={`reply-${m.id}`}>Your reply</label>
                      <textarea
                        id={`reply-${m.id}`}
                        autoFocus
                        rows={3}
                        maxLength={2000}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Write a short reply to the school…"
                        className="w-full text-sm p-3 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0]"
                      />
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setReplyFor(null)} className="px-3 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg">Cancel</button>
                        <button type="submit" disabled={busy || !replyText.trim()} className="px-4 py-2 text-xs font-semibold text-white bg-[#0040A0] rounded-lg disabled:opacity-50 flex items-center gap-1.5">
                          <Send className="w-3.5 h-3.5" /> Send reply
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      onClick={(e) => { e.stopPropagation(); setReplyFor(m.id); setReplyText(''); }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0040A0] hover:underline"
                    >
                      <MessageSquareReply className="w-3.5 h-3.5" /> Reply
                    </button>
                  )
                )}
              </article>
            );
          })
        )}
      </div>
      {shown.length > limit && <div className="p-4 text-center border-t border-slate-100"><Btn tone="quiet" onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit} left)</Btn></div>}
      <div className="px-4 py-2.5 text-[11px] text-slate-500 flex items-center gap-1.5 border-t border-slate-100">
        <Bell className="w-3 h-3" /> {messages.length} message{messages.length === 1 ? '' : 's'} in your history
      </div>
    </div>
  );
};
