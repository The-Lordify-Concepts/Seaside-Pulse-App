import React from 'react';
import { PlusCircle, Star } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { schoolDay, teachersWithoutAwards } from '../../shared/oversight';
import { Btn } from './admin/ui';

/** On the teacher's own page until the first award of a school day. */
export const AwardReminder: React.FC<{ onAward: () => void }> = ({ onAward }) => {
  const { currentUser } = useAuth();
  const { teachers, activities, calendar, classes, homework, registers, activeTerm } = usePulse();
  const mine = teachers.filter((t) => t.id === currentUser?.linkedEntities.teacherId);
  if (!activeTerm || !teachersWithoutAwards(mine, activities, schoolDay(), calendar, classes, [...homework, ...registers]).length) return null;
  return (
    <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center gap-3 text-xs text-amber-950">
      <Star className="w-5 h-5 shrink-0 text-amber-600" aria-hidden="true" />
      <div className="flex-1 min-w-[180px]"><div className="font-bold text-sm">You have not awarded points today</div>Who did something well? Families hear about it today.</div>
      <Btn onClick={onAward}><PlusCircle className="w-4 h-4" /> Award points</Btn>
    </div>
  );
};
