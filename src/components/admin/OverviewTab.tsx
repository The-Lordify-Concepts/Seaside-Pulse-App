import React, { useMemo } from 'react';
import { Award, TrendingUp } from 'lucide-react';
import { StatTile } from '../ui/Kit';
import { usePulse } from '../../context/PulseContext';
import { dailyClasses, sectionOverview } from '../../../shared/oversight';
import { Card, Pill } from './ui';

/** What each part of the school is doing. Section admins see their own section only. */
export const OverviewTab: React.FC<{ section?: string }> = ({ section }) => {
  const { classes, students, teachers, activities, calendar, homework, registers } = usePulse();
  const rows = useMemo(
    () => sectionOverview({ classes, students, teachers, activities, calendar, homework, registers }).filter((r) => !section || r.section === section),
    [classes, students, teachers, activities, calendar, homework, registers, section]
  );
  return (
    <div className="space-y-5">
      {rows.map((r) => (
        <Card key={r.section} title={r.section} subtitle={r.classes === 0 ? 'No classes have been set up in this section yet.' : `${r.classes} ${r.classes === 1 ? 'class' : 'classes'} · ${r.students} ${r.students === 1 ? 'student' : 'students'} · ${r.teachers} ${r.teachers === 1 ? 'teacher' : 'teachers'}`}>
          {r.classes > 0 && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <StatTile label="Awards in the last 7 days" value={r.awardsThisWeek} icon={<Award />} tone="gold" />
                <StatTile label="Points in the last 7 days" value={r.pointsThisWeek} icon={<TrendingUp />} />
              </div>
              {r.quietToday.length > 0 && (
                <div className="mt-3 text-xs">
                  <div className="font-semibold text-slate-700 mb-1.5">No points given yet today</div>
                  <div className="flex flex-wrap gap-1.5">{r.quietToday.map((t) => <Pill key={t.id} tone="amber">{t.name} ({dailyClasses(t).join(', ')})</Pill>)}</div>
                </div>
              )}
            </>
          )}
        </Card>
      ))}
    </div>
  );
};
