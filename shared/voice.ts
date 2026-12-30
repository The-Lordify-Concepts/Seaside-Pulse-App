// Have Your Say: the polls the school prepares for parents, and the parents' own suggestions,
// reports, recommendations and complaints. Only parents and the school's leaders ever receive any of it.
import type { AppSettings, Poll, PollAnswer, PollQuestion, VoiceKind, VoiceNote } from '../src/types/pulse';
import { schoolDay } from './oversight';

export const VOICE_KINDS: { id: VoiceKind; label: string; hint: string }[] = [
  { id: 'suggestion', label: 'Suggestion', hint: 'An idea to make the school better' },
  { id: 'recommendation', label: 'Recommendation', hint: 'Something or someone you would recommend' },
  { id: 'report', label: 'Report', hint: 'Something the school should know about' },
  { id: 'complaint', label: 'Complaint', hint: 'Something that is not right' }
];
export const voiceLabel = (k: VoiceKind) => VOICE_KINDS.find((x) => x.id === k)?.label || 'Message';

/** For writing to the school, once a week for each family. Answering a poll earns what the poll says. */
export const VOICE_POINTS = 5;
export const VOICE_POINTS_DAYS = 7;

export const QUESTION_KINDS: { id: PollQuestion['kind']; label: string }[] = [
  { id: 'choice', label: 'Choose one answer' },
  { id: 'many', label: 'Choose any that apply' },
  { id: 'rating', label: 'Rating from 1 to 5' },
  { id: 'text', label: 'Written answer' }
];

export const pollIsOpen = (p: Poll, settings: Pick<AppSettings, 'pollsOpen'>, today = schoolDay()): boolean =>
  settings.pollsOpen && p.status === 'open' && (!p.closesOn || today <= p.closesOn);

/** Checks one family's answers against the questions. Gives them back tidied, or says what is missing. */
export const readAnswers = (questions: PollQuestion[], given: unknown): PollAnswer['answers'] | string => {
  const src = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
  const out: PollAnswer['answers'] = {};
  for (const [i, q] of questions.entries()) {
    const v = Object.prototype.hasOwnProperty.call(src, q.id) ? src[q.id] : undefined;
    const option = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < (q.options?.length || 0);
    if (q.kind === 'choice' && option(v)) out[q.id] = v;
    else if (q.kind === 'many' && Array.isArray(v) && v.length && v.every(option)) out[q.id] = [...new Set(v as number[])].sort((a, b) => a - b);
    else if (q.kind === 'rating' && Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5) out[q.id] = v as number;
    else if (q.kind === 'text' && typeof v === 'string' && v.trim()) out[q.id] = v.trim().slice(0, 1000);
    else if (!q.optional) return `Please answer question ${i + 1}: ${q.text}`;
  }
  return Object.keys(out).length ? out : 'Please answer at least one question.';
};

export interface QuestionResult { question: PollQuestion; answered: number; counts: { label: string; count: number }[]; average?: number; texts: { by: string; text: string }[] }

export const pollResults = (poll: Poll, all: PollAnswer[]): QuestionResult[] => {
  const mine = all.filter((a) => a.pollId === poll.id);
  return poll.questions.map((q) => {
    const given = mine.filter((a) => a.answers[q.id] !== undefined);
    const labels = q.kind === 'rating' ? ['1', '2', '3', '4', '5'] : q.kind === 'text' ? [] : q.options || [];
    const picked = (a: PollAnswer): number[] => { const v = a.answers[q.id]; return Array.isArray(v) ? v : typeof v === 'number' ? [q.kind === 'rating' ? v - 1 : v] : []; };
    const counts = labels.map((label, i) => ({ label, count: given.filter((a) => picked(a).includes(i)).length }));
    return {
      question: q, answered: given.length, counts,
      average: q.kind === 'rating' && given.length ? Math.round((given.reduce((n, a) => n + (a.answers[q.id] as number), 0) / given.length) * 10) / 10 : undefined,
      texts: q.kind === 'text' ? given.map((a) => ({ by: a.byName, text: String(a.answers[q.id]) })) : []
    };
  });
};

/** The answers as a table for Excel: one row for each parent. */
export const pollRows = (poll: Poll, all: PollAnswer[]): string[][] => [
  ['Parent', 'Family', 'Date', ...poll.questions.map((q) => q.text)],
  ...all.filter((a) => a.pollId === poll.id).map((a) => [
    a.byName, a.familyName, schoolDay(a.at),
    ...poll.questions.map((q) => {
      const v = a.answers[q.id];
      if (v === undefined) return '';
      if (Array.isArray(v)) return v.map((i) => q.options?.[i] || '').join('; ');
      return q.kind === 'choice' ? q.options?.[v as number] || '' : String(v);
    })
  ])
];

export const voiceRows = (notes: VoiceNote[]): string[][] => [
  ['Date', 'Kind', 'Parent', 'Family', 'About', 'Section', 'What they wrote', 'Status', 'Reply'],
  ...notes.map((n) => [schoolDay(n.at), voiceLabel(n.kind), n.byName, n.familyName, n.studentName || 'The school', n.section || '', n.text, n.status === 'new' ? 'New' : 'Handled', n.reply || ''])
];
