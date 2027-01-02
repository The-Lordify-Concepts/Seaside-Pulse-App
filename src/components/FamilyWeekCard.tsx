import React from 'react';
import { BellRing, CheckCircle2, ChevronRight, Lock, TrendingUp, Trophy } from 'lucide-react';
import { EditableAvatar } from './PhotoDialog';
import { Chip, CountUp, Curves, NewPoints, TONE_CLASS, ToneCard, type Tone } from './ui/Kit';
import type { Family, PointActivity } from '../types/pulse';
import { effectivePoints } from '../../shared/points';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The first thing a parent sees: the family's score, and the single most useful thing to do next. */
export const FamilyWeekCard: React.FC<{
  family: Family;
  rank?: number;
  pendingCount: number;
  userId: string;
  activities: PointActivity[];
  onOpenMessages: () => void;
}> = ({ family, rank, pendingCount, userId, activities, onOpenMessages }) => (
  <ToneCard tone="blue" pulse label="Your family's score" className="p-5 sm:p-7">
    <div className="flex items-start justify-between gap-3">
      <h1 className="text-base sm:text-lg font-semibold text-blue-50">{family.displayTitle}</h1>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-blue-50"><Lock className="w-3.5 h-3.5" aria-hidden="true" /> Private</span>
    </div>
    <p className="mt-3 flex items-baseline gap-2">
      <span className="text-6xl sm:text-7xl font-extrabold tracking-tighter tabular-nums"><CountUp to={family.termlyScore} /></span>
      <span className="text-sm font-semibold text-blue-50">Impact Score this term</span>
    </p>
    <NewPoints userId={userId} activities={activities} />
    <div className="mt-4 flex flex-wrap gap-2">
      <Chip icon={<TrendingUp className="w-4 h-4" aria-hidden="true" />}>Score +{family.weeklyScore} in 7 days</Chip>
      {rank ? <Chip icon={<Trophy className="w-4 h-4 text-amber-300" aria-hidden="true" />}>Rank #{rank}</Chip> : null}
    </div>
    <div className="mt-6">
      {pendingCount > 0 ? (
        <button onClick={onOpenMessages} className="w-full sm:w-auto inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-slate-950 hover:bg-blue-50 transition-colors">
          <BellRing className="w-4 h-4 text-[#D02010]" />
          {pendingCount === 1 ? '1 notice needs your confirmation' : `${pendingCount} notices need your confirmation`}
          <ChevronRight className="w-4 h-4" />
        </button>
      ) : (
        <p className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="w-5 h-5 text-emerald-300" aria-hidden="true" /> You're all caught up</p>
      )}
    </div>
  </ToneCard>
);

const CHILD_TONES: Tone[] = ['ink', 'red', 'gold', 'blue'];

/** One colour card for each child, side by side. Swipe on a phone. */
export const ChildCards: React.FC<{ family: Family; activities: PointActivity[]; termActivities: PointActivity[]; canEditPhoto: boolean; showPoints?: boolean }> = ({ family, activities, termActivities, canEditPhoto, showPoints = true }) => {
  if (!family.children.length) return null;
  const since = Date.now() - WEEK_MS;
  const alone = family.children.length === 1;
  return (
    <section aria-label="Children">
      <h2 className="mb-3 text-lg font-bold text-slate-950">{alone ? 'Your child' : 'Children'}</h2>
      <ul className={alone ? '' : 'no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-10 -mb-8 sm:mb-0 sm:pb-0 sm:mx-0 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:px-0 sm:overflow-visible'}>
        {family.children.map((child, i) => {
          const tone = CHILD_TONES[i % CHILD_TONES.length];
          const term = termActivities.filter((a) => a.studentId === child.id && a.status !== 'voided');
          const total = term.reduce((n, a) => n + effectivePoints(a), 0);
          const week = activities.filter((a) => a.studentId === child.id && a.status !== 'voided' && +new Date(a.timestamp) >= since).reduce((n, a) => n + effectivePoints(a), 0);
          const latest = [...term].sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp))[0];
          return (
            <li key={child.id} className={`relative flex min-h-[208px] flex-col justify-between overflow-hidden rounded-2xl p-5 shadow-md ${TONE_CLASS[tone]} ${alone ? '' : 'w-[78%] shrink-0 snap-center sm:w-auto'}`}>
              <Curves />
              <div className="relative flex items-center gap-3">
                <EditableAvatar name={child.name} avatarKey={`student:${child.id}`} size="md" role="student" rounded="full" editable={canEditPhoto} />
                <div className="min-w-0">
                  <h3 className="truncate text-base font-bold">{child.name}</h3>
                  <p className="truncate text-xs font-medium opacity-90">{child.yearGroup}{child.className && child.className !== child.yearGroup ? ` · ${child.className}` : ''}</p>
                </div>
              </div>
              {showPoints && <div className="relative">
                <p className="flex items-baseline gap-1.5"><span className="text-4xl font-extrabold tracking-tight tabular-nums">{total}</span><span className="text-xs font-semibold">points this term</span></p>
                <p className="mt-2 flex items-center justify-between gap-3 text-xs font-medium">
                  <span className="truncate">{latest ? `Latest: ${latest.title}` : 'No awards yet this term'}</span>
                  <span className="shrink-0 font-bold">{week > 0 ? `+${week} in 7 days` : ''}</span>
                </p>
              </div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
