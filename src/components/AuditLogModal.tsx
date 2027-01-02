import React from 'react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { canViewAuditLogs, canViewFullAuditLogs, getPermittedAuditLogs } from '../utils/permissions';
import { RecordTab } from './admin/RecordTab';
import { Card } from './admin/ui';

/** What a teacher did in PULSE. The Super Admin gets the record of everyone instead. */
export const AuditLogModal: React.FC = () => {
  const { currentUser } = useAuth();
  const { auditLogs } = usePulse();
  if (canViewFullAuditLogs(currentUser)) return <RecordTab />;
  if (!canViewAuditLogs(currentUser)) return <Card title="Not available"><p className="text-xs text-slate-600">This page is for teachers and the Super Admin.</p></Card>;
  const logs = getPermittedAuditLogs(currentUser, auditLogs);
  return (
    <Card title="My actions" subtitle="What you did in PULSE: points, messages and corrections. The Super Admin can see it too.">
      {logs.length === 0 ? <p className="text-xs text-slate-500">Nothing has been recorded yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {logs.map((l) => (
            <li key={l.id} className="py-3 text-xs">
              <p className="text-slate-800 break-words">{l.details}</p>
              <p className="text-slate-500 mt-0.5">{new Date(l.timestamp).toLocaleString()}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};
