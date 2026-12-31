import React, { useRef, useState } from 'react';
import { Camera, Trash2, X } from 'lucide-react';
import { PersonAvatar, type PersonAvatarSize } from './ui/Visuals';
import { removeAvatar, saveAvatar, useAvatarUrl } from '../lib/avatars';

type Role = 'student' | 'teacher' | 'parent' | 'admin' | 'staff';

/** Small camera button on top of an avatar. Opens a dialog to take, choose or remove a photo. */
export const EditableAvatar: React.FC<{
  avatarKey?: string | null;
  name: string;
  role?: Role;
  size?: PersonAvatarSize;
  rounded?: 'full' | 'xl' | '2xl';
  editable?: boolean;
  className?: string;
}> = ({ avatarKey, name, role, size = 'md', rounded = 'xl', editable = false, className = '' }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span className="relative inline-block shrink-0">
        <PersonAvatar name={name} avatarKey={avatarKey} size={size} role={role} rounded={rounded} className={className} />
        {editable && avatarKey && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setOpen(true); }}
            aria-label={`Change photo for ${name}`}
            className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-white text-[#0040A0] border border-slate-300 shadow flex items-center justify-center hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
        )}
      </span>
      {open && avatarKey && <PhotoDialog avatarKey={avatarKey} name={name} role={role} onClose={() => setOpen(false)} />}
    </>
  );
};

export const PhotoDialog: React.FC<{ avatarKey: string; name: string; role?: Role; onClose: () => void }> = ({ avatarKey, name, role, onClose }) => {
  const input = useRef<HTMLInputElement>(null);
  const has = !!useAvatarUrl(avatarKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isChild = avatarKey.startsWith('student:');

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true); setError('');
    try { await saveAvatar(avatarKey, f); onClose(); }
    catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const onRemove = async () => {
    setBusy(true); setError('');
    try { await removeAvatar(avatarKey); onClose(); }
    catch (err) { setError((err as Error).message); }
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={`Photo for ${name}`} onClick={onClose}>
      <div className="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <h2 className="font-display font-bold text-slate-900 text-lg">Photo for {name}</h2>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex justify-center my-5">
          <PersonAvatar name={name} avatarKey={avatarKey} size="xl" role={role} rounded="2xl" />
        </div>
        {isChild && (
          <p className="text-xs text-slate-500 mb-3 text-center leading-relaxed">
            A child's photo is visible only to your family, the child's teachers and the school office. It never appears on the public leaderboard.
          </p>
        )}
        {error && <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 mb-3">{error}</p>}
        <input ref={input} type="file" accept="image/*" onChange={onFile} className="sr-only" aria-label="Choose a photo" />
        <div className="grid gap-2">
          <button disabled={busy} onClick={() => input.current?.click()} className="inline-flex items-center justify-center gap-2 rounded-full bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white font-bold text-sm px-5 min-h-[44px]">
            <Camera className="w-4 h-4" /> {busy ? 'Working…' : has ? 'Take or choose a new photo' : 'Take or choose a photo'}
          </button>
          {has && (
            <button disabled={busy} onClick={onRemove} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold text-sm px-4 py-2.5">
              <Trash2 className="w-4 h-4" /> Remove photo
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
