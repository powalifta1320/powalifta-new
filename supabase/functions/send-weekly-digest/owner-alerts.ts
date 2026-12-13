// The owner's alerts (audit 9 Dec, TRUTH-06): the Terms promise every club report is reviewed within 24 hours and the
// marketplace says submissions are reviewed before listing, but nothing told anyone a report or a submission had
// arrived (two listings sat in pending_review for seven months). send-weekly-digest runs every hour; each run now
// also emails every admin account (profiles.is_admin) ONE message listing what is new since the last alert:
//   club reports from the last 14 days, and marketplace programs waiting in pending_review (a resubmission counts
//   again: it is keyed by its updated_at).
// What was told is kept in public.owner_alerts_sent (sql/migration-owner-alerts-2026-12-09.sql), so each thing is
// told once. Nothing new: no email. Before that table exists the step does nothing (it never sends without being
// able to remember, or the owner would get the same email every hour). An email that fails is retried next hour
// (nothing is marked as told). dryRun: says what it would send, sends and marks nothing.
// The reporter's words are HTML-escaped and cut to 300 characters; no reporter id or email is in the message.
// 13 Dec 2026: also paid orders that could not become a sale (program_sale_holds, migration-purchase-safety-2026-12-13.sql),
// each told once (kind 'hold'), with what to do; before that table exists they are simply not listed. On the shared
// email layout (_shared/email-layout.js).
// Pure parts (ownerAlertEmail, pendingAlerts) are tested in test/owner-alerts.test.mjs with a fake client.

import { PowaEmail } from '../_shared/email.ts';

const SITE = 'https://www.powalifta.com';
const DAY_MS = 86400000;   // club reports: the last 14 days

// deno-lint-ignore no-explicit-any
type Admin = any;
export interface Report { id: string; club_name?: string | null; reason: string; created_at: string; post_id?: string | null }
export interface Listing { id: string; title: string; updated_at: string; created_at: string }
export interface Waiting { kind: string; ref: string; referrer_name?: string | null; detail?: string | null; since?: string | null }
export interface Hold { id: string; reason: string; amount_cents?: number | null; created_at: string; provider?: string | null; title?: string | null }
const HOLD_TODO: Record<string, string> = {
  no_account: 'no account has the email they paid with (they were told to sign up with it)',
  no_listing: 'the listing is gone: refund it', not_on_sale: 'the listing was not on sale', checkout_check: 'the checkout failed its checks',
  variant: 'another variant was paid', amount: 'less than the price was paid',
};

const esc = (s: unknown): string => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const clip = (s: unknown, n: number): string => { const a = Array.from(String(s == null ? '' : s).replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()); return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
export const listingRef = (l: Listing): string => l.id + '@' + (l.updated_at || l.created_at);

// What hasn't been told yet.
export function pendingAlerts(reports: Report[], listings: Listing[], sent: { kind: string; ref: string }[], holds?: Hold[], waiting?: Waiting[]) {
  const told = new Set((sent || []).map((s) => s.kind + ':' + s.ref));
  return {
    reports: (reports || []).filter((r) => !told.has('report:' + r.id)),
    listings: (listings || []).filter((l) => !told.has('listing:' + listingRef(l))),
    holds: (holds || []).filter((h) => !told.has('hold:' + h.id)),
    waiting: (waiting || []).filter((w) => (w.kind === 'reward' || w.kind === 'referral') && w.ref && !told.has(w.kind + ':' + w.ref)),
  };
}

export function ownerAlertEmail(reports: Report[], listings: Listing[], holds?: Hold[], waiting?: Waiting[]): { subject: string; text: string; html: string } {
  const hs = holds || [];
  const rewards = (waiting || []).filter((w) => w.kind === 'reward'), refs = (waiting || []).filter((w) => w.kind === 'referral');
  const parts: string[] = [];
  if (hs.length) parts.push(hs.length === 1 ? '1 paid order not delivered' : hs.length + ' paid orders not delivered');
  if (rewards.length) parts.push(rewards.length === 1 ? 'a referral reward is waiting for review' : rewards.length + ' referral rewards are waiting for review');
  if (refs.length) parts.push(refs.length === 1 ? '1 referral to check' : refs.length + ' referrals to check');
  if (reports.length) parts.push(reports.length === 1 ? '1 club report' : reports.length + ' club reports');
  if (listings.length) parts.push(listings.length === 1 ? '1 program to review' : listings.length + ' programs to review');
  const subject = 'POWALIFTA: ' + parts.join(' and ');
  const rLine = (r: Report) => (r.club_name ? clip(r.club_name, 60) : 'A club') + (r.post_id ? ' (a post)' : '') + ': "' + clip(r.reason, 300) + '"';
  const lLine = (l: Listing) => clip(l.title, 80) + ', waiting since ' + String(l.updated_at || l.created_at).slice(0, 10);
  const hLine = (h: Hold) => (h.title ? clip(h.title, 80) : 'A program') + (h.amount_cents != null ? ', $' + (Number(h.amount_cents) / 100).toFixed(2) : '') +
    (h.provider === 'apple' ? ' (App Store)' : '') + ': ' + (HOLD_TODO[h.reason] || h.reason) + ', ' + String(h.created_at).slice(0, 10);
  const E = PowaEmail;
  const mail = E.build({
    subject,
    preheader: parts.join(', ') + '.',
    headline: subject.replace(/^POWALIFTA: /, '').replace(/^./, (c: string) => c.toUpperCase()),
    blocks: [
      hs.length ? { p: 'Paid, not delivered. Deliver each to the buyer\'s account, or close it once refunded (admin, Payouts):' } : null,
      hs.length ? { bullets: hs.map(hLine) } : null,
      rewards.length ? { p: 'Referral rewards waiting for review (approve or decline each in admin, Referrals):' } : null,
      rewards.length ? { bullets: rewards.map((w) => (w.referrer_name ? clip(w.referrer_name, 60) : 'A referrer') + ': ' + clip(w.detail || 'a reward', 80) + (w.since ? ', since ' + String(w.since).slice(0, 10) : '')) } : null,
      refs.length ? { p: 'Referrals that look qualified (check each in admin, Referrals):' } : null,
      refs.length ? { bullets: refs.map((w) => (w.referrer_name ? clip(w.referrer_name, 60) : 'A referrer') + ': ' + clip(w.detail || '', 80)) } : null,
      reports.length ? { p: 'Club reports (the Terms promise a review within 24 hours):' } : null,
      reports.length ? { bullets: reports.map(rLine) } : null,
      listings.length ? { p: 'Marketplace programs waiting for review:' } : null,
      listings.length ? { bullets: listings.map(lLine) } : null,
    ],
    button: { label: 'Open the admin page', url: SITE + '/admin.html' },
    footer: { why: 'You got this because your account is a POWALIFTA admin. Each thing is told once.' },
  });
  return { subject: mail.subject, text: mail.text, html: mail.html };
}

export async function runOwnerAlerts(admin: Admin, apiKey: string, opts: { dryRun?: boolean; from: string; now?: number }) {
  const now = opts.now || Date.now();
  // The table first: without it nothing is sent (it couldn't remember what it told).
  const probe = await admin.from('owner_alerts_sent').select('kind, ref').limit(1);
  if (probe.error) return { skipped: 'owner_alerts_sent missing: run sql/migration-owner-alerts-2026-12-09.sql' };
  const [rep, lst] = await Promise.all([
    admin.from('club_reports').select('id, club_name, reason, created_at, post_id').gte('created_at', new Date(now - 14 * DAY_MS).toISOString()).order('created_at').limit(200),
    admin.from('marketplace_programs').select('id, title, created_at, updated_at').eq('status', 'pending_review').order('created_at').limit(200),
  ]);
  // Paid orders not delivered (the purchase-safety table; absent before that migration: none listed).
  const hq = await admin.from('program_sale_holds').select('id, reason, amount_cents, created_at, provider, marketplace_program_id').is('resolved_at', null).order('created_at').limit(100);
  const holds: Hold[] = hq.error ? [] : (hq.data || []);
  if (holds.length) {
    const ids = [...new Set(holds.map((h: Hold & { marketplace_program_id?: string }) => h.marketplace_program_id).filter(Boolean))];
    if (ids.length) {
      const t = await admin.from('marketplace_programs').select('id, title').in('id', ids);
      const byId: Record<string, string> = {};
      for (const r of (t.data || [])) byId[r.id] = r.title;
      holds.forEach((h: Hold & { marketplace_program_id?: string }) => { h.title = h.marketplace_program_id ? byId[h.marketplace_program_id] || null : null; });
    }
  }
  // Referral rewards and referrals waiting for the admin (powa_referral_waiting, migration row 108; before it: none).
  let waiting: Waiting[] = [];
  try { if (admin.rpc) { const w = await admin.rpc('powa_referral_waiting'); if (!w.error && Array.isArray(w.data)) waiting = w.data; } } catch (_) { waiting = []; }
  if (rep.error) console.error('owner alerts: club_reports', rep.error.message);
  if (lst.error) console.error('owner alerts: marketplace_programs', lst.error.message);
  // What was already told about THESE reports and listings, however long ago (REV-S04, review 10 Dec: a 60-day window
  // made a listing waiting longer than that new again, every hour, for ever). Read by ref, in pieces of 100.
  const refs = (rep.data || []).map((r: Report) => r.id).concat((lst.data || []).map((l: Listing) => listingRef(l))).concat(holds.map((h) => h.id)).concat(waiting.map((w) => String(w.ref)));
  const sent: { kind: string; ref: string }[] = [];
  for (let i = 0; i < refs.length; i += 100) {
    const part = await admin.from('owner_alerts_sent').select('kind, ref').in('ref', refs.slice(i, i + 100));
    if (part.error) { console.error('owner alerts: owner_alerts_sent', part.error.message); return { reports: 0, listings: 0, sent: 0, error: 'could not read what was told' }; }
    sent.push(...(part.data || []));
  }
  const todo = pendingAlerts(rep.data || [], lst.data || [], sent, holds, waiting);
  if (!todo.reports.length && !todo.listings.length && !todo.holds.length && !todo.waiting.length) return { reports: 0, listings: 0, sent: 0 };
  const mail = ownerAlertEmail(todo.reports, todo.listings, todo.holds, todo.waiting);
  if (opts.dryRun) return { reports: todo.reports.length, listings: todo.listings.length, holds: todo.holds.length, referrals: todo.waiting.length, sent: 0, preview: { subject: mail.subject, text: mail.text } };
  if (!apiKey) return { reports: todo.reports.length, listings: todo.listings.length, sent: 0, error: 'Email service not configured' };

  const ids = await admin.from('profiles').select('id').eq('is_admin', true).limit(10);
  const to: string[] = [];
  for (const row of (ids.data || [])) {
    try { const { data } = await admin.auth.admin.getUserById(row.id); const e = data && data.user && data.user.email; if (e) to.push(String(e).toLowerCase()); }
    catch (_) { /* one admin's lookup failing doesn't stop the rest */ }
  }
  if (!to.length) return { reports: todo.reports.length, listings: todo.listings.length, sent: 0, error: 'no admin email' };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: opts.from, to, subject: mail.subject, html: mail.html, text: mail.text }),
  });
  if (!res.ok) { console.error('owner alerts: Resend', res.status); return { reports: todo.reports.length, listings: todo.listings.length, sent: 0, error: 'send failed ' + res.status }; }
  const rows = todo.reports.map((r) => ({ kind: 'report', ref: r.id })).concat(todo.listings.map((l) => ({ kind: 'listing', ref: listingRef(l) })))
    .concat(todo.holds.map((h) => ({ kind: 'hold', ref: h.id }))).concat(todo.waiting.map((w) => ({ kind: w.kind, ref: String(w.ref) })));
  // An upsert that skips rows already there: one old row can't make the whole write fail (and the email repeat).
  const ins = await admin.from('owner_alerts_sent').upsert(rows, { onConflict: 'kind,ref', ignoreDuplicates: true });
  if (ins.error) console.error('owner alerts: could not mark as told', ins.error.message);
  return { reports: todo.reports.length, listings: todo.listings.length, holds: todo.holds.length, referrals: todo.waiting.length, sent: to.length };
}
