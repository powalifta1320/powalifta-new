// The edge functions' door to the shared email layout (_shared/email-layout.js, plain JS on globalThis so
// coach-report.js can use it too) and to Resend. One sender, one Reply-To, a timeout, the provider's words kept in the
// function log and never returned to a caller.
import './email-layout.js';

// deno-lint-ignore no-explicit-any
export const PowaEmail: any = (globalThis as any).PowaEmail;
export const RESEND_ENDPOINT = 'https://api.resend.com/emails';
export const FROM = 'POWALIFTA <noreply@powalifta.com>';
// Replies to noreply@ bounce (no MX record; audit TRUTH-07): they go to the contact address the website publishes.
export const REPLY_TO = ((globalThis as any).Deno?.env?.get('REPLY_TO')) || 'powalifta1320@gmail.com';

export interface Mail { subject: string; html: string; text: string; preheader?: string }

// Sends one email. { ok, id?, status? }. Never throws.
// opts.idempotencyKey: Resend's Idempotency-Key header (a retry of the same request within 24 h is not a second email).
export async function sendMail(apiKey: string, to: string[], mail: Mail, extra?: Record<string, unknown>, opts?: { idempotencyKey?: string }): Promise<{ ok: boolean; id?: string; status?: number }> {
  if (!apiKey || !to.length) return { ok: false, status: 0 };
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: Object.assign({ 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' }, opts?.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
      body: JSON.stringify(Object.assign({ from: FROM, to, reply_to: REPLY_TO, subject: mail.subject, html: mail.html, text: mail.text }, extra || {})),
      signal: ctl ? ctl.signal : undefined,
    });
    if (!res.ok) { console.error('Resend error', res.status, (await res.text().catch(() => '')).slice(0, 300)); return { ok: false, status: res.status }; }
    const body = await res.json().catch(() => ({}));
    return { ok: true, id: body?.id, status: res.status };
  } catch (e) {
    console.error('Resend send failed', (e as Error)?.message);
    return { ok: false, status: 0 };
  } finally { if (timer) clearTimeout(timer); }
}
