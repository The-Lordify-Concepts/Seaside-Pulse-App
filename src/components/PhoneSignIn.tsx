import React, { useEffect, useState } from 'react';
import { ArrowRight, MessageCircle, Phone } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

/** Phone number + 6-digit WhatsApp code. Used by parents and teachers. */
export const PhoneSignIn: React.FC<{ onError: (m: string | null) => void }> = ({ onError }) => {
  const { loginWithPhoneCode } = useAuth();
  const [step, setStep] = useState<'number' | 'code'>('number');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [devCode, setDevCode] = useState<string | undefined>();
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    onError(null);
    setBusy(true);
    try {
      const r = await api.phoneRequest(phone);
      setDevCode(r.devCode);
      setStep('code');
      setCooldown(30);
    } catch (err) {
      onError(err instanceof ApiError && err.status < 500 && err.status !== 0 ? err.message : 'We could not reach the school system. Please check your connection and try again.');
    }
    setBusy(false);
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    setBusy(true);
    const r = await loginWithPhoneCode(phone, code);
    if (!r.success) onError(r.error || 'That code did not work. Please try again.');
    setBusy(false);
  };

  const input = 'w-full pl-9 pr-3 py-3 text-base rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0] bg-white';

  if (step === 'number') {
    return (
      <form onSubmit={send} className="space-y-4">
        <div>
          <label htmlFor="pulse-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">Your phone number</label>
          <div className="relative">
            <Phone className="absolute left-3 top-3.5 w-4 h-4 text-slate-500" />
            <input id="pulse-phone" type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 123 4567" className={input} />
          </div>
          <p className="text-xs text-slate-500 mt-1.5">Use the number the school has for you. We will send a 6-digit code to your WhatsApp.</p>
        </div>
        <button type="submit" disabled={busy || phone.trim().length < 7} className="w-full flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full bg-[#0040A0] hover:bg-[#003080] disabled:opacity-60 text-white text-sm font-bold shadow-md">
          <MessageCircle className="w-4 h-4" /> {busy ? 'Sending…' : 'Send me a code'}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className="space-y-4">
      <p className="text-sm text-slate-700 leading-relaxed">
        If <strong>{phone}</strong> is registered with the school, a 6-digit code is on its way to your WhatsApp.
      </p>
      {devCode && <p className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">Test mode: your code is <strong className="font-mono">{devCode}</strong></p>}
      <div>
        <label htmlFor="pulse-code" className="block text-xs font-semibold text-slate-700 mb-1.5">6-digit code</label>
        <input id="pulse-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" className="w-full px-3 py-3 text-center text-2xl tracking-[0.5em] font-mono rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0] bg-white" />
      </div>
      <button type="submit" disabled={busy || code.length !== 6} className="w-full flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full bg-[#0040A0] hover:bg-[#003080] disabled:opacity-60 text-white text-sm font-bold shadow-md">
        <span>{busy ? 'Checking…' : 'Sign in'}</span><ArrowRight className="w-4 h-4" />
      </button>
      <div className="flex items-center justify-between text-xs">
        <button type="button" onClick={() => { setStep('number'); setCode(''); onError(null); }} className="text-[#0040A0] font-medium">Use a different number</button>
        <button type="button" disabled={cooldown > 0 || busy} onClick={() => send()} className="text-[#0040A0] font-medium disabled:text-slate-500">
          {cooldown > 0 ? `Send again in ${cooldown}s` : 'Send the code again'}
        </button>
      </div>
      <p className="text-xs text-slate-500">No WhatsApp message? Check the number, or ask the school office, or sign in with email instead.</p>
    </form>
  );
};
