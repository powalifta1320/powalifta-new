// Supabase Edge Function: send-program-assigned
//
// POST { athleteEmail, athleteName, coachName, programName, week? }
// Sends a branded email to the athlete when their coach has just
// assigned them a (first) program, or published one week of it (week:
// a whole number from 1 to 99, sent when a draft week goes out: the
// email names that week). A caller that sends no week (or an older app)
// gets the program's email, as before. Uses Resend's REST API.
//
// Deploy: paste into a new Edge Function named "send-program-assigned"
// in the Supabase dashboard. Set the env var RESEND_API_KEY in the
// function's secrets. Toggle "Verify JWT" ON — only logged-in callers
// (the coach) can trigger this.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { rateLimit, rateLimitResponse } from '../_shared/rate-limit.ts';
import { owesSecondFactor, SECOND_FACTOR } from '../_shared/aal.ts';
import { PowaEmail } from '../_shared/email.ts';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const FROM = 'POWALIFTA <noreply@powalifta.com>';
// Replies to noreply@ bounce (no MX record; audit TRUTH-07): they go to the contact address the website publishes.
const REPLY_TO = Deno.env.get('REPLY_TO') || 'powalifta1320@gmail.com';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

function htmlEscape(str: string): string {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// The week a caller asked the email to name: a whole number from 1 to 99 (a number or its digits), else null (the
// program's email). Anything else in the field is ignored, never echoed.
export function weekOf(v: unknown): number | null {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  if (typeof v === 'string' && !/^\s*\d{1,2}\s*$/.test(v)) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
}

// On the shared layout (_shared/email-layout.js, 13 Dec 2026): one headline, the program, one crimson button.
export function buildEmail(opts: { athleteName: string; coachName: string; programName: string; week?: number | null }): { subject: string; html: string; text: string } {
  const E = PowaEmail;
  const first = E.firstName(opts.athleteName, '');
  const coach = opts.coachName || 'Your coach';
  const week = weekOf(opts.week);
  // A week's email names the program when it has a name (the app sends 'a new program' when it has none).
  const named = opts.programName && opts.programName !== 'a new program' ? opts.programName : '';
  const subject = week ? `${coach} published week ${week} of your program` : `${coach} wrote your program`;
  return E.build({
    subject,
    preheader: week ? `Week ${week} is ready in Train.` : 'It\'s ready in Train: your first session is waiting.',
    headline: week ? `Week ${week} is ready${first ? ', ' + first : ''}` : `Your program is ready${first ? ', ' + first : ''}`,
    blocks: [
      week
        ? `${coach} just published week ${week} of ${named ? '"' + named + '"' : 'your program'}. It\'s in Train now.`
        : `${coach} just wrote you a new program${named ? ': "' + named + '"' : ''}. It\'s in Train now.`,
      'At the gym, open Train, tick each set as you finish it and log how it felt (RPE 6 to 10). Your e1RM updates after every session.',
    ],
    button: { label: week ? 'Open this week' : 'Open your program', url: 'https://www.powalifta.com/athlete.html' },
    after: [{ small: 'Questions about the program? Message your coach in the app.' }],
    footer: { why: 'You got this email because your coach on POWALIFTA published your program.' },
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
  if (req.method === 'OPTIONS') return jsonResponse(200, { ok: true });
  if (req.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });

  let payload: any;
  try { payload = await req.json(); }
  catch { return jsonResponse(400, { error: 'Invalid JSON' }); }

  const athleteEmail = String(payload?.athleteEmail || '').trim().toLowerCase();
  const athleteName = String(payload?.athleteName || '').trim();
  // Both land in the subject line: no links, no line breaks, short.
  const clean = (v: unknown) => String(v || '').replace(/https?:\/\/\S+/gi, '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
  const coachName = clean(payload?.coachName);
  const programName = clean(payload?.programName);
  const week = weekOf(payload?.week);   // optional: publishing one week names it

  if (!athleteEmail || !athleteEmail.includes('@')) {
    return jsonResponse(400, { error: 'Invalid athlete email' });
  }

  // AUTHORIZATION. "Verify JWT ON" guarantees the caller is logged in, but that
  // alone lets ANY authenticated user send a POWALIFTA-branded email to ANY
  // address (a phishing / spam vector). Confirm the caller actually coaches an
  // athlete with this email before sending. The recipient is looked up with the
  // service role; the caller's identity comes only from their session JWT.
  if (!SUPABASE_URL || !SERVICE_ROLE) {
    console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set');
    return jsonResponse(500, { error: 'Server not configured' });
  }
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return jsonResponse(401, { error: 'Missing auth' });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data: caller, error: callerErr } = await admin.auth.getUser(jwt);
  if (callerErr || !caller?.user) return jsonResponse(401, { error: 'Invalid session' });
  // Two-factor (migration-mfa-aal2): an account with an authenticator acts here only at aal2 (_shared/aal.ts).
  if (owesSecondFactor(jwt, caller.user)) return jsonResponse(403, SECOND_FACTOR);

  // Per-coach ceiling so a looping session can't spam program-assigned mail.
  // Fails open if the meter (rl_bump) isn't deployed yet.
  const rl = await rateLimit(admin, {
    bucket: 'program-assigned', identity: caller.user.id, limit: 60, windowSecs: 3600,
  });
  if (!rl.ok) return rateLimitResponse(rl, { 'Access-Control-Allow-Origin': '*' });

  const { data: linked } = await admin
    .from('profiles')
    .select('id')
    .eq('coach_id', caller.user.id)
    .ilike('email', athleteEmail.replace(/[\\%_]/g, '\\$&'))   // a literal match: no pattern characters
    .limit(1);
  if (!linked || !linked.length) {
    return jsonResponse(403, { error: 'Not your athlete' });
  }

  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    console.error('RESEND_API_KEY env var not set');
    return jsonResponse(500, { error: 'Email service not configured' });
  }

  const { subject, html, text } = buildEmail({ athleteName, coachName, programName, week });

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from: FROM, to: [athleteEmail], reply_to: REPLY_TO, subject, html, text })
    });
    if (!res.ok) {
      const detail = await res.text();
      console.error('Resend error:', res.status, detail);
      // The provider's own words stay in the function log; the caller gets the plain reason.
      return jsonResponse(502, { error: 'Email send failed', status: res.status });
    }
    const body = await res.json();
    return jsonResponse(200, { sent: true, id: body?.id });
  } catch (e) {
    console.error('Program-assigned email crashed:', e);
    return jsonResponse(500, { error: 'Email send failed' });
  }
});
