import React, { useId } from 'react';
import {
  BookOpen, CalendarCheck, Clock, Crown, FlaskConical, HandHeart, Heart, Lock, Megaphone, Star, Users, type LucideIcon
} from 'lucide-react';
import { BADGE_LEVELS, type BadgeKind, type BadgeState, type BadgeTier } from '../../../shared/badges';

/* Medals and badges are drawn as SVG so they stay sharp on every screen and in print. */

type Metal = { light: string; mid: string; dark: string; edge: string; ink: string };
const METAL: Record<'gold' | 'silver' | 'bronze', Metal> = {
  gold: { light: '#FFF3B8', mid: '#F0BE3C', dark: '#B47A08', edge: '#8A5A00', ink: '#6B4300' },
  silver: { light: '#FFFFFF', mid: '#C9D2DE', dark: '#7F8CA0', edge: '#5B687C', ink: '#3A4659' },
  bronze: { light: '#FFDDBE', mid: '#D58A4E', dark: '#8F4A1C', edge: '#6B3410', ink: '#54260A' }
};
const RANK_METAL = { 1: METAL.gold, 2: METAL.silver, 3: METAL.bronze } as const;
const TIER_METAL = { 1: METAL.bronze, 2: METAL.silver, 3: METAL.gold } as const;
export const TIER_NAME: Record<BadgeTier, string> = { 0: 'Not earned yet', 1: 'Bronze', 2: 'Silver', 3: 'Gold' };
const ORDINAL = { 1: '1st place', 2: '2nd place', 3: '3rd place' } as const;

const pt = (cx: number, cy: number, r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
};

/** A circle with soft petals around it, like a pressed seal. */
const rosette = (cx: number, cy: number, r: number, petals: number, depth: number) => {
  const step = 360 / petals;
  let d = `M${pt(cx, cy, r - depth, 0)}`;
  for (let i = 0; i < petals; i++) d += ` Q${pt(cx, cy, r + depth, (i + 0.5) * step)} ${pt(cx, cy, r - depth, (i + 1) * step)}`;
  return `${d}Z`;
};
const starPath = (cx: number, cy: number, r: number) =>
  `M${Array.from({ length: 10 }, (_, i) => pt(cx, cy, i % 2 ? r * 0.45 : r, i * 36)).join(' L')}Z`;

const SEAL = rosette(50, 50, 44, 18, 2.6);
const COIN_EDGE = rosette(50, 78, 40, 36, 1.1);

const MetalFill: React.FC<{ id: string; m: Metal }> = ({ id, m }) => (
  <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stopColor={m.light} />
    <stop offset="0.38" stopColor={m.mid} />
    <stop offset="0.62" stopColor={m.dark} />
    <stop offset="0.82" stopColor={m.mid} />
    <stop offset="1" stopColor={m.light} />
  </linearGradient>
);

/** One side of the laurel wreath on a medal. */
const Laurel: React.FC<{ flip?: boolean; colour: string }> = ({ flip, colour }) => (
  <g transform={flip ? 'translate(100 0) scale(-1 1)' : undefined} fill={colour}>
    {[200, 220, 240, 260, 280, 300].map((deg) => {
      const [x, y] = pt(50, 78, 26, deg).split(' ').map(Number);
      return <ellipse key={deg} cx={x} cy={y} rx="2.1" ry="5" transform={`rotate(${deg + 62} ${x} ${y})`} />;
    })}
  </g>
);

/* ------------------------------------------------------------------ */
/*  Rank medals (1 / 2 / 3)                                            */
/* ------------------------------------------------------------------ */

const MEDAL_WIDTH = { sm: 'w-10', md: 'w-16', lg: 'w-24' } as const;

export const RankMedal: React.FC<{ rank: 1 | 2 | 3; size?: 'sm' | 'md' | 'lg'; className?: string }> = ({ rank, size = 'md', className = '' }) => {
  const id = useId();
  const m = RANK_METAL[rank];
  return (
    <svg viewBox="0 0 100 122" role="img" aria-label={ORDINAL[rank]} className={`${MEDAL_WIDTH[size]} h-auto shrink-0 drop-shadow-md ${className}`}>
      <defs>
        <MetalFill id={`${id}rim`} m={m} />
        <radialGradient id={`${id}face`} cx="0.36" cy="0.28" r="0.85">
          <stop offset="0" stopColor={m.light} />
          <stop offset="0.55" stopColor={m.mid} />
          <stop offset="1" stopColor={m.dark} />
        </radialGradient>
        <clipPath id={`${id}clip`}><circle cx="50" cy="78" r="35" /></clipPath>
      </defs>
      {/* ribbon in the school colours */}
      <path d="M16 0H42L62 42L46 50Z" fill="#0040A0" />
      <path d="M25 0H33L56 45L51 48Z" fill="#fff" opacity="0.9" />
      <path d="M84 0H58L38 42L54 50Z" fill="#D02010" />
      <path d="M75 0H67L44 45L49 48Z" fill="#fff" opacity="0.9" />
      <circle cx="50" cy="39" r="5.5" fill="none" stroke={m.dark} strokeWidth="3" />
      {/* coin */}
      <path d={COIN_EDGE} fill={`url(#${id}rim)`} stroke={m.edge} strokeWidth="0.8" />
      <circle cx="50" cy="78" r="35" fill={`url(#${id}face)`} stroke={m.edge} strokeOpacity="0.55" strokeWidth="1" />
      <circle cx="50" cy="78" r="32" fill="none" stroke={m.light} strokeOpacity="0.8" strokeWidth="0.9" />
      <Laurel colour={m.ink} />
      <Laurel colour={m.ink} flip />
      <path d={starPath(50, 54.5, 4.6)} fill={m.ink} />
      <text x="50.7" y="92.2" textAnchor="middle" fontFamily="'Roboto Slab', Georgia, serif" fontWeight="800" fontSize="36" fill={m.light} aria-hidden>{rank}</text>
      <text x="50" y="91" textAnchor="middle" fontFamily="'Roboto Slab', Georgia, serif" fontWeight="800" fontSize="36" fill={m.ink} aria-hidden>{rank}</text>
      <g clipPath={`url(#${id}clip)`}>
        <path className={size === 'lg' ? 'medal-shine' : undefined} d="M18 40L34 40L10 118L-6 118Z" fill="#fff" opacity="0.32" />
      </g>
    </svg>
  );
};

/* ------------------------------------------------------------------ */
/*  Achievement badges                                                 */
/* ------------------------------------------------------------------ */

interface BadgeMeta {
  label: string;
  icon: LucideIcon;
  /** Enamel colours, light to dark */
  from: string;
  to: string;
  about: string;
  /** Words after "3 of 5" */
  unit: string;
}

export const BADGE_META: Record<BadgeKind, BadgeMeta> = {
  punctuality: { label: 'On Time Star', icon: Clock, from: '#2FB583', to: '#04603F', about: 'Awards for punctuality and attendance', unit: 'awards' },
  homework: { label: 'Homework Hero', icon: BookOpen, from: '#3E9BE8', to: '#0B4A8F', about: 'Awards for assignments and homework', unit: 'awards' },
  project: { label: 'Project Maker', icon: FlaskConical, from: '#9A72E8', to: '#4A2299', about: 'Awards for projects and presentations', unit: 'awards' },
  kindness: { label: 'Kind Heart', icon: Heart, from: '#F2708F', to: '#A01440', about: 'Awards for character and behaviour', unit: 'awards' },
  participation: { label: 'Active Voice', icon: Megaphone, from: '#28B4BE', to: '#07596A', about: 'Awards for taking part in class and clubs', unit: 'awards' },
  streak: { label: 'Steady Weeks', icon: CalendarCheck, from: '#F78B4A', to: '#B23A0C', about: 'Weeks in a row with at least one award', unit: 'weeks' },
  century: { label: 'Century Club', icon: Star, from: '#5C74DE', to: '#1C2F86', about: 'Points earned this term', unit: 'points' },
  champion: { label: 'Top Three Family', icon: Crown, from: '#E4523F', to: '#8E1207', about: 'A place in the top three families this term', unit: '' },
  parent: { label: 'Engaged Parent', icon: Users, from: '#2E70D8', to: '#00296B', about: 'Meetings, events and messages answered', unit: 'awards' },
  helper: { label: 'Helping Hands', icon: HandHeart, from: '#8DB63A', to: '#3F6410', about: 'Volunteering and support for the school', unit: 'awards' }
};

/** "3 of 5 awards to Silver", or what was achieved once there is nothing left to earn. */
export const badgeProgress = (b: BadgeState): string => {
  if (b.kind === 'champion') return b.tier ? `Family in ${ORDINAL[b.value as 1 | 2 | 3]}` : 'Reach the top three';
  const unit = BADGE_META[b.kind].unit;
  if (b.next === 1) return 'The first award earns Bronze';
  return b.next ? `${b.value} of ${b.next} ${unit} to ${TIER_NAME[(b.tier + 1) as BadgeTier]}` : `${b.value} ${unit}`;
};

const BADGE_WIDTH = { sm: 'w-12', md: 'w-[76px]', lg: 'w-28' } as const;

export const AchievementBadge: React.FC<{
  kind: BadgeKind;
  tier?: BadgeTier;
  /** 0 to 1, drawn as a ring around a badge that is not earned yet */
  progress?: number;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
}> = ({ kind, tier = 3, progress = 0, size = 'md', showLabel = true }) => {
  const id = useId();
  const meta = BADGE_META[kind];
  const Icon = meta.icon;
  const ring = 2 * Math.PI * 41;

  return (
    <div className="flex flex-col items-center gap-1">
      <svg viewBox="0 0 100 116" role="img" aria-label={`${meta.label}: ${TIER_NAME[tier]}`} className={`${BADGE_WIDTH[size]} h-auto ${tier ? 'drop-shadow-md' : ''}`}>
        {tier ? (
          <>
            <defs>
              <MetalFill id={`${id}rim`} m={TIER_METAL[tier]} />
              <radialGradient id={`${id}enamel`} cx="0.35" cy="0.25" r="0.9">
                <stop offset="0" stopColor={meta.from} />
                <stop offset="1" stopColor={meta.to} />
              </radialGradient>
            </defs>
            <path d="M30 78L20 114L34 107L43 115L50 84Z" fill={meta.to} />
            <path d="M70 78L80 114L66 107L57 115L50 84Z" fill={meta.from} />
            <path d={SEAL} fill={`url(#${id}rim)`} stroke={TIER_METAL[tier].edge} strokeWidth="0.9" />
            <circle cx="50" cy="50" r="35.5" fill={`url(#${id}enamel)`} stroke={TIER_METAL[tier].edge} strokeWidth="1" />
            <circle cx="50" cy="50" r="31.5" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="0.1 4.02" strokeLinecap="round" />
            <path d="M22 41A30 30 0 0 1 78 41A46 34 0 0 0 22 41Z" fill="#fff" opacity="0.2" />
            <Icon x={33} y={27} width={34} height={34} color="#fff" strokeWidth={2.1} />
            {Array.from({ length: tier }, (_, i) => (
              <path key={i} d={starPath(50 + (i - (tier - 1) / 2) * 11, 71, 4.6)} fill={TIER_METAL[tier].light} />
            ))}
          </>
        ) : (
          <>
            <circle cx="50" cy="50" r="41" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="3.5" />
            {progress > 0 && (
              <circle cx="50" cy="50" r="41" fill="none" stroke="#0040A0" strokeWidth="3.5" strokeLinecap="round"
                strokeDasharray={`${Math.min(1, progress) * ring} ${ring}`} transform="rotate(-90 50 50)" />
            )}
            <Icon x={33} y={33} width={34} height={34} color="#94A3B8" strokeWidth={1.8} />
            <circle cx="50" cy="96" r="12" fill="#fff" stroke="#CBD5E1" strokeWidth="2" />
            <Lock x={44} y={89.5} width={12} height={12} color="#64748B" strokeWidth={2.4} />
          </>
        )}
      </svg>
      {showLabel && (
        <span className={`text-[11px] font-semibold text-center leading-tight max-w-[88px] ${tier ? 'text-slate-900' : 'text-slate-600'}`}>{meta.label}</span>
      )}
    </div>
  );
};

/** Share of the way to the first level, for the ring on a badge not earned yet. */
export const firstLevelProgress = (b: BadgeState) => (b.kind === 'champion' || b.tier ? 0 : b.value / BADGE_LEVELS[b.kind][0]);

export const BadgeWall: React.FC<{ badges: BadgeState[]; title?: string; detailed?: boolean }> = ({ badges, title = 'Achievement Badges', detailed = false }) => {
  const earned = badges.filter((b) => b.tier > 0).length;
  // what has been earned comes first, best level first
  const ordered = [...badges].sort((a, b) => b.tier - a.tier);
  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-5">
        <h2 className="text-base sm:text-lg font-bold text-slate-900">{title}</h2>
        <span className="text-xs font-semibold text-slate-600">{earned} of {badges.length} earned this term</span>
      </div>
      <ul className={`grid gap-x-3 gap-y-6 grid-cols-2 ${detailed ? 'sm:grid-cols-3 lg:grid-cols-4' : 'sm:grid-cols-4'}`}>
        {ordered.map((b) => (
          <li key={b.kind} className="flex flex-col items-center text-center">
            <AchievementBadge kind={b.kind} tier={b.tier} progress={firstLevelProgress(b)} size={detailed ? 'lg' : 'md'} />
            {b.tier > 0 && <span className="mt-0.5 text-[11px] font-semibold text-[#0040A0]">{TIER_NAME[b.tier]}</span>}
            <span className="mt-0.5 text-[11px] leading-snug text-slate-600">{badgeProgress(b)}</span>
            {detailed && <span className="mt-1 text-[11px] leading-snug text-slate-500 max-w-[170px]">{BADGE_META[b.kind].about}</span>}
            {detailed && b.earnedAt && (
              <span className="mt-1 text-[11px] text-slate-500">Reached {new Date(b.earnedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

/* ------------------------------------------------------------------ */
/*  Podium card                                                        */
/* ------------------------------------------------------------------ */

const PODIUM = {
  1: { border: 'border-amber-300', bg: 'from-amber-100 via-white to-white', step: 'from-amber-300 to-amber-500 text-amber-950 md:h-20', score: 'text-amber-800' },
  2: { border: 'border-slate-300', bg: 'from-slate-200/80 via-white to-white', step: 'from-slate-200 to-slate-400 text-slate-900 md:h-14', score: 'text-slate-700' },
  3: { border: 'border-orange-300', bg: 'from-orange-100 via-white to-white', step: 'from-orange-300 to-orange-500 text-orange-950 md:h-10', score: 'text-orange-900' }
} as const;

export const PodiumCard: React.FC<{
  rank: 1 | 2 | 3;
  title: string;
  subtitle?: string;
  score: number;
  /** When the school hides scores on the public list */
  hideScore?: boolean;
  children?: React.ReactNode;
}> = ({ rank, title, subtitle, score, hideScore, children }) => {
  const p = PODIUM[rank];
  return (
    <div className={`rounded-2xl border ${p.border} overflow-hidden shadow-md flex flex-col text-center bg-gradient-to-b ${p.bg}`}>
      <div className="px-4 pt-4 pb-5 flex flex-col items-center flex-1">
        <RankMedal rank={rank} size={rank === 1 ? 'lg' : 'md'} />
        <h3 className={`${rank === 1 ? 'text-lg sm:text-xl' : 'text-base sm:text-lg'} mt-3 font-bold text-slate-900 leading-snug break-words`}>{title}</h3>
        {subtitle && <p className="text-xs text-slate-600 mt-0.5">{subtitle}</p>}
        {!hideScore && (
          <p className={`mt-2 ${p.score}`}>
            <span className="font-mono text-2xl sm:text-3xl font-bold tabular-nums">{score}</span> <span className="text-xs font-semibold">points</span>
          </p>
        )}
        {children && <div className="mt-2 text-xs text-slate-600">{children}</div>}
      </div>
      <div className={`h-9 bg-gradient-to-b ${p.step} flex items-center justify-center font-bold text-sm`} aria-hidden>{ORDINAL[rank]}</div>
    </div>
  );
};
