import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import { Btn, Field, inputCls } from './admin/ui';
import { FormDialog, FormNote } from './ui/Form';
import { api, isApiConfigured } from '../lib/api';

interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
  /** First sign-in with a temporary password: the person cannot skip this step */
  forced?: boolean;
  onChanged?: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({ open, onClose, forced = false, onChanged }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!open) return null;

  const reset = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setSuccess(null);
    setSubmitting(false);
  };

  const handleClose = () => {
    if (forced && !success) return;
    reset();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword.length < 10) {
      setError('New password must be at least 10 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from your current password.');
      return;
    }

    if (!isApiConfigured()) {
      // Local / mock mode: accept change optimistically for demo UX
      setSuccess('Password updated for this session (demo mode — connect the API for permanent storage).');
      setTimeout(handleClose, 1600);
      return;
    }

    setSubmitting(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setSuccess('Password updated successfully. Use your new password next time you sign in.');
      onChanged?.();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(handleClose, 1600);
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Could not update password. Check your current password and try again.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormDialog
      title="Change password" subtitle={forced ? 'Choose your own password before you continue' : 'Keep your account safe'} icon={KeyRound} size="sm" onClose={forced ? undefined : handleClose} onSubmit={handleSubmit}
      footer={<>{!forced && <Btn type="button" tone="quiet" onClick={handleClose}>Cancel</Btn>}<Btn type="submit" disabled={submitting}>{submitting ? 'Saving…' : 'Save password'}</Btn></>}
    >
      {error && <FormNote tone="error" icon={AlertCircle}>{error}</FormNote>}
      {success && <FormNote tone="good" icon={CheckCircle2}>{success}</FormNote>}
      <Field label="Current password"><input type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={inputCls} /></Field>
      <Field label="New password" hint="At least 10 characters. Mix letters, numbers and symbols."><input type="password" autoComplete="new-password" required minLength={10} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inputCls} /></Field>
      <Field label="New password again"><input type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inputCls} /></Field>
    </FormDialog>
  );
};
