import { can } from '../../../shared/access';
import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePulse } from '../../context/PulseContext';
import { certificateWords, CERTIFICATE_LEVELS, LEVEL_TITLE } from '../../../shared/certificates';
import { shortDate } from '../../../shared/calendar';
import { schoolDay } from '../../../shared/oversight';
import { CertificateDialog } from '../CertificatesView';
import { Btn, Card, Field, inputCls, Pill } from './ui';

/** Opens the certificates at the end of a term, and gives the office copies to print. */
export const CertificatesTab: React.FC = () => {
  const { currentUser } = useAuth();
  const { certificates, certificateTerm: term, activeTerm, settings, students, families, run, busy } = usePulse();
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const role = currentUser?.role;
  const open = certificates.find((c) => c.id === openId);
  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return [
      ...students.filter((s) => s.isActive !== false && s.name.toLowerCase().includes(t)).map((s) => ({ for: 'student' as const, id: s.id, name: s.name, about: s.className })),
      ...families.filter((f) => f.displayTitle.toLowerCase().includes(t)).map((f) => ({ for: 'family' as const, id: f.id, name: f.displayTitle, about: 'Family' }))
    ].slice(0, 12);
  }, [q, students, families]);

  return (
    <div className="space-y-5">
      <Card title="End-of-term certificates" subtitle="Parents and students request them in the app and get them at once. The area is the one with the most points in the term."
        right={role === 'admin' && activeTerm && <Btn tone={settings.certificatesOpen ? 'danger' : 'primary'} disabled={busy} onClick={() => { if (settings.certificatesOpen || window.confirm(`Open certificates for ${activeTerm.name} and tell parents and students?`)) void run('updateSettings', { patch: { certificatesOpen: !settings.certificatesOpen } }); }}>{settings.certificatesOpen ? 'Close for this term' : 'Open for this term'}</Btn>}>
        <div className="text-xs text-slate-700 space-y-2 leading-relaxed">
          <p>{term ? <><Pill tone="green">Open</Pill> Certificates can be requested for <strong>{term.name}</strong>.</> : <><Pill>Not open</Pill> Nobody can request certificates yet.</>}{activeTerm && !settings.certificatesOpen && role === 'admin' && ' Open them for the running term when its last awards are in. Once a new term starts, the old one opens by itself.'}</p>
          <p>{CERTIFICATE_LEVELS.excellence} points or more in the best area: Excellence. From {CERTIFICATE_LEVELS.achievement}: Achievement. Below that: Participation, so that every child who asks receives one.</p>
        </div>
      </Card>
      {role !== 'executive' && can(currentUser, 'getCertificates') && term && (
        <Card title="Print one for a family" subtitle="For parents who do not use the app.">
          <Field label="Name of the student or family"><span className="relative block"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputCls} pl-9`} /></span></Field>
          {q.trim().length > 1 && (found.length ? <ul className="mt-2 divide-y divide-slate-100">{found.map((p) => <li key={p.id} className="py-2 flex items-center justify-between gap-3 text-xs text-slate-600"><span className="min-w-0"><span className="block text-sm font-semibold text-slate-900 break-words">{p.name}</span>{p.about}</span><Btn tone="quiet" disabled={busy} onClick={async () => { const r = await run('requestCertificate', { for: p.for, id: p.id }, { quiet: true }); if (r.ok) setOpenId((r.data as { id: string }).id); }}>Make certificate</Btn></li>)}</ul> : <p className="mt-3 text-xs text-slate-600">Nobody with that name.</p>)}
        </Card>
      )}
      <Card title={`Certificates given (${certificates.length})`}>
        {certificates.length === 0 ? <p className="text-xs text-slate-600">None yet.</p> : (
          <ul className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {certificates.map((c) => <li key={c.id} className="py-3 flex items-center justify-between gap-3 text-xs text-slate-600"><span className="min-w-0"><span className="block text-sm font-semibold text-slate-900 break-words">{c.name}{c.className ? ` · ${c.className}` : ''}</span>{LEVEL_TITLE[c.level]}, {certificateWords(c).area}<br />{c.termName} · {shortDate(schoolDay(c.issuedAt))} · No. {c.code}</span><Btn tone="quiet" onClick={() => setOpenId(c.id)}>View</Btn></li>)}
          </ul>
        )}
      </Card>
      {open && <CertificateDialog cert={open} onClose={() => setOpenId(null)} />}
    </div>
  );
};
