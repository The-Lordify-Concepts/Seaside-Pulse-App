import React, { useEffect, useState } from 'react';
import { AtSign, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { USERNAME_RE } from '../../shared/engine';

export const ChangeUsernameModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { currentUser, updateUserAccount } = useAuth();
  const { run, busy } = usePulse();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setValue(currentUser?.username || ''); setError(null); }
  }, [open, currentUser?.username]);

  if (!open) return null;
  const clean = value.trim().toLowerCase();
  const valid = USERNAME_RE.test(clean);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!valid) { setError('Use 3 to 30 characters: letters, numbers, dot, dash or underscore.'); return; }
    if (clean === (currentUser?.username || '')) { onClose(); return; }
    const r = await run('setUsername', { username: clean }, { quiet: true });
    if (!r.ok) { setError(r.message || 'That username could not be saved.'); return; }
    updateUserAccount({ username: clean });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Change username">
      <form onSubmit={submit} className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900"><AtSign className="w-5 h-5 text-[#0040A0]" /> Change username</div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-slate-500 hover:text-slate-700"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">Your username is what you type, with your password, to sign in. Choose something you will remember.</p>
        <div>
          <label htmlFor="new-username" className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
          <input id="new-username" value={value} onChange={(e) => setValue(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0]" />
        </div>
        {error && <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 min-h-[40px] rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
          <button type="submit" disabled={busy || !valid} className="px-4 min-h-[40px] rounded-lg text-xs font-semibold text-white bg-[#0040A0] disabled:opacity-50">Save username</button>
        </div>
      </form>
    </div>
  );
};
