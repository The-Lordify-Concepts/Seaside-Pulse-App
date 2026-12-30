import React from 'react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import {
  Sparkles,
  GraduationCap,
  ArrowLeft
} from 'lucide-react';
import { BadgeWall } from './ui/Visuals';
import { awardsInTerm, badgesFor, STUDENT_BADGES } from '../../shared/badges';
import { effectivePoints } from '../../shared/points';

interface StudentProfileViewProps {
  onNavigateToDashboard: () => void;
  onNavigateToPoints: () => void;
}

export const StudentProfileView: React.FC<StudentProfileViewProps> = ({
  onNavigateToDashboard,
  onNavigateToPoints
}) => {
  const { currentUser } = useAuth();
  const { currentFamily, activities, terms, getLeaderboardData } = usePulse();

  const studentId = currentUser?.linkedEntities.studentId;
  const studentName = currentUser?.name || 'Student';
  const className = currentUser?.linkedEntities.className || '';
  const yearGroup = currentUser?.linkedEntities.yearGroup || '';

  const activeTerm = terms.find((t) => t.status === 'active');
  const studentActivities = awardsInTerm(
    activities.filter((a) => a.studentId === studentId && a.status !== 'under_review' && a.status !== 'voided'),
    activeTerm?.id
  );
  const totalPoints = studentActivities.reduce((acc, a) => acc + effectivePoints(a), 0);
  const familyTotal = currentFamily?.termlyScore || 0;
  const myImpact = currentFamily?.children.find((c) => c.id === studentId)?.impact || 0;
  const contributionPct = familyTotal > 0 ? Math.min(100, Math.max(0, Math.round((myImpact / familyTotal) * 100))) : 0;
  const badges = badgesFor(STUDENT_BADGES, studentActivities, getLeaderboardData('termly', 'overall').currentUserRank);
  const badgesEarned = badges.filter((b) => b.tier > 0).length;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Back button & title bar */}
      <div className="flex items-center justify-between">
        <button
          onClick={onNavigateToDashboard}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-indigo-600 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to My Dashboard</span>
        </button>
        <span className="text-xs font-mono text-slate-500">
          The Seaside Schools · Learner Passport
        </span>
      </div>

      {/* Student Passport Card */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="bg-gradient-to-r from-indigo-800 via-indigo-700 to-slate-900 p-6 sm:p-8 text-white">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4 sm:gap-5">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/10 backdrop-blur-xs border-2 border-white/20 flex items-center justify-center text-white font-bold text-2xl sm:text-3xl shadow-md">
                {studentName.split(' ').map((n) => n[0]).join('')}
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/15 text-indigo-100 border border-white/15 mb-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-amber-300" />
                  <span>Student{className ? ` · ${className}` : ''}</span>
                  {yearGroup && yearGroup !== className && !className.startsWith(yearGroup) && <span>· {yearGroup}</span>}
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  {studentName}
                </h1>
                <p className="text-xs sm:text-sm text-indigo-200 mt-0.5">
                  {currentUser?.username || currentUser?.email}
                </p>
              </div>
            </div>

            {/* Total Points Pill */}
            <div className="bg-white/10 backdrop-blur-xs rounded-xl p-4 border border-white/15 text-right self-stretch sm:self-auto">
              <div className="text-xs font-medium text-indigo-200">Personal Habit Total</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-white mt-0.5">
                {totalPoints} <span className="text-xs font-sans text-indigo-200 font-normal">pts</span>
              </div>
              <div className="text-[11px] text-emerald-300 font-semibold mt-1">
                {contributionPct}% of Family Impact Score
              </div>
            </div>
          </div>
        </div>

        {/* Identity Details Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 bg-slate-50/60 p-4 sm:p-5 text-xs">
          <div className="p-2 sm:px-4">
            <div className="text-slate-500 font-medium">Class</div>
            <div className="font-bold text-slate-800 text-sm mt-0.5">{className || 'Not set'}</div>
            <div className="text-[11px] text-slate-500">{yearGroup}</div>
          </div>
          <div className="p-2 sm:px-4">
            <div className="text-slate-500 font-medium">Family</div>
            <div className="font-bold text-slate-800 text-sm mt-0.5">{currentFamily?.displayTitle || 'Not linked yet'}</div>
          </div>
          <div className="p-2 sm:px-4">
            <div className="text-slate-500 font-medium">Awards This Term</div>
            <div className="font-bold text-slate-800 text-sm mt-0.5">{studentActivities.length}</div>
            <div className="text-[11px] text-slate-500">{activeTerm?.name}</div>
          </div>
          <div className="p-2 sm:px-4">
            <div className="text-slate-500 font-medium">Badges Earned</div>
            <div className="font-bold text-slate-800 text-sm mt-0.5">{badgesEarned} of {badges.length}</div>
          </div>
        </div>
      </div>

      <BadgeWall title="My Growth & Character Badges" badges={badges} detailed />

      {/* Learner Pledge & Mission Card */}
      <div className="bg-gradient-to-br from-indigo-50/80 via-white to-amber-50/50 rounded-2xl border border-indigo-100 p-5 sm:p-7 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-700">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>The Seaside Schools Learner Promise</span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              "We arrive on time, support our peers, and grow together every single day."
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Every point you earn directly supports your family's standing in the school community programme, proving that learning is a partnership between school, student, and home.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={onNavigateToPoints}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shadow-xs"
            >
              View My Habit Ledger →
            </button>
            <button
              onClick={onNavigateToDashboard}
              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-xs"
            >
              Go to Dashboard
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
