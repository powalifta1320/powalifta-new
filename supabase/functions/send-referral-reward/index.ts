// Supabase Edge Function: send-referral-reward (13 Dec 2026)
// POST { claim_id, decision: 'approved' | 'declined' | 'revoked' } from admin.html (admin-referrals.js
// notifyReferralReward, after the admin decided a referral reward). Tells the referrer by email, on the shared layout:
// plain words, one button to their dashboard.
// - Who may call: an ADMIN, taken from the JWT only (profiles.is_admin read with the service role; an account with an
//   authenticator only at aal2). Anyone else: 403. The decision must be the one the claim now has (an approved or
//   fulfilled claim for 'approved', declined, revoked), so a call can't tell a referrer something that isn't true.
// - Once per claim and decision: referral_reward_email_claim() (sql/migration-purchase-safety-2026-12-13.sql) claims
//   it before sending and puts it back if Resend refuses. Before that file runs, Resend's Idempotency-Key (24 h) is
//   what stops a double send.
// - Copes before migration row 108 (the review columns): reads the claim with '*' and words it without the plan or
//   the date when they aren't there. No referral table at all: 503 not_ready (admin.html ignores it).
// - The admin's note is never put in the email (it may be internal).
// Deploy: ./deploy.sh (Verify JWT ON). Secrets: RESEND_API_KEY; SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { owesSecondFactor, SECOND_FACTOR } from '../_shared/aal.ts';
import { PowaEmail, sendMail, REPLY_TO } from '../_shared/email.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
};
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAN: Record<string, string> = { basic: 'Basic', pro: 'Pro', premium: 'Premium' };
const NOT_READY = /PGRST20[0-9]|42P01|42883|schema cache|does not exist|could not find/i;
const MATCH: Record<string, string[]> = { approved: ['approved', 'fulfilled'], declined: ['declined'], revoked: ['revoked'] };

function dayText(iso: unknown): string {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

// The email itself (exported for test/emails.test.mjs).
export function rewardEmail(o: { name?: string | null; decision: string; plan?: string | null; months?: number | null; until?: string | null; coach?: boolean }) {
  const E = PowaEmail;
  const first = E.firstName(o.name, '');
  const plan = o.plan ? PLAN[String(o.plan).toLowerCase()] || '' : '';
  const months = Number(o.months) > 0 ? Math.round(Number(o.months)) : 0;
  const what = plan ? (months ? months + (months === 1 ? ' month' : ' months') + ' of the ' + plan + ' plan' : 'the ' + plan + ' plan') : 'your reward';
  const until = dayText(o.until);
  const url = 'https://www.powalifta.com/' + (o.coach ? 'coach.html' : 'athlete.html');
  const hi = first ? first + ', ' : '';
  if (o.decision === 'approved') {
    return E.build({
      subject: 'Your referral reward is approved',
      preheader: plan ? 'You have ' + what + (until ? ' until ' + until : '') + '.' : 'Thanks for bringing people to POWALIFTA.',
      headline: hi + 'your referral reward is approved',
      blocks: [
        'Thanks for bringing people to POWALIFTA. We checked your referrals and approved ' + what + '.',
        until ? { facts: [['Yours until', until]] } : null,
        'It\'s on your account now; nothing to pay and nothing to set up.',
      ],
      button: { label: 'Open your dashboard', url },
      after: [{ small: 'Questions? Reply to this email, or write to ' + REPLY_TO + '.' }],
      footer: { why: 'You got this email because you asked for a referral reward on POWALIFTA.' },
    });
  }
  if (o.decision === 'revoked') {
    return E.build({
      subject: 'Your referral reward was taken back',
      preheader: 'Your plan is back to what it was before the reward.',
      headline: hi + 'your referral reward was taken back',
      blocks: ['We took back ' + what + ' after another look at the referrals behind it. Your plan is back to what it was before the reward.'],
      button: { label: 'Open your dashboard', url },
      after: [{ small: 'Think that\'s wrong? Reply to this email and tell us; we\'ll look again.' }],
      footer: { why: 'You got this email because a referral reward on your POWALIFTA account changed.' },
    });
  }
  return E.build({
    subject: 'Your referral reward wasn\'t approved',
    preheader: 'Your referrals keep counting toward the next reward.',
    headline: hi + 'your referral reward wasn\'t approved',
    blocks: ['We checked the referrals behind this reward and couldn\'t approve it this time. Referrals we approve later still count toward your next reward.'],
    button: { label: 'Open your dashboard', url },
    after: [{ small: 'Think that\'s wrong? Reply to this email and tell us which referrals to look at again.' }],
    footer: { why: 'You got this email because you asked for a referral reward on POWALIFTA.' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return json(200, { ok: true });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  const url = Deno.env.get('SUPABASE_URL') || '', key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !key) return json(500, { error: 'Server not configured' });
  let body: { claim_id?: unknown; decision?: unknown } = {};
  try { body = await req.json(); } catch { return json(400, { error: 'Invalid JSON' }); }
  const claimId = String(body.claim_id || ''), decision = String(body.decision || '');
  if (!UUID.test(claimId) || !MATCH[decision]) return json(400, { error: 'claim_id and decision (approved, declined, revoked) are required' });

  // The caller: an admin, from the JWT only.
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json(401, { error: 'Missing auth' });
  const admin = createClient(url, key);
  const { data: who, error: whoErr } = await admin.auth.getUser(jwt);
  if (whoErr || !who?.user) return json(401, { error: 'Invalid session' });
  if (owesSecondFactor(jwt, who.user)) return json(403, SECOND_FACTOR);
  const me = await admin.from('profiles').select('is_admin').eq('id', who.user.id).limit(1);
  if (me.error || me.data?.[0]?.is_admin !== true) return json(403, { error: 'admins only' });

  // The claim, as it stands now.
  const c = await admin.from('referral_reward_claims').select('*').eq('id', claimId).limit(1);
  if (c.error) return NOT_READY.test(String(c.error.message || '') + ' ' + String(c.error.code || '')) ? json(503, { error: 'not_ready' }) : json(500, { error: 'read failed' });
  const claim = c.data?.[0];
  if (!claim) return json(404, { error: 'no such claim' });
  if (!MATCH[decision].includes(String(claim.status))) return json(409, { error: 'the claim is ' + claim.status + ', not ' + decision });

  const apiKey = Deno.env.get('RESEND_API_KEY') || '';
  if (!apiKey) return json(500, { error: 'Email service not configured' });

  // Once per claim and decision (before the migration: Resend's idempotency key only).
  let claimed = false;
  const k = await admin.rpc('referral_reward_email_claim', { p_claim: claimId, p_decision: decision });
  if (k.error) { if (!NOT_READY.test(String(k.error.message || '') + ' ' + String(k.error.code || ''))) return json(500, { error: 'claim failed' }); }
  else if (k.data !== true) return json(200, { sent: false, duplicate: true });
  else claimed = true;

  const p = await admin.from('profiles').select('*').eq('id', claim.user_id).limit(1);
  const ref = p.data?.[0] || {};
  let email = String(ref.email || '').toLowerCase().trim();
  if (!email) { try { const u = await admin.auth.admin.getUserById(claim.user_id); email = String(u?.data?.user?.email || '').toLowerCase().trim(); } catch (_) { /* below */ } }
  const undo = async () => { if (claimed) await admin.rpc('referral_reward_email_claim', { p_claim: claimId, p_decision: decision, p_undo: true }); };
  if (!email.includes('@')) { await undo(); return json(200, { sent: false, reason: 'no email' }); }
  const mail = rewardEmail({ name: ref.name, decision, plan: claim.reward_plan, months: claim.reward_months, until: claim.granted_until, coach: ref.user_type === 'coach' });
  const r = await sendMail(apiKey, [email], mail, undefined, { idempotencyKey: 'referral-' + claimId + '-' + decision });
  if (!r.ok) { await undo(); return json(502, { error: 'Email send failed' }); }
  return json(200, { sent: true });
});
