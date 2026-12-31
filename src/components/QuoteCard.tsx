import React from 'react';
import { quoteOfDay, THEME_LABEL } from '../../shared/quotes';

/** A new thought every day, the same for everyone. */
export const QuoteCard: React.FC = () => {
  const q = quoteOfDay();
  return (
    <figure aria-label="Thought for today" className="tone-gold print:hidden relative overflow-hidden rounded-2xl px-5 py-5 sm:px-6 text-slate-950">
      <span aria-hidden="true" className="absolute -top-5 right-3 text-[9rem] font-extrabold leading-none text-white/35 select-none">”</span>
      <figcaption className="relative text-xs font-semibold">Thought for today · {THEME_LABEL[q.theme]}</figcaption>
      <blockquote className="relative mt-1.5 max-w-3xl text-base sm:text-lg font-bold leading-snug tracking-tight">{q.text}</blockquote>
    </figure>
  );
};
