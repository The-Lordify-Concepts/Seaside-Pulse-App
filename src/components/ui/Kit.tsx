import React, { useEffect, useState } from 'react';
import { PartyPopper } from 'lucide-react';
import type { PointActivity } from '../../types/pulse';
import { addDays, shortDate, weekday } from '../../../shared/calendar';
import { schoolDay } from '../../../shared/oversight';
import { effectivePoints } from '../../../shared/points';

/** The shared pieces of the PULSE look: colour cards, tiles, round buttons and the weekly chart. */

export type Tone = 'blue' | 'ink' | 'red' | 'gold';
export const TONE_CLASS: Record<Tone, string> = {
  blue: 'tone-blue text-white',
  ink: 'tone-ink text-white',
  red: 'tone-red text-white',
  gold: 'tone-gold text-slate-950'
};

/** The heartbeat that gives PULSE its name, drawn faintly across a colour card. */
export const PulseLine: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true" className={`pointer-events-none absolute inset-x-0 w-full ${className}`}>
    <path d="M0 70H120L136 52L152 70H172L188 14L210 112L228 44L240 70H262L278 58L294 70H400" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
  </svg>
);

/** Soft hills along the bottom of a colour card. */
export const Curves: React.FC = () => (
  <svg viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 w-full">
    <path d="M0 74C70 20 130 24 200 62S330 108 400 40V120H0Z" fill="#fff" opacity="0.07" />
    <path d="M0 104C90 58 150 82 230 92S350 78 400 84V120H0Z" fill="#fff" opacity="0.08" />
  </svg>
);

const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A number that counts up to its value. Screen readers get the final value at once. */
export const CountUp: React.FC<{ to: number }> = ({ to }) => {
  const [n, setN] = useState(() => (calm() ? to : 0));
  useEffect(() => {
    if (calm() || document.hidden) { setN(to); return; }
    let frame = 0;
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / 900);
      setN(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return <><span aria-hidden="true">{n}</span><span className="sr-only">{to}</span></>;
};

const CONFETTI = ['#ffd768', '#ffffff', '#ff8a7a', '#7fb2ff', '#7ee2b0'];

export const Confetti: React.FC = () => calm() ? null : (
  <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
    {Array.from({ length: 22 }, (_, i) => (
      <span key={i} className={`pulse-confetti absolute top-0 ${i % 2 ? 'rounded-full' : 'rounded-sm'}`} style={{ left: `${(i * 37) % 100}%`, width: 7 + (i % 3) * 2, height: 7 + (i % 4) * 2, background: CONFETTI[i % 5], animationDelay: `${0.4 + (i % 8) * 0.1}s`, animationDuration: `${2 + (i % 4) * 0.4}s`, animationFillMode: 'both' }} />
    ))}
  </span>
);

/** Celebrates points that came in since this person last opened PULSE on this device. */
export const NewPoints: React.FC<{ userId: string; activities: PointActivity[] }> = ({ userId, activities }) => {
  const key = `pulse_seen_points_${userId}`;
  const [since] = useState(() => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } });
  useEffect(() => { try { localStorage.setItem(key, String(Date.now())); } catch { /* storage blocked */ } }, [key]);
  const fresh = since ? activities.filter((a) => +new Date(a.timestamp) > since).reduce((n, a) => n + effectivePoints(a), 0) : 0;
  if (fresh <= 0) return null;
  return (
    <>
      <Confetti />
      <p role="status" className="pop-in tone-gold mt-4 flex w-fit items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-slate-950">
        <PartyPopper className="h-4 w-4" aria-hidden="true" /> +{fresh} new {fresh === 1 ? 'point' : 'points'} since your last visit
      </p>
    </>
  );
};

export const ToneCard: React.FC<{ tone?: Tone; className?: string; pulse?: boolean; label?: string; children: React.ReactNode }> = ({ tone = 'blue', className = '', pulse, label, children }) => (
  <section aria-label={label} className={`relative overflow-hidden rounded-2xl shadow-md ${TONE_CLASS[tone]} ${className}`}>
    <Curves />
    {pulse && <PulseLine className="bottom-0 h-28 opacity-15" />}
    <div className="relative">{children}</div>
  </section>
);

/** Small see-through label on a colour card. */
export const Chip: React.FC<{ icon?: React.ReactNode; children: React.ReactNode }> = ({ icon, children }) => (
  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold">{icon}{children}</span>
);

/** Round buttons in a row, each with its name below. */
export const QuickActions: React.FC<{ items: { label: string; icon: React.ReactNode; onClick: () => void; badge?: number; main?: boolean }[] }> = ({ items }) => (
  <nav aria-label="Quick actions" className="print:hidden flex justify-between sm:justify-start sm:gap-8">
    {items.map((i) => (
      <button key={i.label} type="button" onClick={i.onClick} className="group flex min-w-0 flex-1 sm:flex-none sm:w-20 flex-col items-center gap-2 text-xs font-semibold text-slate-800">
        <span className={`raised relative flex h-16 w-16 items-center justify-center rounded-full [&_svg]:h-6 [&_svg]:w-6 ${i.main ? 'tone-blue text-white' : 'tone-ink text-white'}`}>
          {i.icon}
          {!!i.badge && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D02010] px-1 text-[11px] font-bold ring-2 ring-white">{i.badge}</span>}
        </span>
        <span className="max-w-full text-center leading-tight">{i.label}</span>
      </button>
    ))}
  </nav>
);

/** One number with its name, and an icon in a coloured circle. */
export const StatTile: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ReactNode; tone?: Tone; onClick?: () => void }> = ({ label, value, hint, icon, tone = 'blue', onClick }) => {
  const Box = onClick ? 'button' : 'div';
  return (
    <Box {...(onClick ? { type: 'button' as const, onClick } : {})} className="rounded-2xl bg-white border border-slate-200 p-4 text-left min-w-0 w-full">
      <span className="flex items-start justify-between gap-2">
        <span className="text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums text-slate-950 break-words min-w-0">{value}</span>
        {icon && <span aria-hidden="true" className={`raised flex h-11 w-11 shrink-0 items-center justify-center rounded-full [&_svg]:h-5 [&_svg]:w-5 ${TONE_CLASS[tone]}`}>{icon}</span>}
      </span>
      <span className="mt-2 block text-xs font-semibold text-slate-800">{label}</span>
      {hint && <span className="mt-0.5 block text-xs text-slate-600">{hint}</span>}
    </Box>
  );
};

/** Points in each of the last weeks, Monday to Sunday, oldest first. */
export function pointsByWeek(activities: PointActivity[], weeks = 6, today = schoolDay()) {
  const start = addDays(today, -((weekday(today) + 6) % 7)); // the Monday of this week, also on a Sunday
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(start, -7 * (weeks - 1 - i));
    const to = addDays(from, 6);
    const points = activities.reduce((n, a) => {
      const day = schoolDay(new Date(a.timestamp));
      return day >= from && day <= to ? n + effectivePoints(a) : n;
    }, 0);
    return { from, points, current: i === weeks - 1 };
  });
}

/** Weekly points: earlier weeks striped, this week solid. Tap a bar to read it. */
export const WeekBars: React.FC<{ activities: PointActivity[]; title: string }> = ({ activities, title }) => {
  const weeks = pointsByWeek(activities);
  const [picked, setPicked] = useState(weeks.length - 1);
  const top = Math.max(1, ...weeks.map((w) => w.points));
  const shown = weeks[picked];
  const day = (d: string) => shortDate(d).replace(/^\w+,?\s*/, '');
  return (
    <ToneCard tone="blue" label={title} className="p-5 sm:p-6">
      <h2 className="text-sm font-semibold text-blue-50">{title}</h2>
      <p aria-live="polite" className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-4xl font-extrabold tracking-tight tabular-nums">{shown.points > 0 ? `+${shown.points}` : shown.points}</span>
        <span className="text-sm font-medium text-blue-50">{shown.points === 1 ? 'point' : 'points'} {shown.current ? 'this week' : `in the week of ${day(shown.from)}`}</span>
      </p>
      {weeks.some((w) => w.points > 0) ? (
      <div role="group" aria-label="Choose a week" className="mt-5 flex items-end gap-2 sm:gap-3">
        {weeks.map((w, i) => (
          <button key={w.from} type="button" onClick={() => setPicked(i)} onMouseEnter={() => setPicked(i)} aria-pressed={picked === i} aria-label={`Week of ${day(w.from)}: ${w.points} points`} className="flex min-w-0 flex-1 flex-col items-center gap-2">
            <span className="flex h-28 sm:h-32 w-full items-end">
              <span className={`grow-up w-full rounded-t-lg ${w.current ? 'bg-slate-950' : 'bar-stripes'} ${picked === i ? 'outline-2 outline-white' : ''}`} style={{ height: `${Math.max(8, (Math.max(0, w.points) / top) * 100)}%` }} />
            </span>
            <span className="text-[11px] font-medium text-blue-50 whitespace-nowrap">{w.current ? 'Now' : day(w.from)}</span>
          </button>
        ))}
      </div>
      ) : (
        <p className="mt-3 text-sm font-medium text-blue-50">New points will show here, week by week.</p>
      )}
    </ToneCard>
  );
};
