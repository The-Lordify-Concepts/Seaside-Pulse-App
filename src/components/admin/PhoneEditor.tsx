import React, { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { usePulse } from '../../context/PulseContext';
import { Btn, inputCls } from './ui';

type Account = NonNullable<ReturnType<typeof usePulse>['accounts']>[number];

/** Office tool: set a person's phone number and record whether they agreed to WhatsApp alerts. */
export const PhoneEditor: React.FC<{ account?: Account; fallbackPhone?: string }> = ({ account, fallbackPhone }) => {
  const { run, busy } = usePulse();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(account?.phone || '');
  const [consent, setConsent] = useState(!!account?.whatsappOptIn);

  if (!account) {
    return <div className="text-[11px] text-slate-500">{fallbackPhone ? `${fallbackPhone} · ` : ''}Create a sign-in to use phone features.</div>;
  }

  const status = !account.phone
    ? 'No phone number'
    : `${account.phone} · ${account.whatsappOptIn ? (account.whatsappOptInSource === 'office' ? 'WhatsApp alerts on (consent recorded by office)' : 'WhatsApp alerts on') : 'WhatsApp alerts off'}${account.phoneVerified ? ' · verified' : ''}`;

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
        <MessageCircle className="w-3.5 h-3.5 text-emerald-600" /> <span>{status}</span>
        <button type="button" onClick={() => setOpen(true)} className="text-[#0040A0] font-semibold underline underline-offset-2">{account.phone ? 'Edit' : 'Add phone'}</button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-2 sm:grid-cols-[1fr_auto_auto] items-end bg-slate-50 border border-slate-200 rounded-lg p-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await run('setContact', { userId: account.id, phone, whatsappConsent: consent });
        if (r.ok) setOpen(false);
      }}
    >
      <label className="text-[11px] text-slate-600">Phone number
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="0803 123 4567" className={`${inputCls} mt-1`} />
      </label>
      <label className="flex items-start gap-2 text-[11px] text-slate-700 max-w-[260px]">
        <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>This person agreed to receive WhatsApp alerts from the school</span>
      </label>
      <div className="flex gap-2"><Btn type="submit" disabled={busy}>Save</Btn><Btn type="button" tone="quiet" onClick={() => setOpen(false)}>Cancel</Btn></div>
    </form>
  );
};
