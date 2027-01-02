import { can } from '../../shared/access';
import { canOpen } from '../utils/permissions';
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import {
  Star,
  CheckCircle2,
  Award,
  Flame,
  MessageSquare,
  ArrowRight
} from 'lucide-react';
import { BadgeWall } from './ui/Visuals';
import { Chip, CountUp, NewPoints, QuickActions, StatTile, ToneCard, WeekBars } from './ui/Kit';
import { Heart, Scale, ScrollText, TrendingUp } from 'lucide-react';
import { AchievementBadge, BADGE_META, badgeProgress, firstLevelProgress } from './ui/Recognition';
import { awardsInTerm, badgesFor, STUDENT_BADGES } from '../../shared/badges';
import { effectivePoints } from '../../shared/points';
import { EditableAvatar } from './PhotoDialog';
import { avatarKeyForUser } from '../../shared/avatars';

interface StudentDashboardProps {
  onNavigateToPoints: () => void;
  onNavigateToMessages: () => void;
  onNavigateToProfile: () => void;
  onGo: (tab: string) => void;
  extras?: React.ReactNode;
}

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  onNavigateToPoints,
  onNavigateToMessages,
  onNavigateToProfile,
  onGo,
  extras
}) => {
  const { currentUser } = useAuth();
  const { 
    currentFamily, 
    activities, 
    messages, 
    terms,
    getLeaderboardData
  } = usePulse();

  const showPoints = can(currentUser, 'points');
  const studentId = currentUser?.linkedEntities.studentId;
  const studentName = currentUser?.name || 'Student';
  const className = currentUser?.linkedEntities.className || '';
  const yearGroup = currentUser?.linkedEntities.yearGroup || '';
  const classLabel = className || yearGroup;

  // Everything below comes from this student's own recorded awards in the running term
  const studentActivities = awardsInTerm(
    activities.filter((a) => a.studentId === studentId && a.status !== 'under_review' && a.status !== 'voided'),
    terms.find((t) => t.status === 'active')?.id
  );
  const studentTotalPoints = studentActivities.reduce((acc, a) => acc + effectivePoints(a), 0);
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const weeklyPoints = studentActivities.filter((a) => new Date(a.timestamp).getTime() > weekAgo).reduce((acc, a) => acc + effectivePoints(a), 0);

  const familyTotalScore = currentFamily?.termlyScore || 0;
  const myImpact = currentFamily?.children.find((c) => c.id === studentId)?.impact || 0; // my part of the family score, by the Fair Formula
  const contributionPercentage = familyTotalScore > 0 ? Math.min(100, Math.max(0, Math.round((myImpact / familyTotalScore) * 100))) : 0;

  const badges = badgesFor(STUDENT_BADGES, studentActivities, getLeaderboardData('termly', 'overall').currentUserRank);
  const badgesEarned = badges.filter((b) => b.tier > 0).length;
  const streakWeeks = badges.find((b) => b.kind === 'streak')?.value || 0;
  // the badges closest to their next level
  const nextBadges = badges
    .filter((b) => b.next)
    .sort((a, b) => b.value / (b.next || 1) - a.value / (a.next || 1))
    .slice(0, 3);

  // Goals
  const personalGoalTarget = 100; // Century Club
  const personalGoalPct = Math.max(0, Math.min(100, Math.round((studentTotalPoints / personalGoalTarget) * 100)));

  // Messages directed to student or their class/year
  const studentMessages = messages.filter((m) => {
    return (
      m.targetAudience === 'all' ||
      m.recipientStudentId === studentId ||
      m.relatedStudentId === studentId ||
      (m.targetAudience === 'class' && (m.targetFilter === className || m.targetClassId === currentUser?.linkedEntities.classId)) ||
      (m.targetAudience === 'year' && m.targetFilter === yearGroup)
    );
  }).slice(0, 3);

  return (
    <div className="space-y-6 sm:space-y-8">
      {showPoints && <ToneCard tone="ink" pulse label="My points" className="p-5 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-blue-50">My points this term</h1>
            <p className="mt-2 text-7xl font-extrabold tracking-tighter tabular-nums"><CountUp to={studentTotalPoints} /></p>
          </div>
          <EditableAvatar name={studentName} avatarKey={avatarKeyForUser(currentUser as never)} size="xl" role="student" rounded="full" editable={currentUser?.role === 'student'} />
        </div>
        <NewPoints userId={currentUser?.id || ''} activities={studentActivities} />
        <div className="mt-4 flex flex-wrap gap-2">
          <Chip icon={<TrendingUp className="w-4 h-4" aria-hidden="true" />}>+{weeklyPoints} in 7 days</Chip>
          {classLabel && <Chip>{classLabel}</Chip>}
          {streakWeeks > 1 && <Chip icon={<Flame className="w-4 h-4 text-amber-300" aria-hidden="true" />}>{streakWeeks} weeks in a row</Chip>}
        </div>
      </ToneCard>}

      <QuickActions
        items={[
          ...(showPoints ? [{ label: 'My badges', icon: <Award />, onClick: onNavigateToProfile, main: true }] : []),
          ...(canOpen(currentUser, 'certificates') ? [{ label: 'Certificates', icon: <ScrollText />, onClick: () => onGo('certificates') }] : []),
          { label: 'How points work', icon: <Scale />, onClick: () => onGo('fair-formula') }
        ]}
      />

      {showPoints && <div className="grid gap-3 sm:gap-4 lg:grid-cols-[3fr_2fr]">
        <WeekBars activities={studentActivities} title="My points by week" />
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <StatTile label="Badges earned" value={`${badgesEarned}/${badges.length}`} hint="This term" icon={<Award />} tone="gold" />
          <StatTile label="Best run" value={streakWeeks} hint={`${streakWeeks === 1 ? 'week' : 'weeks'} in a row`} icon={<Flame />} tone="red" />
          <div className="col-span-2"><StatTile label="My part of the family score" value={`${contributionPercentage}%`} hint={`${Math.round(myImpact)} of ${familyTotalScore} points`} icon={<Heart />} /></div>
        </div>
      </div>}

      {extras}

      {showPoints && <>
      {/* Badge Wall */}
      <BadgeWall
        title="My Achievement Badges"
        badges={badges}
      />

      {/* 2. Personal Goals & Active Streaks Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Personal Milestone Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-lg bg-amber-50 text-amber-600 border border-amber-200">
                  <Star className="w-4 h-4 fill-amber-400" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Personal Milestone</h3>
                  <div className="text-xs text-slate-500">Century Club (100 Points)</div>
                </div>
              </div>
              <span className="font-mono text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                {personalGoalPct}%
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Earn 100 points this term to join the Century Club.
            </p>

            {/* Progress Bar */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">Progress</span>
                <span className="font-mono font-bold text-slate-900">{studentTotalPoints} / {personalGoalTarget} pts</span>
              </div>
              <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                <div 
                  className="bg-amber-500 h-full rounded-full transition-all duration-500"
                  style={{ width: `${personalGoalPct}%` }}
                />
              </div>
              <div className="text-xs text-slate-500 text-right">
                {studentTotalPoints >= personalGoalTarget ? 'You reached 100 points!' : `${personalGoalTarget - studentTotalPoints} more points to reach 100`}
              </div>
            </div>
          </div>

        </div>

        {/* Badges closest to their next level */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs">
          <h3 className="text-sm font-bold text-slate-900">Next Badges to Earn</h3>
          <ul className="mt-3 space-y-3">
            {nextBadges.map((b) => (
              <li key={b.kind} className="flex items-center gap-3">
                <AchievementBadge kind={b.kind} tier={b.tier} progress={firstLevelProgress(b)} size="sm" showLabel={false} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-slate-900">{BADGE_META[b.kind].label}</div>
                  <div className="text-xs text-slate-600">{badgeProgress(b)}</div>
                  <div className="mt-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-[#0040A0] rounded-full" style={{ width: `${Math.min(100, (b.value / (b.next || 1)) * 100)}%` }} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {nextBadges.length === 0 && <p className="mt-3 text-xs text-slate-600">You have reached gold on every badge.</p>}
        </div>
      </div>

      {/* 4. Recent Highlights & Verified Habit Entries */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 md:p-8 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold  text-emerald-600">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Verified Habit Records</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5">
              Recent Highlights & Awards
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every point is verified by your teachers and directly added to your family's Impact Score.
            </p>
          </div>

          <button
            onClick={onNavigateToPoints}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0040A0] hover:text-indigo-800 self-start sm:self-auto"
          >
            <span>View Full Ledger ({studentActivities.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {studentActivities.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No awards yet this term. They will appear here as soon as a teacher records one.
            </div>
          ) : (
            studentActivities.slice(0, 5).map((act) => (
              <div 
                key={act.id} 
                className="py-3.5 sm:py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/60 p-2 rounded-xl transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-indigo-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                      {act.categoryName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(act.timestamp).toLocaleDateString()}</span>
                    <span aria-hidden="true">·</span>
                    <span>Recorded by: <strong className="text-slate-700">{act.recordedByTeacher}</strong>{act.subject ? ` (${act.subject})` : ''}</span>
                  </div>

                  <h3 className="text-sm font-bold text-slate-900">{act.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">{act.description}</p>
                </div>

                <div className="shrink-0 self-start md:self-auto">
                  <span className="font-mono text-xs sm:text-sm font-bold tabular-nums text-emerald-700 bg-emerald-50 px-3 py-1 rounded-lg border border-emerald-200 inline-block shadow-2xs">
                    {act.rawPoints > 0 ? '+' : ''}{act.rawPoints} pts
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      </>}

      {/* 5. Messages & Teacher Recognitions Directed at Leo */}
      {canOpen(currentUser, 'communications') && <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 md:p-8 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold  text-[#0040A0]">
              <MessageSquare className="w-4 h-4 text-[#0040A0]" />
              <span>School Communications</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5">
              Messages & Teacher Praise
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Updates, praise, and reminders sent to you{className ? ` and ${className}` : ''}.
            </p>
          </div>

          <button
            onClick={onNavigateToMessages}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0040A0] hover:text-indigo-800 self-start sm:self-auto"
          >
            <span>All Messages</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {studentMessages.map((msg) => (
            <div 
              key={msg.id} 
              className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 transition-colors space-y-2 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                  <span className="font-bold text-indigo-900 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    {msg.sender}
                  </span>
                  <span>{new Date(msg.sentAt).toLocaleDateString()}</span>
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 mt-1.5">{msg.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed mt-1">{msg.body}</p>
              </div>

              <div className="pt-2 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
                <span className="capitalize">{msg.priority} Notice</span>
                <button
                  onClick={onNavigateToMessages}
                  className="text-xs font-semibold text-[#0040A0] hover:underline"
                >
                  View Details →
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>}
    </div>
  );
};
