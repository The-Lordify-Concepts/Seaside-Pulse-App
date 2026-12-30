/**
 * WhatsApp Cloud API (Meta) sender.
 *
 * Environment (set on the API host, never in GitHub):
 *   WHATSAPP_TOKEN             permanent access token of a System User
 *   WHATSAPP_PHONE_NUMBER_ID   the sending number's ID from Meta (not the phone number itself)
 *   WHATSAPP_API_VERSION       optional, default v23.0
 *   WHATSAPP_TEMPLATE_LANG     optional, default en
 *   WHATSAPP_TEMPLATE_OTP / _POINTS / _NOTICE / _CONFIRM / _MESSAGE / _ASSIGNMENT / _SUMMARY   optional template-name overrides
 *   WHATSAPP_API_BASE          test only: replaces https://graph.facebook.com
 *
 * With no token configured the provider is "console" outside production: messages are printed to the
 * server log and marked as test messages. In production with no token, phone features stay switched off.
 */
import { waNumber } from '../../shared/phone.js';

export type TemplateKind = 'otp' | 'points' | 'notice' | 'confirm' | 'message' | 'assignment' | 'summary';

export const TEMPLATE_NAMES: Record<TemplateKind, string> = {
  otp: process.env.WHATSAPP_TEMPLATE_OTP || 'pulse_login_code',
  points: process.env.WHATSAPP_TEMPLATE_POINTS || 'pulse_points_update',
  notice: process.env.WHATSAPP_TEMPLATE_NOTICE || 'pulse_school_notice',
  confirm: process.env.WHATSAPP_TEMPLATE_CONFIRM || 'pulse_confirm_request',
  message: process.env.WHATSAPP_TEMPLATE_MESSAGE || 'pulse_school_message',
  assignment: process.env.WHATSAPP_TEMPLATE_ASSIGNMENT || 'pulse_assignment',
  summary: process.env.WHATSAPP_TEMPLATE_SUMMARY || 'pulse_daily_summary'
};

export type Provider = 'meta' | 'console' | 'none';

export function providerMode(): Provider {
  if (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) return 'meta';
  return process.env.NODE_ENV === 'production' ? 'none' : 'console';
}

export interface SendResult {
  ok: boolean;
  /** true when retrying later could succeed (network trouble, rate limit, Meta outage) */
  retry?: boolean;
  messageId?: string;
  error?: string;
  code?: number;
  test?: boolean;
}

/** WhatsApp rejects newlines, tabs and long runs of spaces inside template variables. */
export const cleanParam = (v: string, max = 200): string =>
  String(v).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, max) || '-';

export function buildPayload(kind: TemplateKind, to: string, params: string[]) {
  const language = { code: process.env.WHATSAPP_TEMPLATE_LANG || 'en' };
  const text = (t: string) => ({ type: 'text', text: cleanParam(t, kind === 'otp' ? 16 : ['message', 'assignment', 'summary'].includes(kind) ? 600 : 200) });
  const components: unknown[] = [{ type: 'body', parameters: params.map(text) }];
  if (kind === 'otp') {
    // Authentication templates carry a "copy code" button that repeats the code
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [text(params[0])] });
  }
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: waNumber(to),
    type: 'template',
    template: { name: TEMPLATE_NAMES[kind], language, components }
  };
}

export async function sendTemplate(kind: TemplateKind, to: string, params: string[]): Promise<SendResult> {
  const mode = providerMode();
  if (mode === 'none') return { ok: false, error: 'WhatsApp is not configured on the server.' };
  if (mode === 'console') {
    const shown = kind === 'otp' ? ['******'] : params;
    console.log(`[whatsapp test mode] ${kind} -> ${to.slice(0, 6)}… ${JSON.stringify(shown)}`);
    return { ok: true, test: true, messageId: `test-${Date.now()}` };
  }

  const base = process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com';
  const version = process.env.WHATSAPP_API_VERSION || 'v23.0';
  const url = `${base}/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPayload(kind, to, params)),
      signal: AbortSignal.timeout(12000)
    });
    const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (res.ok && data.messages?.[0]?.id) return { ok: true, messageId: data.messages[0].id };
    const code = data.error?.code;
    // Rate limits, temporary faults and Meta outages are worth retrying; bad numbers and template problems are not
    const retry = res.status === 429 || res.status >= 500 || code === 4 || code === 80007 || code === 131056 || code === 2;
    return { ok: false, retry, code, error: `WhatsApp refused the message (${code ?? res.status}): ${data.error?.message || res.statusText}`.slice(0, 300) };
  } catch (e) {
    return { ok: false, retry: true, error: `Could not reach WhatsApp: ${(e as Error).message}`.slice(0, 300) };
  }
}
