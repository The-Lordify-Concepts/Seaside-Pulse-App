import React, { useMemo } from 'react';
import { usePulse } from '../../context/PulseContext';
import { sectionOverview } from '../../../shared/oversight';
import { Card, Pill } from './ui';

/** What each part of the school is doing. Section admins see their own section only. */
export const OverviewTab: React.FC<{ section?: string }> = ({ section }) => {
  const { classes, students, teachers, activities, calendar } = usePulse();
  const rows = useMemo(
    () => sectionOverview({ classes, students, teachers, activities, calendar }).filter((r) => !section || r.section === section),
    [classes, students, teachers, activities, calendar, section]
  );
  return (
    <div className="space-y-5">
      {rows.map((r) => (
        <Card key={r.section} title={r.section} subtitle={r.classes === 0 ? 'No classes have been set up in this section yet.' : `${r.classes} ${r.classes === 1 ? 'class' : 'classes'} · ${r.students} ${r.students === 1 ? 'student' : 'students'} · ${r.teachers} ${r.teachers === 1 ? 'teacher' : 'teachers'}`}>
          {r.classes > 0 && (
            <>
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3"><dt className="text-slate-500">Awards in the last 7 days</dt><dd className="text-xl font-bold text-slate-900 tabular-nums">{r.awardsThisWeek}</dd></div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3"><dt className="text-slate-500">Points in the last 7 days</dt><dd className="text-xl font-bold text-slate-900 tabular-nums">{r.pointsThisWeek}</dd></div>
              </dl>
              {r.quietToday.length > 0 && (
                <div className="mt-3 text-xs">
                  <div className="font-semibold text-slate-700 mb-1.5">No points given yet today</div>
                  <div className="flex flex-wrap gap-1.5">{r.quietToday.map((t) => <Pill key={t.id} tone="amber">{t.name} ({t.assignedClasses.join(', ')})</Pill>)}</div>
                </div>
              )}
            </>
          )}
        </Card>
      ))}
    </div>
  );
};
