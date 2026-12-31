import React, { useEffect, useState } from 'react';
import { BellRing, Share, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { pushState, turnPushOff, turnPushOn, type PushState } from '../lib/push';
import { useMessagingAvailable } from '../lib/capabilities';
import { Btn } from './admin/ui';
import { FormDialog } from './ui/Form';

const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`; };

export function usePush() {
  const { addToast } = usePulse();
  const [state, setState] = useState<PushState>('loading');
  const [working, setWorking] = useState(false);
  useEffect(() => { let on = true; pushState().then((s) => on && setState(s)).catch(() => on && setState('unavailable')); return () => { on = false; }; }, []);
  const change = async (to: 'on' | 'off') => {
    setWorking(true);
    try {
      const s = await (to === 'on' ? turnPushOn() : turnPushOff());
      setState(s);
      if (s === 'on') addToast('success', 'Notifications are on', 'A first one is on its way to this device.');
    } catch {
      addToast('warning', 'Not completed', 'This device could not be connected. Check your internet connection and try again.');
    } finally { setWorking(false); }
  };
  return { state, working, change };
}

const IphoneSteps = () => (
  <span>On an iPhone, first tap <Share className="inline w-3.5 h-3.5 -mt-0.5" aria-hidden="true" /> <strong>Share</strong> and <strong>Add to Home Screen</strong>. Then open PULSE from its new icon and turn notifications on.</span>
);

const BLOCKED = 'This phone is blocking notifications from PULSE. Open the phone’s settings for this app or browser, allow notifications, then come back here.';
const WHY: Record<string, string> = {
  parent: 'Hear about your child’s awards, school messages and coming activities, like any other app.',
  student: 'Find out the moment you earn points or get new work.',
  teacher: 'Get messages from the office and a short reminder when you have not awarded points yet.',
  staff: 'Get replies from parents, coming activities and the list of teachers who gave no points.'
};
const DISMISS_KEY = 'pulse_push_later_v2';
const ASK_AGAIN = 3 * 86400000;

/** An invitation on the home page until notifications are on. “Not now” puts it away for three days. */
export const PushInvite: React.FC = () => {
  const { currentUser } = useAuth();
  const { state, working, change } = usePush();
  const [later, setLater] = useState(() => { try { const [id, at] = (localStorage.getItem(DISMISS_KEY) || '').split('|'); return id === currentUser?.id && Date.now() - Number(at) < ASK_AGAIN; } catch { return true; } });
  if (later || !['off', 'install', 'blocked'].includes(state)) return null;
  const dismiss = () => { setLater(true); try { localStorage.setItem(DISMISS_KEY, `${currentUser?.id || ''}|${Date.now()}`); } catch { /* ignore */ } };
  return (
    <section aria-label="Phone notifications" className="print:hidden rounded-2xl border border-blue-200 bg-white p-4 shadow-xs flex items-start gap-3">
      <div className="w-10 h-10 rounded-xl bg-[#0040A0] text-white flex items-center justify-center shrink-0"><BellRing className="w-5 h-5" /></div>
      <div className="flex-1 min-w-0 text-xs text-slate-600 leading-relaxed">
        <p className="font-display font-bold text-slate-900 text-sm">Get notifications on this phone</p>
        <p className="mt-0.5">{state === 'install' ? <IphoneSteps /> : state === 'blocked' ? BLOCKED : `${WHY[currentUser?.role || ''] || WHY.staff} They pop up with your phone’s own sound or buzz, even when PULSE is closed.`}</p>
        {state === 'off' && <Btn className="mt-2" disabled={working} onClick={() => void change('on')}>{working ? 'Connecting…' : 'Turn on notifications'}</Btn>}
      </div>
      <button onClick={dismiss} aria-label="Not now" className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100"><X className="w-4 h-4" /></button>
    </section>
  );
};

/** Everything a person can choose about being notified. */
export const NotificationSettings: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { currentUser } = useAuth();
  const { me, run, busy, settings } = usePulse();
  const { state, working, change } = usePush();
  const messagingOn = useMessagingAvailable();
  const role = currentUser?.role;
  const timing = me?.awardAlerts || 'now';
  return (
    <FormDialog title="Notifications" subtitle="Choose what reaches you, and when" icon={BellRing} onClose={onClose} footer={<Btn onClick={onClose}>Done</Btn>}>
      <div className="space-y-4 text-xs leading-relaxed text-slate-700">
        <div className="form-track rounded-xl p-4">
          <div className="font-semibold text-slate-900 text-sm">On this phone or computer</div>
          <p className="mt-0.5">
            {state === 'loading' ? 'Checking…'
              : state === 'on' ? 'On. Notifications pop up even when the app is closed. PULSE sends nothing from 9 pm to 6 am, except urgent messages. No sound or buzz? Check that the phone is not on silent, and that sound is on for PULSE in the phone’s notification settings.'
              : state === 'off' ? 'Off.'
              : state === 'install' ? <IphoneSteps />
              : state === 'blocked' ? BLOCKED
              : 'Not available in this browser.'}
          </p>
          {state === 'off' && <Btn className="mt-2.5" disabled={working} onClick={() => void change('on')}>{working ? 'Connecting…' : 'Turn on'}</Btn>}
          {state === 'on' && <Btn className="mt-2.5" tone="quiet" disabled={working} onClick={() => void change('off')}>Turn off</Btn>}
        </div>

        {role === 'parent' && (
          <fieldset className="space-y-2.5" disabled={busy}>
            <legend className="mb-2 font-bold text-slate-900 text-sm">When your child earns points</legend>
            {([['now', 'Tell me straight away', 'One notification for each award.'], ['day_end', 'At the end of the school day', `Everything together, at about ${clock(settings.dayEndTime)}.`]] as const).map(([v, label, hint]) => (
              <label key={v} className="pick flex items-start gap-3 rounded-lg p-3.5">
                <input type="radio" name="award-alerts" checked={timing === v} onChange={() => void run('setNotificationPrefs', { awardAlerts: v })} />
                <span><span className="block font-semibold text-slate-800">{label}</span>{hint}</span>
              </label>
            ))}
            <p className="mt-1 text-slate-500">Every family gets the daily summary, whichever you choose.</p>
          </fieldset>
        )}

        {messagingOn && me?.phone && role === 'parent' && (
          <label className="pick flex items-center justify-between gap-3 rounded-lg p-3.5">
            <span><span className="block font-semibold text-slate-900 text-sm">WhatsApp</span>Messages, assignments and awards to {me.phone}</span>
            <input type="checkbox" role="switch" className="h-5 w-5 shrink-0 accent-[#0040A0]" checked={me.whatsappOptIn === true} disabled={busy} onChange={(e) => void run('setNotificationPrefs', { whatsapp: e.target.checked })} />
          </label>
        )}
      </div>
    </FormDialog>
  );
};
