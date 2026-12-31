import React, { useEffect, useState } from 'react';
import { AlertCircle, AtSign } from 'lucide-react';
import { Btn, Field, inputCls } from './admin/ui';
import { FormDialog, FormNote } from './ui/Form';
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
    <FormDialog
      title="Change username" subtitle="You type this, with your password, to sign in" icon={AtSign} size="sm" onClose={onClose} onSubmit={submit}
      footer={<><Btn type="button" tone="quiet" onClick={onClose}>Cancel</Btn><Btn type="submit" disabled={busy || !valid}>Save username</Btn></>}
    >
      <Field label="Username" hint="Choose something you will remember."><input value={value} onChange={(e) => setValue(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" className={inputCls} /></Field>
      {error && <FormNote tone="error" icon={AlertCircle}>{error}</FormNote>}
    </FormDialog>
  );
};
