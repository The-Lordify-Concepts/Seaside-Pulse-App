import React, { useState } from 'react';
import { Download, KeyRound, X } from 'lucide-react';
import { downloadCsv } from '../../utils/download';
import type { TempCredential } from '../../lib/api';

export const Card: React.FC<{ title: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode }> = ({ title, subtitle, right, children }) => (
  <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 sm:p-5">
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-3">
      <div>
        <h2 className="text-sm sm:text-base font-bold text-slate-900">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>}
      </div>
      {right}
    </div>
    {children}
  </section>
);

export const inputCls = 'w-full text-sm p-2.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#0040A0] min-h-[42px]';

export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block text-xs font-semibold text-slate-700">
    <span className="block mb-1">{label}</span>
    {children}
    {hint && <span className="block mt-1 font-normal text-slate-500">{hint}</span>}
  </label>
);

export const Btn: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'quiet' | 'danger' }> = ({ tone = 'primary', className = '', ...p }) => (
  <button
    {...p}
    className={`inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[40px] rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
      tone === 'primary' ? 'bg-[#0040A0] text-white hover:bg-[#003080]' : tone === 'danger' ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100' : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
    } ${className}`}
  />
);

export const Pill: React.FC<{ tone?: 'green' | 'amber' | 'rose' | 'slate' | 'blue'; children: React.ReactNode }> = ({ tone = 'slate', children }) => (
  <span
    className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
      { green: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-800', rose: 'bg-rose-50 text-rose-700', blue: 'bg-blue-50 text-blue-700', slate: 'bg-slate-100 text-slate-600' }[tone]
    }`}
  >
    {children}
  </span>
);

/** Temporary passwords are shown once, here, and never stored by the browser. */
export const CredentialsDialog: React.FC<{ credentials: TempCredential[]; onClose: () => void }> = ({ credentials, onClose }) => {
  const [copied, setCopied] = useState(false);
  const many = credentials.length > 1;
  const roleName = (r?: string) => (r === 'parent' ? 'Parent' : r === 'student' ? 'Student' : r === 'teacher' ? 'Teacher' : r === 'admin' ? 'Super Admin' : r === 'section_admin' ? 'Section Admin' : r === 'executive' ? 'School Leader' : '');
  const text = credentials
    .map((c) => `${c.name}${c.role ? ` (${roleName(c.role)}${c.detail ? `, ${c.detail}` : ''})` : ''}\n  Username: ${c.username || c.email}\n  Temporary password: ${c.tempPassword}`)
    .join('\n\n');
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Sign-in details">
      <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4 max-h-[92vh] flex flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900"><KeyRound className="w-5 h-5 text-[#0040A0]" /> {many ? `Sign-in details (${credentials.length} people)` : 'Sign-in details'}</div>
          <button onClick={onClose} aria-label="Close" className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">These are shown <strong>once</strong>. {many ? 'Download the list now and hand each person their own details privately.' : 'Give them to the person privately.'} Each person must choose their own password at first sign-in, and can change their username any time from the account menu.</p>
        <pre className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 whitespace-pre-wrap break-all select-all overflow-y-auto min-h-[60px]">{text}</pre>
        <div className="flex flex-wrap justify-end gap-2">
          <Btn
            tone="quiet"
            onClick={() => downloadCsv('pulse-sign-in-details.csv', [['Name', 'Role', 'Class or family', 'Username', 'Temporary password'], ...credentials.map((c) => [c.name, roleName(c.role), c.detail || '', c.username || c.email, c.tempPassword])])}
          >
            <Download className="w-4 h-4" /> Download CSV
          </Btn>
          <Btn
            tone="quiet"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setCopied(true);
              } catch {
                /* the text is selectable as a fallback */
              }
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </Btn>
          <Btn onClick={() => { if (!many || window.confirm('Close this? The passwords will not be shown again.')) onClose(); }}>I have saved {many ? 'them' : 'it'}</Btn>
        </div>
      </div>
    </div>
  );
};
