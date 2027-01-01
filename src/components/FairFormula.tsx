import React from 'react';
import { BadgeCheck, EyeOff, Lock, Scale, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DAY_POINTS } from '../../shared/register';
import { HOMEWORK_EXTRA_POINTS, HOMEWORK_WEEK_POINTS } from '../../shared/homework';
import { usePulse } from '../context/PulseContext';

const Step: React.FC<{ n: number; title: string; children: React.ReactNode }> = ({ n, title, children }) => (
  <li className="flex gap-3">
    <span className="shrink-0 w-7 h-7 rounded-full bg-[#0040A0] text-white text-xs font-bold flex items-center justify-center">{n}</span>
    <div>
      <div className="text-sm font-bold text-slate-900">{title}</div>
      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-0.5">{children}</p>
    </div>
  </li>
);

export const FairFormula: React.FC = () => {
  const { currentUser } = useAuth();
  const { categoryRules, currentFamily, settings } = usePulse();
  const role = currentUser?.role;

  const studentRules = categoryRules.filter((r) => r.type === 'student');
  const parentRules = categoryRules.filter((r) => r.type === 'parent');
  const sw = studentRules.reduce((n, r) => n + r.currentWeight, 0);
  const pw = parentRules.reduce((n, r) => n + r.currentWeight, 0);
  const total = Math.max(1, sw + pw);

  const studentPct = Math.round(sw);
  const parentPct = Math.round(pw);
  const example = { children: (33 / 2) * (sw / 100), parents: 15 * (pw / 100) };

  // The family's real mix (only shown to a family about itself)
  let mine: { student: number; parent: number } | null = null;
  if (currentFamily && (role === 'parent' || role === 'student')) {
    const sum = (rules: typeof categoryRules) => rules.reduce((n, r) => n + (currentFamily.categoryScores?.[r.id] || 0), 0);
    const student = sum(studentRules);
    const parent = sum(parentRules);
    if (Math.round(student) + Math.round(parent) > 0) mine = { student: Math.round(student), parent: Math.round(parent) };
  }

  return (
    <div className="space-y-6">
      <header className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8">
        <h1 className="mt-1 text-xl sm:text-3xl font-bold tracking-tight text-slate-900">How family points work</h1>
        <p className="mt-2 text-sm text-slate-600 max-w-2xl leading-relaxed">
          Points from the children are shared by the number of children, so a bigger family has no head start. Then the children's part counts for {studentPct}% and the parents' part for {parentPct}%. The result is your Impact Score for the term.
        </p>

        <div className="mt-5" aria-label={`Designed mix: ${Math.round((sw / total) * 100)}% student, ${Math.round((pw / total) * 100)}% parent`}>
          <div className="flex h-9 rounded-lg overflow-hidden text-xs font-bold text-white">
            <div className="bg-[#0040A0] flex items-center justify-center" style={{ width: `${(sw / total) * 100}%` }}>{Math.round((sw / total) * 100)}% Student habits</div>
            <div className="bg-[#D02010] flex items-center justify-center" style={{ width: `${(pw / total) * 100}%` }}>{Math.round((pw / total) * 100)}% Parents</div>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">Designed mix across all categories, set by the school.</p>
        </div>

        {mine && (
          <div className="mt-4 rounded-lg bg-blue-50 border border-blue-100 p-3 text-xs text-slate-700">
            <div className="font-semibold text-slate-900">Your family this term</div>
            <div className="mt-0.5">
              {mine.student} of your Impact Score comes from student habits and {mine.parent} from parent participation
              {' '}({Math.round((mine.student / (mine.student + mine.parent)) * 100)}% / {Math.round((mine.parent / (mine.student + mine.parent)) * 100)}%).
            </div>
          </div>
        )}
      </header>

      <div className="grid lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900">Where points come from</h2>
          <ol className="mt-4 space-y-4">
            <Step n={1} title="Student habits">Teachers award points for projects, behaviour and class participation. Attendance comes from the daily register: {DAY_POINTS.present} points for a day on time and {DAY_POINTS.late} for a late one, so a full week on time gives {DAY_POINTS.present * 5}. An absent day gives none and takes none away.</Step>
            <Step n={2} title="Homework counts by the share done">A child who does all of a week's homework gets {HOMEWORK_WEEK_POINTS} points, whether it was 2 pieces or 15. Doing 9 out of 10 gives {Math.round(HOMEWORK_WEEK_POINTS * 0.9)}. So Nursery, Grade School and Secondary can all earn the same. Missed homework gives no points but takes none away, and being absent does not count. Excellent work can add up to {HOMEWORK_EXTRA_POINTS} more in a week.</Step>
            <Step n={3} title="Parent participation">Families earn points for confirming school messages, attending meetings and events, and volunteering.</Step>
            <Step n={4} title="Apply the Fair Formula">The children's points are divided by the number of children, then both parts are weighted. Corrected or removed points are taken off again. "This week" means the last 7 days and "this month" the last 30.</Step>
          </ol>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900">A worked example</h2>
          <p className="text-xs text-slate-500 mt-1">An imaginary family, not a real one.</p>
          <table className="mt-3 w-full text-xs">
            <tbody className="divide-y divide-slate-100">
              {[
                ['Ada is on time all week', 'Student', 10],
                ['Ada hands in a strong project', 'Student', 15],
                ['Her brother Tobi helps a classmate', 'Student', 8],
                ['A parent confirms a school notice', 'Parent', 5],
                ['A parent comes to the Open Day', 'Parent', 10]
              ].map(([what, who, pts]) => (
                <tr key={what as string}>
                  <td className="py-2 pr-3 text-slate-700">{what}</td>
                  <td className="py-2 pr-3 text-slate-500">{who}</td>
                  <td className="py-2 text-right font-mono tabular-nums">+{pts}</td>
                </tr>
              ))}
              <tr className="text-slate-600"><td className="py-2" colSpan={2}>Children: 33 points ÷ 2 children × {studentPct}%</td><td className="py-2 text-right font-mono tabular-nums">{example.children.toFixed(1)}</td></tr>
              <tr className="text-slate-600"><td className="py-2" colSpan={2}>Parents: 15 points × {parentPct}%</td><td className="py-2 text-right font-mono tabular-nums">{example.parents.toFixed(1)}</td></tr>
              <tr className="font-bold text-slate-900"><td className="py-2" colSpan={2}>Impact Score</td><td className="py-2 text-right font-mono tabular-nums">{Math.round(example.children + example.parents)}</td></tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-600">Categories count in proportion to the weights the school sets, shown below.</p>
        </section>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200 p-5">
        <h2 className="text-base font-bold text-slate-900">What each category is worth</h2>
        <div className="mt-3 grid sm:grid-cols-2 gap-x-8 gap-y-1 text-xs">
          {[...studentRules, ...parentRules].map((r) => (
            <div key={r.id} className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-700">{r.name}<span className="text-slate-500"> · {r.type === 'student' ? 'student' : 'parent'}</span></span>
              <span className="font-mono text-slate-600 whitespace-nowrap">{r.currentWeight}%{r.maxPointsPerEntry ? ` · up to ${r.maxPointsPerEntry}/entry` : ''}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="grid md:grid-cols-3 gap-4">
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <BadgeCheck className="w-5 h-5 text-emerald-600" />
          <h3 className="mt-2 text-sm font-bold text-slate-900">Every point is on record</h3>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">Each award shows who gave it, which student it was for, the category, and the date and time. Your family can see its own history and ask for a correction.</p>
        </section>
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <ShieldCheck className="w-5 h-5 text-[#0040A0]" />
          <h3 className="mt-2 text-sm font-bold text-slate-900">Safeguards against unfairness</h3>
          <ul className="mt-1 text-xs text-slate-600 leading-relaxed space-y-1 list-disc pl-4">
            <li>Teachers can only award points to their own classes.</li>
            <li>Large awards{settings.flagThresholdPoints > 0 ? ` (${settings.flagThresholdPoints} points or more)` : ''} and unusual patterns are sent to an administrator for review.</li>
            <li>Any change an administrator makes needs a written reason that is kept.</li>
          </ul>
        </section>
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <EyeOff className="w-5 h-5 text-slate-700" />
          <h3 className="mt-2 text-sm font-bold text-slate-900">Your rank is private</h3>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
            <Lock className="inline w-3 h-3 mr-1" />Only your family and the school can see where you stand. The public leaderboard shows just the top {settings.publicTopCount} families, and never the rest.
          </p>
        </section>
      </div>

      <p className="text-center text-xs text-slate-500 flex items-center justify-center gap-1.5"><Users className="w-3 h-3" /> Questions about a score? Use Corrections on any point entry, or contact the school office.</p>
    </div>
  );
};
