import React from 'react';
import { CheckCircle2, ChevronRight, Sparkles, BellRing } from 'lucide-react';
import { PersonAvatar } from './ui/Visuals';
import type { Family, PointEntry } from '../types/pulse';
import { effectivePoints } from '../../shared/points';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

/** The first thing a parent sees: how the children did this week and the
 *  single most useful thing to do next. */
export const FamilyWeekCard: React.FC<{
  family: Family;
  activities: PointEntry[];
  firstName: string;
  pendingCount: number;
  onOpenMessages: () => void;
}> = ({ family, activities, firstName, pendingCount, onOpenMessages }) => {
  const now = Date.now();
  const mine = activities.filter((a) => a.familyId === family.id && a.status !== 'voided');
  const recent = mine.filter((a) => now - new Date(a.timestamp).getTime() <= WEEK_MS);
  const latest = [...mine].sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp))[0];

  const kids = family.children.map((c) => {
    const week = recent.filter((a) => a.studentId === c.id);
    return {
      child: c,
      points: week.reduce((n, a) => n + effectivePoints(a), 0),
      best: [...week].sort((a, b) => b.rawPoints - a.rawPoints)[0]
    };
  });
  const weekTotal = recent.reduce((n, a) => n + effectivePoints(a), 0); // the same points the children's lines show

  return (
    <section aria-label="This week" className="rounded-2xl bg-gradient-to-br from-indigo-700 to-indigo-900 text-white p-5 sm:p-7 shadow-md relative overflow-hidden">
      <div className="absolute -right-10 -top-10 w-44 h-44 rounded-full bg-white/5" aria-hidden="true" />
      <div className="relative">
        <p className="text-sm text-indigo-100">{greeting()}{firstName ? `, ${firstName}` : ''}</p>
        <h2 className="font-display text-2xl sm:text-3xl font-bold mt-1 leading-tight">
          {weekTotal > 0 ? (
            <>Your family earned <span className="text-amber-300">+{weekTotal} points</span> this week</>
          ) : (
            <>A fresh week for {family.displayTitle}</>
          )}
        </h2>
        {weekTotal <= 0 && (
          <p className="text-sm text-indigo-100 mt-1.5">No new points yet. Every confirmed notice and good habit adds to your total.</p>
        )}

        {kids.length > 0 && (
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {kids.map(({ child, points, best }) => (
              <li key={child.id} className="flex items-center gap-3 rounded-xl bg-white/10 px-3.5 py-3">
                <PersonAvatar name={child.name} avatarKey={`student:${child.id}`} size="sm" role="student" rounded="xl" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm truncate">{child.name}</div>
                  <div className="text-xs text-indigo-100 truncate">
                    {best ? best.title : 'No new points yet this week'}
                  </div>
                </div>
                <div className="font-mono font-bold text-lg tabular-nums shrink-0">{points > 0 ? `+${points}` : '–'}</div>
              </li>
            ))}
          </ul>
        )}

        {/* One clear next step */}
        <div className="mt-4">
          {pendingCount > 0 ? (
            <button
              onClick={onOpenMessages}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#D02010] hover:bg-[#b61a0d] text-white font-bold text-sm px-5 py-3 shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-indigo-800 transition-colors"
            >
              <BellRing className="w-4 h-4" />
              {pendingCount === 1 ? '1 notice needs your confirmation' : `${pendingCount} notices need your confirmation`}
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-300" />
              You're all caught up
              {latest && <span className="text-indigo-100 hidden sm:inline">· latest: {latest.title}</span>}
              <Sparkles className="w-4 h-4 text-amber-300" />
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
