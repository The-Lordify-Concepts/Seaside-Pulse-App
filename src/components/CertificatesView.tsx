import { can } from '../../shared/access';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, Download, Printer, RefreshCw, Share2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import type { Certificate } from '../types/pulse';
import { certificateWords, LEVEL_TITLE } from '../../shared/certificates';
import { safeFileName } from '../../shared/reports';
import { certificateText, drawCertificate } from '../lib/certificate';
import { EmptyState } from './ui/AppStates';
import { Btn, Card } from './admin/ui';

/** The certificate itself, with ways to keep it. */
export const CertificateDialog: React.FC<{ cert: Certificate; onClose: () => void }> = ({ cert, onClose }) => {
  const [pic, setPic] = useState<{ url: string; file: File } | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    let url = '';
    let gone = false;
    setPic(null); setFailed(false);
    drawCertificate(cert).then((blob) => {
      if (gone) return;
      url = URL.createObjectURL(blob);
      setPic({ url, file: new File([blob], `${safeFileName(`certificate-${cert.name}-${cert.termName}`).replace(/\.csv$/, '')}.png`, { type: 'image/png' }) });
    }).catch(() => !gone && setFailed(true));
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [cert]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('printing-certificate');
    return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('printing-certificate'); };
  }, [onClose]);
  const canShare = !!pic && !!navigator.canShare?.({ files: [pic.file] });
  return createPortal(
    <div className="certificate-sheet fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Certificate for ${cert.name}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-2xl w-full max-w-4xl p-3 sm:p-5 space-y-3 max-h-[94vh] overflow-y-auto">
        <div className="print:hidden flex items-center justify-between gap-3">
          <h2 className="text-sm sm:text-base font-bold text-slate-900">{LEVEL_TITLE[cert.level]}</h2>
          <button autoFocus onClick={onClose} aria-label="Close" className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>
        {pic ? <img src={pic.url} alt={certificateText(cert)} className="w-full h-auto border border-slate-200" /> : (
          <div className="aspect-[1.414] flex items-center justify-center bg-slate-50 text-xs text-slate-600" role="status">{failed ? 'The certificate could not be drawn. Please close this and try again.' : 'Preparing the certificate…'}</div>
        )}
        <div className="print:hidden flex flex-wrap justify-end gap-2">
          {canShare && <Btn tone="quiet" onClick={() => navigator.share({ files: [pic!.file], title: 'Certificate' }).catch(() => undefined)}><Share2 className="w-4 h-4" /> Share or save</Btn>}
          <Btn tone="quiet" disabled={!pic} onClick={() => { const a = document.createElement('a'); a.href = pic!.url; a.download = pic!.file.name; a.click(); setNote('Saved to your downloads.'); }}><Download className="w-4 h-4" /> Download picture</Btn>
          <Btn disabled={!pic} onClick={() => window.print()}><Printer className="w-4 h-4" /> Print</Btn>
        </div>
        <p className="print:hidden text-xs text-slate-600 text-right" aria-live="polite">{note}</p>
      </div>
    </div>,
    document.body
  );
};

/** Parents and students ask for their end-of-term certificates here. */
export const CertificatesView: React.FC = () => {
  const { currentUser } = useAuth();
  const { certificates, certificateTerm: term, currentFamily, students, run, busy } = usePulse();
  const [openId, setOpenId] = useState<string | null>(null);
  const role = currentUser?.role;
  const open = certificates.find((c) => c.id === openId);
  const people = useMemo(() => {
    const kids = students.filter((s) => s.isActive !== false && (role === 'student' ? s.id === currentUser?.linkedEntities.studentId : s.familyId === currentFamily?.id)).map((s) => ({ for: 'student' as const, id: s.id, name: s.name, about: s.className }));
    return role === 'parent' && currentFamily ? [...kids, { for: 'family' as const, id: currentFamily.id, name: currentFamily.displayTitle, about: 'The whole family together' }] : kids;
  }, [students, currentFamily, role, currentUser]);
  const of = (p: (typeof people)[number]) => certificates.find((c) => c.termId === term?.id && c.for === p.for && (p.for === 'student' ? c.studentId === p.id : true));
  const ask = async (p: (typeof people)[number], show: boolean) => {
    const r = await run('requestCertificate', { for: p.for, id: p.id }, { quiet: show });
    if (r.ok && show) setOpenId((r.data as { id: string }).id);
  };
  const earlier = certificates.filter((c) => c.termId !== term?.id);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Certificates</h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">{role === 'student' ? 'Your certificate shows the area where you did best this term.' : 'Each certificate shows the area where your child, or your family, did best in the term.'}</p>
      </header>
      {!term ? (
        <Card title="Not open yet"><EmptyState icon={<Award className="w-6 h-6" />} title="Certificates come at the end of the term" description="You will get a message when you can request yours." /></Card>
      ) : (
        <Card title={term.name}>
          <ul className="divide-y divide-slate-100">
            {people.map((p) => {
              const c = of(p);
              return (
                <li key={p.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <Award className={`w-8 h-8 shrink-0 ${c ? 'text-amber-600' : 'text-slate-500'}`} aria-hidden="true" />
                    <div className="min-w-0 text-xs text-slate-600">
                      <div className="font-semibold text-sm text-slate-900 break-words">{p.name}</div>
                      <div>{c ? `${LEVEL_TITLE[c.level]} · ${certificateWords(c).area}` : p.about}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {c && term.running && can(currentUser, 'getCertificates') && <Btn tone="quiet" disabled={busy} onClick={() => ask(p, false)} aria-label={`Update the certificate of ${p.name}`}><RefreshCw className="w-4 h-4" /> Update</Btn>}
                    {c ? <Btn onClick={() => setOpenId(c.id)}>View certificate</Btn> : can(currentUser, 'getCertificates') && <Btn disabled={busy} onClick={() => ask(p, true)}>Request certificate</Btn>}
                  </div>
                </li>
              );
            })}
          </ul>
          {people.length === 0 && <p className="text-xs text-slate-600">No child is linked to your account yet. Please ask the school office.</p>}
          {term.running && <p className="mt-2 text-xs text-slate-600">The term is still running. If more points come in, tap Update for the latest.</p>}
        </Card>
      )}
      {earlier.length > 0 && (
        <Card title="Earlier terms">
          <ul className="divide-y divide-slate-100">
            {earlier.map((c) => <li key={c.id} className="py-3 flex items-center justify-between gap-3 text-xs text-slate-600"><span className="min-w-0"><span className="block font-semibold text-sm text-slate-900 break-words">{c.name}</span>{c.termName} · {certificateWords(c).area}</span><Btn tone="quiet" onClick={() => setOpenId(c.id)}>View</Btn></li>)}
          </ul>
        </Card>
      )}
      {open && <CertificateDialog cert={open} onClose={() => setOpenId(null)} />}
    </div>
  );
};
