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
// Pure parts (ownerAlertEmail, pendingAlerts) are tested in test/owner-alerts.test.mjs with a fake client.

const SITE = 'https://www.powalifta.com';
const DAY_MS = 86400000;   // club reports: the last 14 days

// deno-lint-ignore no-explicit-any
type Admin = any;
export interface Report { id: string; club_name?: string | null; reason: string; created_at: string; post_id?: string | null }
export interface Listing { id: string; title: string; updated_at: string; created_at: string }

const esc = (s: unknown): string => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const clip = (s: unknown, n: number): string => { const a = Array.from(String(s == null ? '' : s).replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()); return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
export const listingRef = (l: Listing): string => l.id + '@' + (l.updated_at || l.created_at);

// What hasn't been told yet.
export function pendingAlerts(reports: Report[], listings: Listing[], sent: { kind: string; ref: string }[]) {
  const told = new Set((sent || []).map((s) => s.kind + ':' + s.ref));
  return {
    reports: (reports || []).filter((r) => !told.has('report:' + r.id)),
    listings: (listings || []).filter((l) => !told.has('listing:' + listingRef(l))),
  };
}

export function ownerAlertEmail(reports: Report[], listings: Listing[]): { subject: string; text: string; html: string } {
  const parts: string[] = [];
  if (reports.length) parts.push(reports.length === 1 ? '1 club report' : reports.length + ' club reports');
  if (listings.length) parts.push(listings.length === 1 ? '1 program to review' : listings.length + ' programs to review');
  const subject = 'POWALIFTA: ' + parts.join(' and ');
  const rLine = (r: Report) => (r.club_name ? clip(r.club_name, 60) : 'A club') + (r.post_id ? ' (a post)' : '') + ': "' + clip(r.reason, 300) + '"';
  const lLine = (l: Listing) => clip(l.title, 80) + ', waiting since ' + String(l.updated_at || l.created_at).slice(0, 10);
  const text = [
    reports.length ? 'Club reports (the Terms promise a review within 24 hours):\n' + reports.map((r) => '- ' + rLine(r)).join('\n') : '',
    listings.length ? 'Marketplace programs waiting for review:\n' + listings.map((l) => '- ' + lLine(l)).join('\n') : '',
    'Review them on ' + SITE + '/admin.html',
  ].filter(Boolean).join('\n\n');
  const li = (s: string) => '<li style="margin:0 0 8px;">' + esc(s) + '</li>';
  const html = `<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#0b0b0c;color:#f4f4f6;margin:0;padding:0;">
<div style="max-width:560px;margin:0 auto;padding:28px 22px;">
  <h1 style="font-size:20px;margin:0 0 16px;">${esc(subject.replace(/^POWALIFTA: /, ''))}</h1>
  ${reports.length ? `<p style="color:#b8b8c0;margin:0 0 8px;">Club reports (the Terms promise a review within 24 hours):</p><ul style="color:#f4f4f6;padding-left:20px;margin:0 0 18px;">${reports.map((r) => li(rLine(r))).join('')}</ul>` : ''}
  ${listings.length ? `<p style="color:#b8b8c0;margin:0 0 8px;">Marketplace programs waiting for review:</p><ul style="color:#f4f4f6;padding-left:20px;margin:0 0 18px;">${listings.map((l) => li(lLine(l))).join('')}</ul>` : ''}
  <p style="margin:20px 0 0;"><a href="${SITE}/admin.html" style="color:#ffffff;background:#dc2637;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700;">Open the admin page</a></p>
</div></body></html>`;
  return { subject, text, html };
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
  if (rep.error) console.error('owner alerts: club_reports', rep.error.message);
  if (lst.error) console.error('owner alerts: marketplace_programs', lst.error.message);
  // What was already told about THESE reports and listings, however long ago (REV-S04, review 10 Dec: a 60-day window
  // made a listing waiting longer than that new again, every hour, for ever). Read by ref, in pieces of 100.
  const refs = (rep.data || []).map((r: Report) => r.id).concat((lst.data || []).map((l: Listing) => listingRef(l)));
  const sent: { kind: string; ref: string }[] = [];
  for (let i = 0; i < refs.length; i += 100) {
    const part = await admin.from('owner_alerts_sent').select('kind, ref').in('ref', refs.slice(i, i + 100));
    if (part.error) { console.error('owner alerts: owner_alerts_sent', part.error.message); return { reports: 0, listings: 0, sent: 0, error: 'could not read what was told' }; }
    sent.push(...(part.data || []));
  }
  const todo = pendingAlerts(rep.data || [], lst.data || [], sent);
  if (!todo.reports.length && !todo.listings.length) return { reports: 0, listings: 0, sent: 0 };
  const mail = ownerAlertEmail(todo.reports, todo.listings);
  if (opts.dryRun) return { reports: todo.reports.length, listings: todo.listings.length, sent: 0, preview: { subject: mail.subject, text: mail.text } };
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
  const rows = todo.reports.map((r) => ({ kind: 'report', ref: r.id })).concat(todo.listings.map((l) => ({ kind: 'listing', ref: listingRef(l) })));
  // An upsert that skips rows already there: one old row can't make the whole write fail (and the email repeat).
  const ins = await admin.from('owner_alerts_sent').upsert(rows, { onConflict: 'kind,ref', ignoreDuplicates: true });
  if (ins.error) console.error('owner alerts: could not mark as told', ins.error.message);
  return { reports: todo.reports.length, listings: todo.listings.length, sent: to.length };
}
