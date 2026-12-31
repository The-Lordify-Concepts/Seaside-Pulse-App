import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, CalendarCheck, CheckCircle2, Clock, DoorOpen, HandHeart, HeartHandshake, MessageCircle, Minus, Plus, Presentation, Sparkles, X, type LucideIcon } from 'lucide-react';
import type { CategoryId, CategoryRule } from '../../types/pulse';
import { Curves, TONE_CLASS, type Tone } from './Kit';

/** The shared look of every form: a colour header, solid boxes, and choices that light up. */

const FormHead: React.FC<{ title: string; subtitle?: React.ReactNode; icon: LucideIcon; tone: Tone; right?: React.ReactNode; onClose?: () => void }> = ({ title, subtitle, icon: Icon, tone, right, onClose }) => (
  <header className={`relative shrink-0 overflow-hidden px-5 py-5 sm:px-7 ${TONE_CLASS[tone]}`}>
    <Curves />
    <div className="relative flex items-center gap-3.5">
      <span className={`form-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-lg ${tone === 'gold' ? 'bg-slate-950 text-white' : 'bg-white text-slate-950'}`}><Icon className="h-6 w-6" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-bold leading-tight sm:text-xl">{title}</h2>
        {subtitle && <p className={`mt-0.5 text-xs leading-snug ${tone === 'gold' ? 'text-slate-900' : 'text-white/90'}`}>{subtitle}</p>}
      </div>
      {right}
      {onClose && <button type="button" onClick={onClose} aria-label="Close" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${tone === 'gold' ? 'bg-slate-950/10 hover:bg-slate-950/20' : 'bg-white/15 hover:bg-white/25'}`}><X className="h-5 w-5" aria-hidden="true" /></button>}
    </div>
  </header>
);

interface FormDialogProps {
  title: string;
  subtitle?: React.ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  /** Leave out when the person must finish before going on */
  onClose?: () => void;
  onSubmit?: (e: React.FormEvent) => void;
  /** Stays in view while the rest scrolls */
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

/** A pop-up window. It rises from the bottom on phones and sits in the middle on computers. */
export const FormDialog: React.FC<FormDialogProps> = ({ title, subtitle, icon, tone = 'blue', onClose, onSubmit, footer, size = 'md', children }) => {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    const key = (e: KeyboardEvent) => {
      const all = document.querySelectorAll('[data-form-dialog]');
      if (all[all.length - 1] !== panel.current) return;
      if (e.key === 'Escape') close.current?.();
      if (e.key !== 'Tab' || !panel.current) return;
      const stops = [...panel.current.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex="0"]')].filter((el) => !el.matches(':disabled') && el.getClientRects().length > 0);
      if (!stops.length) return;
      const [first, last] = [stops[0], stops[stops.length - 1]];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = scroll; before?.focus?.(); };
  }, []);
  const inside = (
    <>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7">{children}</div>
      {footer && <div className="form-foot flex shrink-0 flex-wrap items-center justify-end gap-2.5 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-7">{footer}</div>}
    </>
  );
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4" onClick={(e) => e.stopPropagation()}>
      <div ref={panel} data-form-dialog tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`form-panel sheet-up flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white outline-none sm:rounded-2xl ${{ sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' }[size]}`}>
        <FormHead title={title} subtitle={subtitle} icon={icon} tone={tone} onClose={onClose} />
        {onSubmit ? <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">{inside}</form> : inside}
      </div>
    </div>,
    document.body
  );
};

/** The same look for a form that sits on a page. */
export const FormCard: React.FC<{ title: string; subtitle?: React.ReactNode; icon: LucideIcon; tone?: Tone; right?: React.ReactNode; onClose?: () => void; children: React.ReactNode }> = ({ tone = 'blue', children, ...head }) => (
  <section aria-label={head.title} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
    <FormHead {...head} tone={tone} />
    <div className="p-5 sm:p-7">{children}</div>
  </section>
);

/** Two or three choices side by side; the chosen one is dark. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string; icon?: LucideIcon; disabled?: boolean }[]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="form-track flex gap-1.5 rounded-full p-1.5">
      {options.map(({ id, label: text, icon: Icon, disabled }) => (
        <button key={id} type="button" aria-pressed={value === id} disabled={disabled} onClick={() => onChange(id)}
          className={`flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-bold leading-tight disabled:opacity-40 sm:text-sm ${value === id ? 'tone-ink text-white' : 'text-slate-700 hover:bg-white/70'}`}>
          {Icon && <Icon className="hidden h-4 w-4 shrink-0 min-[360px]:block" aria-hidden="true" />}{text}
        </button>
      ))}
    </div>
  );
}

const LOOK: Record<CategoryId, [LucideIcon, Tone]> = {
  attendance_punctuality: [Clock, 'blue'],
  assignments: [BookOpen, 'gold'],
  projects: [Presentation, 'red'],
  behaviour_character: [HeartHandshake, 'ink'],
  participation: [Sparkles, 'blue'],
  pta_meetings: [DoorOpen, 'gold'],
  event_attendance: [CalendarCheck, 'blue'],
  communication: [MessageCircle, 'ink'],
  volunteering: [HandHeart, 'red']
};

export const CategoryPicker: React.FC<{ rules: CategoryRule[]; value: CategoryId; onChange: (id: CategoryId) => void }> = ({ rules, value, onChange }) => (
  <div role="group" aria-label="What is it for?" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
    {rules.map((r) => {
      const [Icon, tone] = LOOK[r.id] || [Sparkles, 'blue' as Tone];
      const on = value === r.id;
      return (
        <button key={r.id} type="button" aria-pressed={on} onClick={() => onChange(r.id)} className={`pick relative flex min-h-[104px] flex-col items-start justify-between gap-2 rounded-lg p-3 text-left ${on ? 'pick-on' : ''}`}>
          <span className={`flex h-10 w-10 items-center justify-center rounded-md ${TONE_CLASS[tone]}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
          {on && <CheckCircle2 className="tick absolute right-2.5 top-2.5 h-6 w-6 fill-[#0040A0] text-white" aria-hidden="true" />}
          <span className="text-xs font-bold leading-tight text-slate-950">{r.name}</span>
        </button>
      );
    })}
  </div>
);

/** Big minus and plus, with the usual amounts one tap away. */
export const PointsPicker: React.FC<{ label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; usual?: number[]; hint?: string }> = ({ label, value, onChange, min = 1, max = 50, usual = [5, 10, 15, 20], hint }) => {
  const step = (by: number) => onChange(Math.max(min, Math.min(max, (value || 0) + by)));
  const round = 'raised flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white text-slate-950 disabled:opacity-40';
  return (
    <div className="form-track rounded-xl p-4">
      <div className="flex items-center justify-between gap-3">
        <button type="button" aria-label="One point less" disabled={value <= min} onClick={() => step(-1)} className={round}><Minus className="h-6 w-6" aria-hidden="true" /></button>
        <label className="min-w-0 flex-1 text-center">
          <span className="block text-xs font-bold text-slate-700">{label}</span>
          <input type="number" inputMode="numeric" required min={min} max={max} value={value || (min <= 0 ? 0 : '')} onChange={(e) => onChange(Number(e.target.value))} className="points-box w-full text-center text-4xl font-extrabold tabular-nums text-[#0040A0]" />
        </label>
        <button type="button" aria-label="One point more" disabled={value >= max} onClick={() => step(1)} className={round}><Plus className="h-6 w-6" aria-hidden="true" /></button>
      </div>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {usual.map((n) => <button key={n} type="button" aria-pressed={value === n} aria-label={`${n} points`} onClick={() => onChange(n)} className={`min-h-[42px] min-w-[52px] rounded-full px-3 text-sm font-bold ${value === n ? 'tone-blue text-white' : 'border border-slate-200 bg-white text-slate-800'}`}>{n}</button>)}
      </div>
      {hint && <p className="mt-3 text-center text-xs text-slate-600">{hint}</p>}
    </div>
  );
};

/** One line that says what went wrong or what to know. */
export const FormNote: React.FC<{ tone?: 'info' | 'warn' | 'error' | 'good'; icon?: LucideIcon; children: React.ReactNode }> = ({ tone = 'info', icon: Icon, children }) => (
  <div role={tone === 'error' ? 'alert' : undefined} className={`flex items-start gap-2.5 rounded-lg p-3.5 text-xs leading-relaxed ${{ info: 'bg-indigo-50 text-indigo-950', warn: 'bg-amber-50 text-amber-950', error: 'bg-rose-50 text-rose-900', good: 'bg-emerald-50 text-emerald-900' }[tone]}`}>
    {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}<div className="min-w-0">{children}</div>
  </div>
);
