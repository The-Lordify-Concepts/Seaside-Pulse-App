import React from 'react';
import { Quote } from 'lucide-react';
import { quoteOfDay, THEME_LABEL } from '../../shared/quotes';

/** A new thought every day, the same for everyone. */
export const QuoteCard: React.FC = () => {
  const q = quoteOfDay();
  return (
    <figure aria-label="Thought for today" className="print:hidden flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5">
      <Quote className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
      <div className="min-w-0">
        <blockquote className="font-display font-semibold text-slate-900 text-sm sm:text-base leading-snug">{q.text}</blockquote>
        <figcaption className="mt-1 text-xs text-amber-900">Thought for today · {THEME_LABEL[q.theme]}</figcaption>
      </div>
    </figure>
  );
};
