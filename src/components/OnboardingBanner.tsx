import { can } from '../../shared/access';
import React, { useState } from 'react';
import { AlertCircle, PartyPopper, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';

const seenKey = (id: string) => `pulse_welcome_seen_${id}`;
const wasSeen = (id: string) => {
  try {
    return localStorage.getItem(seenKey(id)) === '1';
  } catch {
    return true; // if storage is blocked, never nag
  }
};

/** First-visit welcome for parents and students, plus a nudge when the account is not fully set up. */
export const OnboardingBanner: React.FC<{ onGo: (tab: string) => void }> = ({ onGo }) => {
  const { currentUser } = useAuth();
  const { currentFamily, students, loadState } = usePulse();
  const [dismissed, setDismissed] = useState(() => (currentUser ? wasSeen(currentUser.id) : true));
  if (!currentUser || loadState !== 'ready') return null;
  const role = currentUser.role;
  if (role !== 'parent' && role !== 'student') return null;

  const children = currentFamily?.children.length ?? 0;
  const incomplete = !currentFamily || (role === 'parent' && children === 0) || (role === 'student' && students.length === 0);

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(seenKey(currentUser.id), '1');
    } catch {
      /* ignore */
    }
  };

  if (incomplete) {
    return (
      <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-900">
        <AlertCircle className="w-5 h-5 shrink-0 text-amber-600" />
        <div>
          <div className="font-bold text-sm">Your account is almost ready</div>
          <p className="mt-0.5 leading-relaxed">
            {role === 'parent' ? 'We cannot see a child linked to your account yet.' : 'We cannot see your family linked to your account yet.'} Please ask the school office to finish linking it. Until then there is nothing to show here.
          </p>
        </div>
      </div>
    );
  }

  if (dismissed) return null;

  return (
    <div className="rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 to-white p-4 sm:p-5 flex items-start gap-3 shadow-xs" role="region" aria-label="Welcome">
      <PartyPopper className="w-6 h-6 shrink-0 text-[#0040A0]" />
      <div className="flex-1 text-xs sm:text-sm text-slate-700 leading-relaxed">
        <div className="text-sm sm:text-base font-bold text-slate-900">Welcome to PULSE, {currentUser.name.split(' ')[0]}</div>
        <p className="mt-1">
          {role === 'parent'
            ? 'PULSE brings your family and the school together. Your child earns points for good habits, and you earn points for taking part. Your family\'s rank is private: only you and the school can see it.'
            : 'You earn points for good habits at school, and they add up to your family\'s score. Check back to see what you have earned.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => { onGo('fair-formula'); dismiss(); }} className="px-3.5 min-h-[40px] rounded-lg bg-[#0040A0] text-white text-xs font-semibold">See how points work</button>
          {can(currentUser, 'messages') && <button onClick={() => { onGo('communications'); dismiss(); }} className="px-3.5 min-h-[40px] rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700">Open my messages</button>}
        </div>
      </div>
      <button onClick={dismiss} aria-label="Dismiss welcome" className="p-1 text-slate-500 hover:text-slate-700"><X className="w-4 h-4" /></button>
    </div>
  );
};
