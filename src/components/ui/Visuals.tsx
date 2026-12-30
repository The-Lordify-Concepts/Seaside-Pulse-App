import { useAvatarUrl } from '../../lib/avatars';
import React, { useEffect, useState } from 'react';
import {
  Trophy,
  Award,
  Star,
  Flame,
  Sparkles,
  Zap,
  Crown,
  Target,
  CheckCircle2,
  MessageSquare
} from 'lucide-react';

/** School brand palette */
export const BRAND = {
  blue: '#0040A0',
  blueDark: '#003080',
  blueSoft: '#E8F0FC',
  red: '#D02010',
  redSoft: '#FDE8E6',
  gold: '#D4A017',
  goldSoft: '#FFF6D6',
  silver: '#94A3B8',
  bronze: '#B87333'
} as const;

export { RankMedal, AchievementBadge, BadgeWall, PodiumCard } from './Recognition';

/* ------------------------------------------------------------------ */
/*  Decorative ribbons / confetti                                      */
/* ------------------------------------------------------------------ */

export const SchoolRibbon: React.FC<{ position?: 'top' | 'bottom' }> = ({ position = 'top' }) => (
  <div
    className={`absolute ${position === 'top' ? 'top-0' : 'bottom-0'} left-0 right-0 h-1.5 sm:h-2 bg-gradient-to-r from-[#0040A0] via-[#0040A0] to-[#D02010]`}
    aria-hidden
  />
);

export const ConfettiDots: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden>
    <span className="absolute top-4 left-[12%] w-2 h-2 rounded-full bg-amber-400/70" />
    <span className="absolute top-10 right-[18%] w-1.5 h-1.5 rounded-full bg-rose-400/60" />
    <span className="absolute bottom-8 left-[22%] w-2 h-2 rounded-full bg-sky-400/50" />
    <span className="absolute top-1/3 right-[8%] w-1.5 h-1.5 rounded-full bg-emerald-400/60" />
    <span className="absolute bottom-12 right-[28%] w-2 h-2 rounded-full bg-[#0040A0]/40" />
    <span className="absolute top-6 left-[40%] w-1 h-1 rounded-full bg-[#D02010]/50" />
  </div>
);

/** Animated celebration confetti for Top 3 podium */
let confettiPlayed = false;

/** Celebration burst. Plays once per visit (not on every tab switch) and
 *  never for people who ask their device for reduced motion. */
export const AnimatedConfetti: React.FC<{
  active?: boolean;
  durationMs?: number;
  className?: string;
}> = ({ active: activeProp = true, durationMs = 3000, className = '' }) => {
  const reduce = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [first] = useState(() => {
    if (confettiPlayed) return false;
    confettiPlayed = true;
    return true;
  });
  const active = activeProp && first && !reduce;
  const [show, setShow] = useState(active);

  useEffect(() => {
    if (!active) {
      setShow(false);
      return;
    }
    setShow(true);
    const t = window.setTimeout(() => setShow(false), durationMs);
    return () => window.clearTimeout(t);
  }, [active, durationMs]);

  if (!show) return null;

  const pieces = Array.from({ length: 20 }, (_, i) => {
    const colors = ['#D4A017', '#0040A0', '#D02010', '#22c55e', '#f59e0b', '#38bdf8', '#e11d48', '#a855f7'];
    const left = (i * 2.7 + (i % 5) * 3) % 100;
    const delay = (i % 12) * 0.12;
    const duration = 2.2 + (i % 5) * 0.35;
    const size = 6 + (i % 4) * 2;
    const rotate = (i * 47) % 360;
    const shape = i % 3 === 0 ? 'rounded-sm' : i % 3 === 1 ? 'rounded-full' : 'rounded-[1px] rotate-45';
    return (
      <span
        key={i}
        className={`pulse-confetti absolute top-0 ${shape}`}
        style={{
          left: `${left}%`,
          width: size,
          height: size * (i % 2 === 0 ? 0.6 : 1.2),
          backgroundColor: colors[i % colors.length],
          animationDelay: `${delay}s`,
          animationDuration: `${duration}s`,
          transform: `rotate(${rotate}deg)`
        }}
      />
    );
  });

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden z-20 ${className}`}
      aria-hidden
    >
      {pieces}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/*  Category chips                                                     */
/* ------------------------------------------------------------------ */

export const CategoryChip: React.FC<{
  active?: boolean;
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
}> = ({ active, icon, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={!!active}
    className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-xl whitespace-nowrap transition-all border shrink-0 ${
      active
        ? 'bg-white border-white text-[#0040A0] font-semibold shadow-md'
        : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);

/* ------------------------------------------------------------------ */
/*  Empty / illustration states                                        */
/* ------------------------------------------------------------------ */

export type EmptyIllustrationVariant = 'messages' | 'points' | 'corrections' | 'generic' | 'celebrate';

const EmptyIllustration: React.FC<{ variant: EmptyIllustrationVariant }> = ({ variant }) => {
  if (variant === 'messages') {
    return (
      <svg viewBox="0 0 160 120" className="w-28 h-20 mx-auto" aria-hidden>
        <rect x="20" y="28" width="90" height="58" rx="12" fill="#E8F0FC" stroke="#0040A0" strokeWidth="2" />
        <path d="M20 40 L65 68 L110 40" fill="none" stroke="#0040A0" strokeWidth="2" />
        <circle cx="122" cy="36" r="18" fill="#FFF6D6" stroke="#D4A017" strokeWidth="2" />
        <path d="M115 36 h14 M122 29 v14" stroke="#D4A017" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="48" y="78" width="70" height="22" rx="10" fill="#FDE8E6" stroke="#D02010" strokeWidth="1.5" opacity="0.9" />
        <circle cx="62" cy="89" r="3" fill="#D02010" />
        <circle cx="74" cy="89" r="3" fill="#D02010" />
        <circle cx="86" cy="89" r="3" fill="#D02010" />
      </svg>
    );
  }
  if (variant === 'points') {
    return (
      <svg viewBox="0 0 160 120" className="w-28 h-20 mx-auto" aria-hidden>
        <circle cx="80" cy="55" r="36" fill="#FFF6D6" stroke="#D4A017" strokeWidth="2.5" />
        <path d="M80 30 L88 48 L108 50 L93 64 L97 84 L80 74 L63 84 L67 64 L52 50 L72 48 Z" fill="#D4A017" />
        <rect x="30" y="92" width="100" height="10" rx="5" fill="#E8F0FC" />
        <rect x="30" y="92" width="42" height="10" rx="5" fill="#0040A0" />
      </svg>
    );
  }
  if (variant === 'corrections') {
    return (
      <svg viewBox="0 0 160 120" className="w-28 h-20 mx-auto" aria-hidden>
        <rect x="36" y="22" width="88" height="76" rx="10" fill="#E8F0FC" stroke="#0040A0" strokeWidth="2" />
        <path d="M52 48 h56 M52 62 h40 M52 76 h48" stroke="#94A3B8" strokeWidth="3" strokeLinecap="round" />
        <circle cx="118" cy="88" r="20" fill="#DCFCE7" stroke="#16A34A" strokeWidth="2.5" />
        <path d="M108 88 L115 95 L130 78" fill="none" stroke="#16A34A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (variant === 'celebrate') {
    return (
      <svg viewBox="0 0 160 120" className="w-28 h-20 mx-auto" aria-hidden>
        <path d="M50 78 L80 30 L110 78 Z" fill="#FFF6D6" stroke="#D4A017" strokeWidth="2" />
        <circle cx="80" cy="55" r="12" fill="#D4A017" />
        <path d="M30 40 L40 55 M20 55 L38 58 M130 40 L120 55 M140 55 L122 58" stroke="#D02010" strokeWidth="3" strokeLinecap="round" />
        <path d="M45 95 h70" stroke="#0040A0" strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 160 120" className="w-28 h-20 mx-auto" aria-hidden>
      <circle cx="80" cy="58" r="34" fill="#E8F0FC" stroke="#0040A0" strokeWidth="2" />
      <path d="M62 58 h36 M80 40 v36" stroke="#0040A0" strokeWidth="3" strokeLinecap="round" />
      <circle cx="110" cy="36" r="10" fill="#FDE8E6" stroke="#D02010" strokeWidth="2" />
    </svg>
  );
};

export const EmptyStateCard: React.FC<{
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  variant?: EmptyIllustrationVariant;
}> = ({ title, description, icon, action, variant = 'generic' }) => (
  <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-gradient-to-b from-slate-50 via-white to-blue-50/30 p-8 sm:p-10 text-center shadow-xs">
    <div className="mb-3">
      {icon ? (
        <div className="mx-auto w-16 h-16 rounded-2xl bg-gradient-to-br from-[#0040A0]/10 to-[#D02010]/10 flex items-center justify-center text-[#0040A0]">
          {icon}
        </div>
      ) : (
        <EmptyIllustration variant={variant} />
      )}
    </div>
    <h3 className="text-base font-bold text-slate-900">{title}</h3>
    <p className="mt-1.5 text-xs sm:text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">{description}</p>
    {action && <div className="mt-5 flex justify-center">{action}</div>}
  </div>
);

/* ------------------------------------------------------------------ */
/*  Stat pill                                                          */
/* ------------------------------------------------------------------ */

export const StatPill: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'default' | 'gold' | 'success' | 'brand';
}> = ({ label, value, hint, tone = 'default' }) => {
  const tones = {
    default: 'bg-white/10 border-white/10 text-white',
    gold: 'bg-amber-400/20 border-amber-300/30 text-amber-100',
    success: 'bg-emerald-400/15 border-emerald-300/25 text-emerald-100',
    brand: 'bg-white/15 border-white/20 text-white'
  };
  return (
    <div className={`p-3 sm:p-3.5 rounded-xl backdrop-blur-xs border ${tones[tone]}`}>
      <div className="text-[11px] font-medium opacity-80">{label}</div>
      <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums mt-0.5">{value}</div>
      {hint && <div className="text-[11px] font-medium opacity-90 mt-0.5">{hint}</div>}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/*  Quick icons used in hero banners                                   */
/* ------------------------------------------------------------------ */

export const HeroIcons = {
  Trophy,
  Award,
  Star,
  Flame,
  Zap,
  Target,
  CheckCircle2,
  MessageSquare,
  Crown,
  Sparkles
};


/* ------------------------------------------------------------------ */
/*  Person avatar with photo or branded placeholder                    */
/* ------------------------------------------------------------------ */

const AVATAR_PALETTE = [
  'from-[#0040A0] to-[#003080]',
  'from-sky-500 to-blue-700',
  'from-emerald-500 to-teal-700',
  'from-violet-500 to-indigo-700',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-[#D02010]',
  'from-cyan-500 to-blue-600',
  'from-fuchsia-500 to-purple-700'
];

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function colorIndex(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h + name.charCodeAt(i) * (i + 1)) % 997;
  return h % AVATAR_PALETTE.length;
}

export type PersonAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASS: Record<PersonAvatarSize, string> = {
  xs: 'w-7 h-7 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-xl',
  xl: 'w-20 h-20 text-2xl'
};

export const PersonAvatar: React.FC<{
  name: string;
  photoUrl?: string | null;
  /** Photo slot such as "student:abc"; the picture is loaded securely when one exists */
  avatarKey?: string | null;
  size?: PersonAvatarSize;
  role?: 'student' | 'teacher' | 'parent' | 'admin' | 'staff';
  className?: string;
  rounded?: 'full' | 'xl' | '2xl';
}> = ({ name, photoUrl: photoProp, avatarKey, size = 'md', role, className = '', rounded = 'full' }) => {
  const loaded = useAvatarUrl(avatarKey);
  const photoUrl = photoProp || loaded;
  const initials = initialsFromName(name);
  const gradient = AVATAR_PALETTE[colorIndex(name)];
  const round =
    rounded === 'full' ? 'rounded-full' : rounded === '2xl' ? 'rounded-2xl' : 'rounded-xl';
  const dim = SIZE_CLASS[size];

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        title={name}
        className={`${dim} ${round} object-cover shrink-0 ring-2 ring-white shadow-sm ${className}`}
      />
    );
  }

  // Placeholder: gradient + initials + subtle role cue
  const roleRing =
    role === 'teacher' || role === 'staff'
      ? 'ring-2 ring-amber-300/80'
      : role === 'student'
        ? 'ring-2 ring-sky-200/90'
        : role === 'admin'
          ? 'ring-2 ring-[#0040A0]/40'
          : 'ring-2 ring-white/80';

  return (
    <div
      title={name}
      className={`${dim} ${round} bg-gradient-to-br ${gradient} text-white font-bold flex items-center justify-center shrink-0 shadow-md ${roleRing} ${className}`}
      aria-label={name}
    >
      <span className="drop-shadow-sm select-none">{initials}</span>
    </div>
  );
};
