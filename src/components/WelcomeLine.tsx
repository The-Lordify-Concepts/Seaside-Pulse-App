import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { localNow } from '../../shared/calendar';
import { isLeader, roleTitle } from '../utils/permissions';

/** The first thing the school's administrators and leaders see: their name and their position. */
export const WelcomeLine: React.FC = () => {
  const { currentUser } = useAuth();
  if (!currentUser || !isLeader(currentUser)) return null;
  const hour = Number(localNow().time.slice(0, 2));
  return (
    <section aria-label="Signed in as" className="print:hidden hidden sm:flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <p className="text-sm sm:text-base text-slate-700">Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, <span className="font-bold text-slate-900">{currentUser.name}</span></p>
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0040A0] text-white text-xs font-semibold"><ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />{roleTitle(currentUser)}</span>
    </section>
  );
};
