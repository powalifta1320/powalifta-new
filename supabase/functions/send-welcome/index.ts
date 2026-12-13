// Supabase Edge Function: send-welcome
// POST { name, type: 'athlete' | 'coach' } with the new account's session token (Authorization: Bearer <token>).
// Sends a branded welcome email via Resend's REST API, to the address ON THE ACCOUNT the token belongs to. Since
// 9 Dec (audit PROD-15, security audit 16 Nov "Low 1") a body `email` is ignored and a call without a valid session
// is refused (401): before, anyone could make it mail any address. The app sends it only once the account has a
// session (db.js finishSignup; Apple / Google after their sign-in), always with the token.
// Deploy: ./deploy.sh (Verify JWT stays OFF in deploy.sh: the gateway's check is not needed, this checks the token
// itself with auth.getUser). Secrets: RESEND_API_KEY; SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected.
// Tested under Node: test/send-welcome.test.mjs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { clientIp, rateLimit, rateLimitResponse } from '../_shared/rate-limit.ts';
import { PowaEmail } from '../_shared/email.ts';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const FROM = 'POWALIFTA <noreply@powalifta.com>';
// Replies to noreply@ bounced (powalifta.com has no MX record; audit TRUTH-07). They go to the contact address the
// website publishes (terms.html, privacy.html, faq.html) unless REPLY_TO is set.
export const REPLY_TO = Deno.env.get('REPLY_TO') || 'powalifta1320@gmail.com';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey'
};

function htmlEscape(str: string): string {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// The greeting's first name: the first word (split on any whitespace, not just spaces), letters,
// numbers, apostrophes and hyphens only, at most 30 characters. This function runs before login,
// so the name is attacker-chosen: it must never be able to carry a sentence or a link into a
// DKIM-signed POWALIFTA email (security sweep 2026-10-21).
function cleanFirstName(name: string): string {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  const safe = first.replace(/[^\p{L}\p{N}'\-]/gu, '').slice(0, 30);
  return safe || 'lifter';
}

// The address the per-recipient cap counts: lower case, no +tag, and no dots for Gmail, so
// you+1@gmail.com, you+2@… and y.o.u@… share one daily cap.
function capKey(email: string): string {
  const [local, domain] = email.split('@');
  let l = (local || '').split('+')[0];
  if (domain === 'gmail.com' || domain === 'googlemail.com') l = l.replace(/\./g, '');
  return l + '@' + (domain === 'googlemail.com' ? 'gmail.com' : domain);
}

// On the shared layout (_shared/email-layout.js, 13 Dec 2026): one headline, a short body, one crimson button.
export function buildEmail(name: string, type: 'athlete' | 'coach'): { subject: string, html: string, text: string } {
  const firstName = cleanFirstName(name);
  const E = PowaEmail;
  if (type === 'coach') {
    return E.build({
      subject: 'Welcome to POWALIFTA, ' + firstName,
      preheader: 'Add your first lifter with an invite link, then write their first week.',
      headline: 'Welcome, ' + firstName,
      blocks: [
        'You\'re set up as a coach. Three steps get your first lifter training:',
        { list: [
          'Add a lifter: share your invite link or QR code',
          'They open it and sign up, and they\'re on your roster',
          'Write their first week: days, exercises, sets, RPE',
        ] },
        { small: 'The free plan covers 3 lifters. Paid plans ($24.99 / $49.99 / $99.99 a month) show up when you grow past that.' },
      ],
      button: { label: 'Open your dashboard', url: 'https://www.powalifta.com/coach.html' },
      after: [{ small: 'Questions? Reply to this email, or write to ' + REPLY_TO + '.' }],
      footer: { why: 'You got this email because you made a POWALIFTA coach account.' },
    });
  }
  return E.build({
    subject: 'Welcome to POWALIFTA, ' + firstName,
    preheader: 'Your first session: open Train, log each set and how hard it felt.',
    headline: 'Welcome, ' + firstName,
    blocks: [
      'You\'re in. If your coach sent you an invite link, you\'re already on their roster. Training on your own? Build your program in the app.',
      { list: [
        'Set your squat, bench and deadlift goals',
        'At the gym, open Train and log each set with how hard it felt (RPE 6 to 10)',
        'Your e1RM chart updates after every session',
      ] },
      { small: 'Tip: tap any weight in your session to see the plates for each side.' },
    ],
    button: { label: 'Open POWALIFTA', url: 'https://www.powalifta.com/athlete.html' },
    after: [{ small: 'Questions? Reply to this email, or write to ' + REPLY_TO + '.' }],
    footer: { why: 'You got this email because you made a POWALIFTA account.' },
  });
}

function jsonResponse(status: number, body: any): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey'
    }
  });
}

Deno.serve(async (req) => {
  // CORS preflight
  if (req.method === 'OPTIONS') return jsonResponse(200, { ok: true });
  if (req.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });

  let payload: any;
  try { payload = await req.json(); }
  catch { return jsonResponse(400, { error: 'Invalid JSON' }); }

  const name = String(payload?.name || '').trim();
  const type = (payload?.type === 'coach') ? 'coach' : 'athlete';

  // Who: the session's own account, never the body (PROD-15).
  const rlUrl = Deno.env.get('SUPABASE_URL');
  const rlKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!rlUrl || !rlKey) return jsonResponse(500, { error: 'Server not configured' });
  const admin = createClient(rlUrl, rlKey);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return jsonResponse(401, { error: 'Missing auth' });
  let email = '';
  try {
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user) return jsonResponse(401, { error: 'Invalid session' });
    email = String(data.user.email || '').trim().toLowerCase();
  } catch { return jsonResponse(401, { error: 'Invalid session' }); }
  if (!email || !email.includes('@')) return jsonResponse(400, { error: 'The account has no email' });

  // Abuse guard, kept with the token check: burst-per-IP and a strict per-recipient/day cap, so one account can't
  // flood its own inbox or Resend's quota. Fails open if the meter isn't deployed yet, so this never blocks a real
  // signup.
  {
    const ipRl = await rateLimit(admin, {
      bucket: 'welcome-ip', identity: clientIp(req), limit: 20, windowSecs: 3600,
    });
    if (!ipRl.ok) return rateLimitResponse(ipRl, CORS);
    const emailRl = await rateLimit(admin, {
      bucket: 'welcome-email', identity: capKey(email), limit: 3, windowSecs: 86400,
    });
    if (!emailRl.ok) return rateLimitResponse(emailRl, CORS);
  }

  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    console.error('RESEND_API_KEY env var not set');
    return jsonResponse(500, { error: 'Email service not configured' });
  }

  const { subject, html, text } = buildEmail(name, type as 'athlete' | 'coach');

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from: FROM, to: [email], reply_to: REPLY_TO, subject, html, text })
    });
    if (!res.ok) {
      const detail = await res.text();
      console.error('Resend error:', res.status, detail);   // logged, never returned to the caller
      return jsonResponse(502, { error: 'Email send failed' });
    }
    const body = await res.json();
    return jsonResponse(200, { sent: true, id: body?.id });
  } catch (e) {
    console.error('Welcome email crashed:', e);
    return jsonResponse(500, { error: 'Email send failed' });
  }
});
