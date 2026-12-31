import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'pulse_install_dismissed_v1';

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as unknown as { standalone?: boolean }).standalone === true;

/** Friendly "put PULSE on your home screen" banner. Android uses the real
 *  install prompt; iPhone gets a two-step hint (Safari has no install API). */
export const InstallPrompt: React.FC = () => {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [hidden, setHidden] = useState(true);

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIos = /iphone|ipad|ipod/i.test(ua);

  useEffect(() => {
    let dismissed = false;
    try { dismissed = localStorage.getItem(DISMISS_KEY) === '1'; } catch { /* storage blocked */ }
    if (dismissed || isStandalone()) return;
    if (isIos) setHidden(false);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setHidden(false);
    };
    const onInstalled = () => setHidden(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [isIos]);

  if (hidden) return null;

  const dismiss = () => {
    setHidden(true);
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
    setHidden(true);
  };

  return (
    <div className="print:hidden rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs flex items-start gap-3" role="region" aria-label="Install the PULSE app">
      <div className="w-10 h-10 rounded-xl bg-indigo-700 text-white flex items-center justify-center shrink-0">
        <Download className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-display font-bold text-slate-900 text-sm">Keep PULSE on your phone</p>
        {isIos && !deferred ? (
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            Tap <Share className="inline w-3.5 h-3.5 -mt-0.5" /> <strong>Share</strong> in Safari, then <strong>Add to Home Screen</strong>.
          </p>
        ) : (
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">Open it like any app, straight from your home screen.</p>
        )}
        {deferred && (
          <button onClick={install} className="inline-flex items-center justify-center mt-2 px-5 min-h-[44px] rounded-full bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
            Add to home screen
          </button>
        )}
      </div>
      <button onClick={dismiss} aria-label="Dismiss" className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
