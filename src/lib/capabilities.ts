import { useEffect, useState } from 'react';
import { api, isApiConfigured } from './api';

/** What the live school server can do right now (WhatsApp is only on once the school connects it). */
let cached: { messaging: boolean } | null = null;

export function useMessagingAvailable(): boolean {
  const [on, setOn] = useState(cached?.messaging ?? false);
  useEffect(() => {
    if (!isApiConfigured() || cached) return;
    api.authMethods().then((m) => { cached = { messaging: m.messaging }; setOn(m.messaging); }).catch(() => { /* stay off */ });
  }, []);
  return on;
}
