// Supabase Edge Function: send-weekly-digest
//
// Scheduled (cron) batch job — NOT called from the browser. Three jobs, one function:
//   digest        Mondays 14:00 UTC    every opted-in athlete's recap of their last 7 days (below, unchanged)
//   coach-report  every hour           each coach whose pick is due (Sunday evening for this week or Monday morning
//                                      for last week, their hour, their time zone): the report as a push and an email
//   midweek       Thursdays 14:00 UTC  every coach with a lifter behind by Wednesday: one push
//   owner alerts  every run            new club reports and marketplace submissions, one email to the admins
//                                      (owner-alerts.ts; needs sql/migration-owner-alerts-2026-12-09.sql)
// The cron runs it every hour with an empty body; the hour picks the jobs (_shared/coach-report.js jobPlan). Each job runs in its own try/catch: one failing never
// stops another. What the coach report says (the week, the push, the email) is coach-report.js, the
// same core the app's "Last week" uses; coach-jobs.ts groups the rows; _shared/push-deliver.ts sends.
//
// LIFTER DIGEST: emails every opted-in athlete a recap of their last 7 days of training: sessions,
// sets, tonnage, best e1RMs, current competition-equivalent total, and a
// bodyweight trend. One row per athlete in `email_preferences` gates it
// (`weekly_digest = true`; a MISSING row also counts as opted-in, but the
// backfill in migration-email-preferences.sql pre-seeds everyone so the
// unsub_token is ready). Every email carries a one-click unsubscribe link.
//
// COACH REPORT (Mondays): for every coach with at least one lifter, last Monday–Sunday: who trained and
// the sessions against what was written (and against the week before), who needs them (pain reported,
// behind, their words waiting, ran hot, form checks, check-ins missing, no lift up in 4 weeks), strength
// over 4 weeks, last week's top sets against the RPE written, PRs, meets in the next 8 weeks with each
// lifter's weigh-in against the class, the blocks to write next, money overdue and due this week,
// applications waiting and seats, every lifter on one line (v2, 2 Nov). A team with nothing at all
// (nobody trained, nothing waiting) gets nothing. The push (category alerts, so push_alerts mutes it)
// opens /coach.html?report=week; the email goes unless weekly_digest is explicitly false (no row = opted
// in). A coach with no preferences row gets one made at send time (defaults only: weekly email on, product
// emails off, pushes on) so the email's one-click unsubscribe has a token; the link carries r=coach so the
// page says "Monday report".
// MIDWEEK (Thursdays): Monday to Wednesday count as gone; a lifter on N sessions should have
// floor(N × 3/7) done. One push per coach naming who's behind (alerts again); no email.
// Reads are paged (PostgREST returns at most 1000 rows a read) in chunks of 100 ids, logs are summed
// in the database (public.coach_week_stats, sql/migration-coach-alerts-2026-10-28.sql), programs are
// read lean: the planned sessions worked out in the database (programs_planned,
// sql/migration-data-scale-2026-10-28.sql), or the JSON 25 lifters at a time and dropped before it.
// The report's v2 parts come from sql/migration-coach-report-v2-2026-11-02.sql the same way, never as raw
// sets or messages: strength (coach_week_stats' recent / prior), effort (coach_week_effort: each block's
// logged RPE sets of the week, the top sets picked in coach-report.js), their words (coach_threads_last:
// who sent each thread's last message and when, never the words), the weeks left (programs_weeks_left;
// before it runs, the Monday report reads the blocks' JSON as before row 56). Each is optional: without
// it that part is left out and the rest goes, as with a table an older project doesn't have.
// At a few thousand lifters, move the emails to Resend's batch endpoint.
//
// AUTH MODEL: "Verify JWT" is OFF (a cron scheduler has no user session),
// so the function gates itself on a shared secret. The caller MUST send
// `Authorization: Bearer <CRON_SECRET>` (or `x-cron-secret: <CRON_SECRET>`).
// Without a configured CRON_SECRET the function refuses to run — it can
// never be left publicly invokable by accident. Only then is the body read:
// POST { job?: 'digest' | 'coach-report' | 'midweek', dryRun?: true, today?: 'YYYY-MM-DD' }.
// dryRun returns what would go out (subjects, texts, pushes; coaches' emails masked) and sends,
// writes and mints nothing.
//
// Deploy:  ./deploy.sh  (encodes --no-verify-jwt for this function), OR
//          paste into a Supabase Edge Function named "send-weekly-digest"
//          and toggle Verify JWT OFF. It imports ../_shared (coach-report.js, push-deliver.ts,
//          push-rules.ts) and ./coach-jobs.ts: deploy from the repo, not by pasting.
// Secrets: RESEND_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
//          CRON_SECRET (any long random string), and optionally
//          UNSUB_BASE (defaults to https://powalifta.com/unsubscribe.html?token=).
//          The coach pushes use send-push's VAPID_* and APNS_* secrets (no new secret).
// Schedule (Supabase → Database → Cron, or pg_cron): sql/cron-weekly-digest.sql, then
//          sql/cron-coach-report-hourly-2026-11-02.sql moves it to '0 * * * *' (hourly; deploy this function first).
// Each coach's pick: email_preferences report_day / report_hour / tz, and report_sent_week (the Monday of the week
// last reported: never twice), sql/migration-coach-report-schedule-2026-11-02.sql. Without those columns the report
// keeps its old time, every coach's on Mondays at 14:00 UTC.
//
// Needs sql/migration-coach-alerts-2026-10-28.sql for the coach jobs (they say so if it's missing;
// the lifters' digest doesn't need it). sql/migration-coach-report-v2-2026-11-02.sql adds the report's v2
// parts (optional, as above).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import '../_shared/coach-report.js';
import { deliver } from '../_shared/push-deliver.ts';
import { chunk, indexByAthlete, leanPrograms, maskEmail, pick, rosterByCoach, unsubLink } from './coach-jobs.ts';
import { runOwnerAlerts } from './owner-alerts.ts';
import { PowaEmail } from '../_shared/email.ts';
import { retryPurchaseEmails } from '../_shared/purchase-email.ts';

// deno-lint-ignore no-explicit-any
const CR = (globalThis as any).CoachReport;
const APP_URL = 'https://www.powalifta.com/coach.html';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const FROM = 'POWALIFTA <noreply@powalifta.com>';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') || '';
const UNSUB_BASE = Deno.env.get('UNSUB_BASE') || 'https://powalifta.com/unsubscribe.html?token=';

const MAIN_LIFTS = ['squat', 'bench', 'deadlift'] as const;
const LIFT_LABELS: Record<string, string> = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };
const DAY_MS = 86400000;

interface LogRow { athlete_id: string; lift: string; weight: number; reps: number; e1rm_comp: number; date: string; }
interface BwRow { athlete_id: string; date: string; weight: number; }

function htmlEscape(str: string): string {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
function round1(n: number): number { return Math.round(n * 10) / 10; }
function kg(n: number): string { return round1(n).toLocaleString('en-US') + ' kg'; }

function jsonResponse(status: number, body: any): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-cron-secret'
    }
  });
}

// Constant-time secret compare with no length side-channel (same helper the LS
// webhooks use). Both inputs are HMAC'd under a single-use random key, so only
// fixed-length digests are compared — neither length nor content leaks via timing.
async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const randKey = await crypto.subtle.importKey(
    'raw', crypto.getRandomValues(new Uint8Array(32)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const da = new Uint8Array(await crypto.subtle.sign('HMAC', randKey, enc.encode(a)));
  const db = new Uint8Array(await crypto.subtle.sign('HMAC', randKey, enc.encode(b)));
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i] ^ db[i];
  return diff === 0;
}

// --- Per-athlete recap, computed purely from stored rows (no e1RM math here:
// e1rm_comp is already competition-equivalent per row, so we just aggregate). ---
interface Recap {
  sessions: number;          // distinct training dates in the last 7d
  sets: number;              // logged sets in the last 7d
  tonnage: number;           // sum(weight*reps) in the last 7d, kg
  bestThisWeek: { lift: string; e1rm: number }[];  // best e1rm_comp per main lift, last 7d
  total: number;             // sum of best e1rm_comp per main lift over the 90d window
  bwDelta: number | null;    // kg change across the last ≤14 days (last - first)
  bwLatest: number | null;
}

function buildRecap(logs90: LogRow[], bw: BwRow[], now: number): Recap {
  const c7 = now - 7 * DAY_MS;
  const logs7 = logs90.filter(l => new Date(l.date + 'T00:00:00Z').getTime() >= c7);

  const dates = new Set<string>();
  let sets = 0, tonnage = 0;
  const bestWk: Record<string, number> = {};
  for (const l of logs7) {
    dates.add(l.date);
    sets++;
    if (Number.isFinite(l.weight) && Number.isFinite(l.reps)) tonnage += l.weight * l.reps;
    if (MAIN_LIFTS.includes(l.lift as any) && Number.isFinite(l.e1rm_comp)) {
      bestWk[l.lift] = Math.max(bestWk[l.lift] || 0, l.e1rm_comp);
    }
  }
  const bestAll: Record<string, number> = {};
  for (const l of logs90) {
    if (MAIN_LIFTS.includes(l.lift as any) && Number.isFinite(l.e1rm_comp)) {
      bestAll[l.lift] = Math.max(bestAll[l.lift] || 0, l.e1rm_comp);
    }
  }
  const total = MAIN_LIFTS.reduce((s, lift) => s + (bestAll[lift] || 0), 0);

  // Bodyweight trend across the last ≤14 days.
  const c14 = now - 14 * DAY_MS;
  const bwRecent = bw
    .filter(b => new Date(b.date + 'T00:00:00Z').getTime() >= c14 && Number.isFinite(b.weight))
    .sort((a, b) => a.date.localeCompare(b.date));
  let bwDelta: number | null = null, bwLatest: number | null = null;
  if (bwRecent.length) {
    bwLatest = bwRecent[bwRecent.length - 1].weight;
    if (bwRecent.length >= 2) bwDelta = bwLatest - bwRecent[0].weight;
  }

  return {
    sessions: dates.size,
    sets,
    tonnage,
    bestThisWeek: MAIN_LIFTS.filter(l => bestWk[l]).map(l => ({ lift: l, e1rm: bestWk[l] })),
    total,
    bwDelta,
    bwLatest
  };
}

// The lifter's week, on the shared layout (_shared/email-layout.js, 13 Dec 2026): three numbers set as numbers, the
// best e1RM per lift with its lift colour as a dot beside the name (the colour never carries meaning alone), the
// total, bodyweight; in the lifter's own unit (profiles.unit). Exported for test/emails.test.mjs.
const KG_PER_LB = 0.45359237;
export function weightText(kgVal: number, unit: string): string {
  return unit === 'lbs' ? Math.round(kgVal / KG_PER_LB).toLocaleString('en-US') + ' lbs' : round1(kgVal).toLocaleString('en-US') + ' kg';
}
export function buildEmail(opts: { name: string; recap: Recap; unsubToken: string | null; unit?: string | null }): { subject: string; html: string; text: string } {
  const E = PowaEmail;
  const first = E.firstName(opts.name, '');
  const r = opts.recap;
  const U = opts.unit === 'lbs' || opts.unit === 'lb' ? 'lbs' : 'kg';
  const w = (n: number) => weightText(n, U);
  const unsubUrl = opts.unsubToken ? UNSUB_BASE + encodeURIComponent(opts.unsubToken) : '';
  const sess = r.sessions + (r.sessions === 1 ? ' session' : ' sessions');
  const C = E.C, F = E.FONT;
  const stat = (v: string, label: string, first: boolean) =>
    '<td width="33%" style="padding:0 ' + (first ? '8px 0 0' : '8px') + ';vertical-align:top;">' +
    '<div class="em-t1" style="font-family:' + F + ';font-size:26px;line-height:1.1;font-weight:800;color:' + C.t1[0] + ';">' + E.esc(v) + '</div>' +
    '<div class="em-t3" style="margin-top:4px;font-family:' + F + ';font-size:13px;line-height:1.3;color:' + C.t3[0] + ';">' + E.esc(label) + '</div></td>';
  const stats = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 24px;"><tr>' +
    stat(String(r.sessions), r.sessions === 1 ? 'session' : 'sessions', true) + stat(String(r.sets), 'sets logged', false) + stat(w(r.tonnage), 'moved', false) + '</tr></table>';
  const dot = (lift: string) => '<span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:' + (E.LIFT_COLOR[lift] || C.t3[0]) + ';margin:0 8px 1px 0;vertical-align:middle;"></span>';
  const rows = r.bestThisWeek.map((b) => [LIFT_LABELS[b.lift] || b.lift, w(b.e1rm), b.lift]);
  const liftRows = rows.length
    ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 20px;">' +
      rows.map((x, i) => '<tr><td class="em-t2 em-line" style="padding:10px 0;' + (i ? 'border-top:1px solid ' + C.line[0] + ';' : '') + 'font-family:' + F + ';font-size:15px;color:' + C.t2[0] + ';">' + dot(x[2]) + E.esc(x[0]) + ' best e1RM</td>' +
        '<td align="right" class="em-t1 em-line" style="padding:10px 0;' + (i ? 'border-top:1px solid ' + C.line[0] + ';' : '') + 'font-family:' + F + ';font-size:15px;font-weight:700;color:' + C.t1[0] + ';white-space:nowrap;">' + E.esc(x[1]) + '</td></tr>').join('') +
      '<tr><td class="em-t2 em-line" style="padding:10px 0;border-top:1px solid ' + C.line[0] + ';font-family:' + F + ';font-size:15px;color:' + C.t2[0] + ';">Total (best of each, 90 days)</td>' +
      '<td align="right" class="em-t1 em-line" style="padding:10px 0;border-top:1px solid ' + C.line[0] + ';font-family:' + F + ';font-size:15px;font-weight:800;color:' + C.t1[0] + ';white-space:nowrap;">' + E.esc(w(r.total)) + '</td></tr></table>'
    : '';
  const bw = r.bwDelta != null
    ? 'Bodyweight ' + (r.bwDelta === 0 ? 'held steady' : (r.bwDelta > 0 ? 'up ' : 'down ') + w(Math.abs(r.bwDelta))) + ' over the last two weeks' + (r.bwLatest != null ? ' (now ' + w(r.bwLatest) + ').' : '.')
    : '';
  const text = [
    r.sessions + (r.sessions === 1 ? ' session' : ' sessions') + ', ' + r.sets + ' sets, ' + w(r.tonnage) + ' moved',
    ...r.bestThisWeek.map((b) => (LIFT_LABELS[b.lift] || b.lift) + ' best e1RM: ' + w(b.e1rm)),
    'Total (best of each, 90 days): ' + w(r.total),
  ].join('\n');
  return E.build({
    subject: `Your week: ${sess}, ${w(r.tonnage)} moved`,
    preheader: rows.length ? rows.map((x) => x[0] + ' ' + x[1]).join(' · ') : sess + ' this week.',
    headline: 'Your week' + (first ? ', ' + first : ''),
    sub: 'The last 7 days',
    blocks: [{ html: stats + liftRows, text }, rows.length ? null : { small: 'No top sets on the main lifts this week.' }, bw || null],
    button: { label: 'Open POWALIFTA', url: 'https://www.powalifta.com/athlete.html' },
    footer: { why: 'You got this because weekly progress emails are on for your account.', manage: 'Change it in Settings, Notifications.', unsubUrl },
  });
}

// ---------------------------------------------------------------- the lifters' digest
// deno-lint-ignore no-explicit-any
async function runLifterDigest(admin: any, apiKey: string, dryRun: boolean): Promise<Record<string, unknown>> {
  const now = Date.now();
  const cutoff90 = new Date(now - 90 * DAY_MS).toISOString().slice(0, 10);

  // Every read is paged (PostgREST hands back 1000 rows at most, whatever .limit() says) and takes
  // its ids 100 at a time (a short URL): the reads used to stop at 1000 rows, and to put every
  // opted-in id in one URL.
  // 1) Opted-in preferences (weekly_digest = true), with unsub token.
  let prefs: Row[];
  try { prefs = await readAll((f, t) => admin.from('email_preferences').select('user_id, unsub_token').eq('weekly_digest', true).order('user_id').range(f, t), 'user_id'); }
  catch (e) { console.error('prefs read', errMsg(e)); return { error: 'Preferences read failed' }; }
  if (!prefs.length) return { sent: 0, note: 'No opted-in athletes' };

  const ids = prefs.map(p => String(p.user_id));
  const tokenById: Record<string, string | null> = {};
  prefs.forEach(p => { tokenById[String(p.user_id)] = p.unsub_token ? String(p.unsub_token) : null; });

  // 2) Their profiles — athletes with a real email only.
  let profs: Row[];
  // unit (kg | lbs) arrives with migration-program-integrity-2026-10-22.sql: without it, kg as before.
  try { profs = await byIds(ids, (c) => readAll((f, t) => admin.from('profiles').select('id, name, email, user_type, unit').in('id', c).order('id').range(f, t))); }
  catch (e) {
    if (!isMissing(e)) { console.error('profiles read', errMsg(e)); return { error: 'Profiles read failed' }; }
    try { profs = await byIds(ids, (c) => readAll((f, t) => admin.from('profiles').select('id, name, email, user_type').in('id', c).order('id').range(f, t))); }
    catch (e2) { console.error('profiles read', errMsg(e2)); return { error: 'Profiles read failed' }; }
  }
  // deno-lint-ignore no-explicit-any
  const recipients = profs.filter(p => p.user_type === 'athlete' && p.email && String(p.email).includes('@')) as any[];
  if (!recipients.length) return { sent: 0, note: 'No athlete recipients' };
  const recipIds = recipients.map(p => String(p.id));

  // 3) The last 90 days of logs + bodyweight for those athletes, grouped in memory (no per-athlete
  //    round trips).
  let logs: Row[];
  try { logs = await byIds(recipIds, (c) => readAll((f, t) => admin.from('workout_logs').select('id, athlete_id, lift, weight, reps, e1rm_comp, date').in('athlete_id', c).gte('date', cutoff90).order('id').range(f, t))); }
  catch (e) { console.error('logs read', errMsg(e)); return { error: 'Logs read failed' }; }
  const bws = await optional('bodyweight', () => byIds(recipIds, (c) => readAll((f, t) => admin.from('bodyweight').select('id, athlete_id, date, weight').in('athlete_id', c).gte('date', cutoff90).order('id').range(f, t))));

  const logsBy: Record<string, LogRow[]> = {};
  logs.forEach(l => { (logsBy[String(l.athlete_id)] ||= []).push(l as unknown as LogRow); });
  const bwBy: Record<string, BwRow[]> = {};
  bws.forEach(b => { (bwBy[String(b.athlete_id)] ||= []).push(b as unknown as BwRow); });

  // 4) Build + send. Skip athletes with zero sessions in the last 7 days —
  //    a "you did nothing" email is worse than no email.
  let sent = 0, skipped = 0, failed = 0;
  const preview: any[] = [];
  for (const p of recipients) {
    const recap = buildRecap(logsBy[p.id] || [], bwBy[p.id] || [], now);
    if (recap.sessions === 0) { skipped++; continue; }

    if (dryRun) { preview.push({ email: p.email, sessions: recap.sessions, sets: recap.sets, tonnage: round1(recap.tonnage), total: round1(recap.total) }); sent++; continue; }

    const { subject, html, text } = buildEmail({ name: p.name || '', recap, unsubToken: tokenById[p.id], unit: p.unit });
    try {
      const res = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [p.email], subject, html, text })
      });
      if (res.ok) sent++; else { failed++; console.error('Resend', p.email, res.status, await res.text()); }
    } catch (e) {
      failed++;
      console.error('digest send crashed', p.email, String((e as any)?.message || e));
    }
  }

  return { dryRun, sent, skipped, failed, audience: recipients.length, preview: dryRun ? preview : undefined };
}

// ---------------------------------------------------------------- the coaches' jobs
type Row = Record<string, unknown>;
const PAGE = 1000;        // PostgREST's most rows a read
const IDS = 100;          // ids per .in() read (a short URL)
const PROG_IDS = 25;      // a program's JSON is the heaviest row there is: 25 lifters a read when it's read whole
const MAX_ROWS = 100000;  // a runaway guard per read (it says so when it stops a read)
const SEND_GAP_MS = 550;  // Resend's default is 2 emails a second
const DEADLINE_MS = 120000;
function errMsg(e: unknown): string { return String((e as { message?: string })?.message || e).slice(0, 300); }
function isMissing(e: unknown): boolean { return /does not exist|could not find|schema cache|PGRST20[0-9]|42P01|42703/i.test(errMsg(e) + ' ' + String((e as { code?: string })?.code || '')); }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Every page of a read, ordered by a unique key the read selects (`key`, 'id' unless said). Pages overlap by
// OVERLAP rows and each row is kept once by its key, so a row written or deleted while a big read is going
// neither comes twice nor pushes another out of it (db.js _readAll does the same in the app). A read whose
// rows don't carry the key pages edge to edge as before, and says so.
const OVERLAP = 50;
// deno-lint-ignore no-explicit-any
async function readAll(build: (from: number, to: number) => any, key = 'id'): Promise<Row[]> {
  const out: Row[] = [];
  const seen = new Set<string>();
  let keyed: boolean | null = null;
  for (let from = 0; ; from += keyed ? PAGE - OVERLAP : PAGE) {
    if (from >= MAX_ROWS) { console.warn('send-weekly-digest: a read stopped at ' + MAX_ROWS + ' rows'); break; }
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    const rows: Row[] = data || [];
    if (keyed === null && rows.length) {
      keyed = rows[0][key] != null;
      if (!keyed && rows.length === PAGE) console.warn('send-weekly-digest: a paged read without its key column (' + key + ')');
    }
    for (const r of rows) {
      if (!keyed) { out.push(r); continue; }
      const k = String(r[key]);
      if (seen.has(k)) continue;
      seen.add(k); out.push(r);
    }
    if (rows.length < PAGE) break;
  }
  return out;
}
async function byIds(ids: string[], read: (c: string[]) => Promise<Row[]>, size?: number): Promise<Row[]> {
  const out: Row[] = [];
  for (const c of chunk(ids, size || IDS)) out.push(...await read(c));
  return out;
}
// A table an older project may not have yet (pain_reports, client_billing, schedule_requests…): the
// report goes out without that part rather than not at all.
async function optional(name: string, fn: () => Promise<Row[]>): Promise<Row[]> {
  try { return await fn(); } catch (e) { console.warn('coach jobs: ' + name + ' left out: ' + errMsg(e)); return []; }
}
// The same, read 100 ids at a time: a chunk that fails leaves out only its own ids' part (and says so); a table or
// function an older project doesn't have yet leaves out the whole part, as optional() does.
async function optionalByIds(name: string, ids: string[], read: (c: string[]) => Promise<Row[]>, size?: number): Promise<Row[]> {
  const out: Row[] = [];
  for (const c of chunk(ids, size || IDS)) {
    try { out.push(...await read(c)); }
    catch (e) {
      if (isMissing(e)) { console.warn('coach jobs: ' + name + ' left out: ' + errMsg(e)); return []; }
      console.warn('coach jobs: ' + name + ' left out for ' + c.length + ' of ' + ids.length + ' (' + c[0] + '…): ' + errMsg(e));
    }
  }
  return out;
}
function indexBy(rows: Row[], key: string): Map<string, Row[]> {
  const m = new Map<string, Row[]>();
  for (const r of rows) { const k = String(r[key] || ''); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); }
  return m;
}

// The coaches, their lifters, programs (lean) and the week's stats: what both coach jobs need. weeksLeft: the
// report also reads each block's weeks left (programs_weeks_left); coachIds: only these coaches' teams (the report's
// coaches due this hour), prefBy: their preferences, already read. Thursday's reads are as they were.
// deno-lint-ignore no-explicit-any
async function loadTeams(admin: any, from: string, to: string, opts: { weeksLeft?: boolean; coachIds?: string[]; prefBy?: Map<string, Row> } = {}) {
  const profiles = opts.coachIds
    ? await byIds(opts.coachIds, (c) => readAll((f, t) => admin.from('profiles').select('id, name, coach_id').in('coach_id', c).order('id').range(f, t)))
    : await readAll((f, t) => admin.from('profiles').select('id, name, coach_id').not('coach_id', 'is', null).order('id').range(f, t));
  const roster = rosterByCoach(profiles);
  const coachIds = [...roster.keys()];
  const athleteIds = [...roster.values()].flat().map((a) => a.id);
  let coaches: Row[];
  try { coaches = await byIds(coachIds, (c) => readAll((f, t) => admin.from('profiles').select('id, name, email, unit').in('id', c).order('id').range(f, t))); }
  catch (e) {
    if (!isMissing(e)) throw e;   // profiles.unit arrives with migration-program-integrity-2026-10-22.sql
    coaches = await byIds(coachIds, (c) => readAll((f, t) => admin.from('profiles').select('id, name, email').in('id', c).order('id').range(f, t)));
  }
  const prefs = opts.prefBy ? [...opts.prefBy.values()] : await readPrefs(admin, coachIds, false).then((r) => r.rows);
  // Programs: only what the report reads (whose, when it changed, the sessions it plans this week). The
  // database works the sessions out (programs_planned, sql/migration-data-scale-2026-10-28.sql); before
  // that runs, the block's JSON is read 25 lifters at a time and dropped as each page is read.
  let programs: Row[];
  const lean = 'id, athlete_id, coach_id, updated_at, planned:programs_planned' + (opts.weeksLeft ? ', weeks_left:programs_weeks_left' : '');
  try {
    programs = await byIds(athleteIds, async (c) => leanPrograms(await readAll((f, t) => admin.from('programs').select(lean).in('athlete_id', c).order('id').range(f, t))));
  } catch (e) {
    if (!isMissing(e)) throw e;
    programs = await byIds(athleteIds, async (c) => leanPrograms(await readAll((f, t) => admin.from('programs').select('id, athlete_id, coach_id, weeks, updated_at').in('athlete_id', c).order('id').range(f, t))), PROG_IDS);
  }
  const stats = await byIds(athleteIds, async (c) => {
    const { data, error } = await admin.rpc('coach_week_stats', { p_athletes: c, p_from: from, p_to: to });
    if (error) throw new Error('coach_week_stats failed (run sql/migration-coach-alerts-2026-10-28.sql): ' + errMsg(error));
    return (data || []) as Row[];
  });
  const busy = await optional('schedule_requests', () => byIds(athleteIds, (c) => readAll((f, t) => admin.from('schedule_requests').select('*').in('athlete_id', c).order('id').range(f, t))));
  return {
    roster, coachIds, athleteIds,
    coachBy: new Map(coaches.map((c) => [String(c.id), c])),
    prefBy: new Map(prefs.map((p) => [String(p.user_id), p])),
    programs: indexByAthlete(programs as Row[]), stats: indexByAthlete(stats), busy: indexByAthlete(busy),
  };
}

// A coach without a preferences row gets one now (defaults only; product emails stay off) so the
// email's one-click unsubscribe has a token to carry. null when it can't be made.
// deno-lint-ignore no-explicit-any
async function tokenFor(admin: any, coachId: string, pref: Row | undefined): Promise<string | null> {
  if (pref && pref.unsub_token) return String(pref.unsub_token);
  try {
    const { error } = await admin.from('email_preferences').upsert({ user_id: coachId, product_emails: false }, { onConflict: 'user_id', ignoreDuplicates: true });
    if (error) { console.warn('coach-report: no preferences row for', coachId, errMsg(error)); return null; }
    const { data } = await admin.from('email_preferences').select('unsub_token').eq('user_id', coachId).limit(1).maybeSingle();
    return data && data.unsub_token ? String(data.unsub_token) : null;
  } catch (e) { console.warn('coach-report: token for', coachId, errMsg(e)); return null; }
}
// An email through Resend. idemKey (the coach and the week): Resend sends a key once; a repeat (a retry after an answer
// that never came back) gets the first send's answer, or a 409 when the content has changed since or the first is still
// going, which both mean it already went. Never throws: a network error is a failed send. → 'sent' | 'already' | 'failed'
async function sendEmail(apiKey: string, msg: Record<string, unknown>, idemKey?: string): Promise<'sent' | 'already' | 'failed'> {
  const headers: Record<string, string> = { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' };
  if (idemKey) headers['Idempotency-Key'] = idemKey;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try { res = await fetch(RESEND_ENDPOINT, { method: 'POST', headers, body: JSON.stringify(msg) }); }
    catch (e) { console.error('coach-report: Resend unreachable', errMsg(e)); return 'failed'; }
    if (res.ok) return 'sent';
    if (res.status === 409 && idemKey) { console.warn('coach-report: Resend already had', idemKey); return 'already'; }
    if (res.status === 429 && attempt === 0) { await sleep(Math.min(5, Number(res.headers.get('retry-after')) || 1) * 1000); continue; }
    console.error('coach-report: Resend', res.status, (await res.text()).slice(0, 200));
    return 'failed';
  }
  return 'failed';
}

// An RPC's rows (a set-returning function answers 1000 rows at most, like a read: each call takes 100 lifters
// and answers a row or so per lifter). Its error is thrown, for optional() to leave that part out.
// deno-lint-ignore no-explicit-any
async function rpcRows(admin: any, name: string, args: Record<string, unknown>): Promise<Row[]> {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error(name + ': ' + errMsg(error));
  return (data || []) as Row[];
}

// The coaches' email_preferences rows. schedule: with the report's schedule (report_day, report_hour, tz,
// report_sent_week: sql/migration-coach-report-schedule-2026-11-02.sql). → { rows, schedule } (schedule false: those
// columns aren't there yet). A missing table is no rows.
// deno-lint-ignore no-explicit-any
async function readPrefs(admin: any, ids: string[], schedule: boolean): Promise<{ rows: Row[]; schedule: boolean }> {
  const read = (cols: string) => byIds(ids, (c) => readAll((f, t) => admin.from('email_preferences').select(cols).in('user_id', c).order('user_id').range(f, t), 'user_id'));
  if (schedule) {
    try { return { rows: await read('user_id, weekly_digest, unsub_token, push_alerts, report_day, report_hour, tz, report_sent_week'), schedule: true }; }
    catch (e) { if (!isMissing(e)) throw e; }
  }
  const rows = await optional('email_preferences', async () => {
    try { return await read('user_id, weekly_digest, unsub_token, push_alerts'); }
    catch (e) { if (!isMissing(e)) throw e; return await read('user_id, weekly_digest, unsub_token'); }
  });
  return { rows, schedule: false };
}

// A coach's week is claimed before anything goes to them: one conditional update, so of two runs (an hourly one and a
// manual one, a retried call) only the one that finds the week unreported wins it, and sends; the other skips. A
// coach with no preferences row gets one already holding the week (defaults only, product emails off); a row made
// meanwhile wins instead. → { won, prev } (prev: the week it held before, for a release)
// deno-lint-ignore no-explicit-any
async function claimWeek(admin: any, coachId: string, monday: string, pref: Row | undefined): Promise<{ won: boolean; prev: string | null }> {
  if (pref) {
    const prev = pref.report_sent_week ? String(pref.report_sent_week).slice(0, 10) : null;
    const { data, error } = await admin.from('email_preferences').update({ report_sent_week: monday }).eq('user_id', coachId)
      .or('report_sent_week.is.null,report_sent_week.neq.' + monday).select('user_id');
    if (error) throw error;
    return { won: !!(data && data.length), prev };
  }
  const { data, error } = await admin.from('email_preferences').upsert({ user_id: coachId, product_emails: false, report_sent_week: monday }, { onConflict: 'user_id', ignoreDuplicates: true }).select('user_id');
  if (error) throw error;
  return { won: !!(data && data.length), prev: null };
}
// The email didn't go: the week goes back to what it was (only if this run's claim still holds it), so a later hour
// sends it. A release that fails leaves the week claimed: that coach misses it rather than getting it twice.
// deno-lint-ignore no-explicit-any
async function releaseWeek(admin: any, coachId: string, monday: string, prev: string | null): Promise<void> {
  try {
    const { error } = await admin.from('email_preferences').update({ report_sent_week: prev }).eq('user_id', coachId).eq('report_sent_week', monday);
    if (error) throw error;
  } catch (e) { console.error('coach-report: the week stays claimed for', coachId, errMsg(e)); }
}

type Pick = { id: string; W: { from: string; to: string; today: string }; sched: { day: string; hour: number | null } };
type Plan = { today: string; now: string; dryRun: boolean; dueOnly: boolean };

// The coaches' report. Every coach picks when theirs comes (Sunday evening for this week, or Monday morning for the
// week before; the hour; their time zone). The cron calls hourly (dueOnly): first only who's due, from the coaches'
// preferences (two small reads, nothing else when nobody is), then their teams, one pass per week reported. By hand (a
// job by name, a day): every coach, each with the week their pick gives that day. Before the schedule's migration:
// every coach on Mondays at 14:00 UTC, last week, as it always was.
// deno-lint-ignore no-explicit-any
async function runCoachReport(admin: any, apiKey: string, plan: Plan): Promise<Record<string, unknown>> {
  const started = Date.now();
  const now = Date.parse(plan.now), dryRun = plan.dryRun;
  const coachRows = await readAll((f, t) => admin.from('profiles').select('id').in('user_type', ['coach', 'admin']).order('id').range(f, t));
  const ids = coachRows.map((c) => String(c.id));
  const P = await readPrefs(admin, ids, true);
  const prefBy = new Map(P.rows.map((p) => [String(p.user_id), p]));
  const utc = new Date(now), utcDay = utc.toISOString().slice(0, 10);
  const picks: Pick[] = [];
  for (const id of ids) {
    const pref = prefBy.get(id);
    if (!P.schedule) {
      // Before the migration: the Monday report, Mondays at 14:00 UTC, for every coach.
      if (plan.dueOnly && !(utc.getUTCDay() === 1 && utc.getUTCHours() === 14)) continue;
      picks.push({ id, W: CR.lastWeek(plan.dueOnly ? utcDay : plan.today), sched: { day: 'mon', hour: null } });
    } else if (plan.dueOnly) {
      const d = CR.reportDue(pref, now);
      if (d.due) picks.push({ id, W: d.window, sched: d.sched });
    } else {
      const sched = CR.scheduleOf(pref);
      picks.push({ id, W: CR.reportWindow(sched.day, plan.today), sched });
    }
  }
  // skipped: another run had the week (or it had gone); already: Resend had sent that email before (a retried call).
  const out = { coaches: ids.length, due: picks.length, emails: 0, pushes: 0, quiet: 0, emailOff: 0, failed: 0, left: 0, skipped: 0, already: 0, preview: [] as Row[] };
  // One pass per week reported (a Sunday's this week and a Monday's last week; the same week where it's that day).
  const groups = new Map<string, Pick[]>();
  for (const p of picks) { const k = p.W.from + '|' + p.W.to + '|' + p.W.today; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(p); }
  for (const g of groups.values()) {
    if (!dryRun && Date.now() - started > DEADLINE_MS) { out.left += g.length; continue; }
    await reportGroup(admin, apiKey, g, prefBy, P.schedule, plan, out, started);
  }
  if (out.left) console.error('coach-report: out of time, ' + out.left + ' coaches left (a later hour sends theirs)');
  return dryRun ? out : { ...out, preview: undefined };
}

// One week's report to the coaches it is due for: their teams, then a push and an email each.
// deno-lint-ignore no-explicit-any
async function reportGroup(admin: any, apiKey: string, group: Pick[], prefBy: Map<string, Row>, haveSchedule: boolean, plan: Plan, out: Record<string, any>, started: number) {
  const W = group[0].W, today = W.today, now = Date.parse(plan.now), dryRun = plan.dryRun;
  const schedBy = new Map(group.map((p) => [p.id, p.sched]));
  const T = await loadTeams(admin, W.from, W.to, { weeksLeft: true, coachIds: group.map((p) => p.id), prefBy });
  const ids = T.athleteIds;
  const ciFrom = CR.addDays(W.from, -28);
  const pains = await optionalByIds('pain_reports', ids, (c) => readAll((f, t) => admin.from('pain_reports').select('id, athlete_id, day, resolved_at').in('athlete_id', c).gte('day', W.from).lte('day', W.to).order('id').range(f, t)));
  const checkins = await optionalByIds('checkins', ids, (c) => readAll((f, t) => admin.from('checkins').select('id, athlete_id, created_at, week_start').in('athlete_id', c).gte('created_at', ciFrom).order('id').range(f, t)));
  const answers = await optionalByIds('checkin_answers', ids, (c) => readAll((f, t) => admin.from('checkin_answers').select('id, athlete_id, period').in('athlete_id', c).gte('period', ciFrom).lte('period', W.to).order('id').range(f, t)));
  const meets = await optionalByIds('meets', ids, (c) => readAll((f, t) => admin.from('meets').select('id, athlete_id, name, meet_date, weight_class').in('athlete_id', c).gte('meet_date', today).lte('meet_date', CR.addDays(today, 56)).order('id').range(f, t)));
  const formChecks = await optionalByIds('form_checks', T.coachIds, (c) => readAll((f, t) => admin.from('form_checks').select('id, athlete_id, coach_id, coach_reply').in('coach_id', c).is('coach_reply', null).order('id').range(f, t)));
  // Money: overdue, and due in the next 7 days.
  const billing = await optionalByIds('client_billing', T.coachIds, (c) => readAll((f, t) => admin.from('client_billing').select('id, athlete_id, coach_id, amount_cents, currency, next_due, status').in('coach_id', c).eq('status', 'active').lte('next_due', CR.addDays(today, 7)).order('id').range(f, t)));
  // v2. The week before (one more coach_week_stats call): without it, no "than the week before".
  let before: Row[] | null = null;
  try { before = await byIds(ids, (c) => rpcRows(admin, 'coach_week_stats', { p_athletes: c, p_from: CR.addDays(W.from, -7), p_to: CR.addDays(W.to, -7) })); }
  catch (e) { console.warn('coach jobs: the week before left out: ' + errMsg(e)); }
  // The week's logged RPE sets per block, and who sent each thread's last message (never the words).
  const effort = await optionalByIds('coach_week_effort', ids, (c) => rpcRows(admin, 'coach_week_effort', { p_athletes: c, p_from: W.from, p_to: W.to }));
  const threads = await optionalByIds('coach_threads_last', ids, (c) => rpcRows(admin, 'coach_threads_last', { p_athletes: c }));
  // Session notes waiting on a reply, the last 4 weeks (the note is read only to see it has words in it).
  const notes = await optionalByIds('session_notes', ids, (c) => readAll((f, t) => admin.from('session_notes').select('id, athlete_id, date, note').in('athlete_id', c).is('coach_comment', null).gte('date', CR.addDays(today, -28)).order('id').range(f, t)));
  // The latest weigh-ins of the lifters with a meet coming, the last 2 weeks.
  const meetIds = [...new Set(meets.map((m) => String(m.athlete_id)))];
  const bodyweight = await optionalByIds('bodyweight', meetIds, (c) => readAll((f, t) => admin.from('bodyweight').select('id, athlete_id, date, weight').in('athlete_id', c).gte('date', CR.addDays(today, -14)).lte('date', today).order('id').range(f, t)));
  // Applications waiting (confirmed, not decided), the unused invites holding a seat, and the plan in force.
  const apps = await optionalByIds('coach_applications', T.coachIds, (c) => readAll((f, t) => admin.from('coach_applications').select('id, coach_id').in('coach_id', c).eq('status', 'new').not('confirmed_at', 'is', null).order('id').range(f, t)));
  const invites = await optionalByIds('invites', T.coachIds, (c) => readAll((f, t) => admin.from('invites').select('code, coach_id, used, created_at').in('coach_id', c).gte('created_at', new Date(now - 60 * 86400000).toISOString()).order('code').range(f, t), 'code'));
  const plans = await optionalByIds('plans', T.coachIds, (c) => readAll((f, t) => admin.from('profiles').select('id, subscription_tier, subscription_period_end').in('id', c).order('id').range(f, t)));
  const painBy = indexByAthlete(pains), ciBy = indexByAthlete(checkins), ansBy = indexByAthlete(answers), meetBy = indexByAthlete(meets);
  const fcBy = indexBy(formChecks, 'coach_id'), billBy = indexBy(billing, 'coach_id');
  const beforeBy = before ? indexByAthlete(before) : null, effBy = indexByAthlete(effort), thrBy = indexByAthlete(threads), noteBy = indexByAthlete(notes), bwBy = indexByAthlete(bodyweight);
  const appBy = indexBy(apps, 'coach_id'), invBy = indexBy(invites, 'coach_id'), planBy = new Map(plans.map((p) => [String(p.id), p]));
  // Real runs claim each coach's week before anything goes (claimWeek): of two runs only one sends. Dry runs don't, nor
  // runs before the schedule's migration (no column to hold it: the old Monday 14:00 UTC run, once a week).
  const claims = haveSchedule && !dryRun;

  for (const p of group) {
    const coachId = p.id;
    if (!dryRun && Date.now() - started > DEADLINE_MS) { out.left++; continue; }
    const pref = prefBy.get(coachId);
    let claim: { won: boolean; prev: string | null } | null = null, emailed = false;
    try {
      if (claims) {
        claim = await claimWeek(admin, coachId, W.from, pref);
        if (!claim.won) { out.skipped++; continue; }   // another run has it, or it went already
      }
      const lifters = T.roster.get(coachId) || [];
      // A coach with nobody on the roster: nothing to report, the week done (it stays claimed).
      if (!lifters.length) { out.quiet++; continue; }
      const lid = lifters.map((a) => a.id);
      const coach: Row = T.coachBy.get(coachId) || {};
      const unit = coach.unit === 'lb' || coach.unit === 'lbs' ? 'lbs' : 'kg';
      const team = CR.teamWeek(CR.fromRows({
        athletes: lifters, programs: pick(T.programs, lid), stats: pick(T.stats, lid), busy: pick(T.busy, lid),
        pains: pick(painBy, lid), checkins: pick(ciBy, lid), checkinAnswers: pick(ansBy, lid), meets: pick(meetBy, lid),
        formChecks: fcBy.get(coachId) || [], billing: billBy.get(coachId) || [],
        statsBefore: beforeBy ? pick(beforeBy, lid) : null, effort: pick(effBy, lid), threads: pick(thrBy, lid), notes: pick(noteBy, lid),
        bodyweight: pick(bwBy, lid), applications: appBy.get(coachId) || [], invites: invBy.get(coachId) || [], plan: planBy.get(coachId) || null,
      }, { coachId, today, now }), { from: W.from, to: W.to, today: W.today, now, unit });
      if (!CR.worthSending(team)) { out.quiet++; continue; }
      const push = CR.reportPush(team);
      const email = String(coach.email || '');
      const emailOn = !(pref && pref.weekly_digest === false) && email.includes('@') && !!apiKey;
      const pickOf = schedBy.get(coachId);   // when they get it, for the footer
      // The push opens this week's report in the app (w: its Monday; an older app opens its own week).
      const pushMsg = { title: push.title, body: push.body, url: '/coach.html?report=week&w=' + W.from, tag: 'powa-report' };
      if (dryRun) {
        const m = CR.reportEmail(team, { coachName: coach.name, unsubUrl: emailOn ? unsubLink(UNSUB_BASE, 'token-made-at-send') : '', appUrl: APP_URL, unit, schedule: pickOf });
        out.preview.push({ coach: coachId, week: W.from, to: emailOn ? maskEmail(email) : null, subject: m.subject, text: m.text, push, pushMuted: !!(pref && pref.push_alerts === false) });
        continue;
      }
      // The email first. When it fails, nothing goes and the week goes back to a later hour; Resend's idempotency key
      // (the coach and the week) keeps a retry after a lost answer from sending it twice.
      if (emailOn) {
        const token = await tokenFor(admin, coachId, pref);
        const unsub = unsubLink(UNSUB_BASE, token);
        const m = CR.reportEmail(team, { coachName: coach.name, unsubUrl: unsub, appUrl: APP_URL, unit, schedule: pickOf });
        const msg: Record<string, unknown> = { from: FROM, to: [email], subject: m.subject, html: m.html, text: m.text };
        if (unsub) msg.headers = { 'List-Unsubscribe': '<' + unsub + '>' };
        const sent = await sendEmail(apiKey, msg, 'powa-report/' + coachId + '/' + W.from);
        if (sent === 'failed') {
          if (claim) { await releaseWeek(admin, coachId, W.from, claim.prev); claim = null; }
          out.failed++;
          continue;
        }
        emailed = true;
        if (sent === 'sent') out.emails++; else out.already++;
        await sleep(SEND_GAP_MS);
      } else out.emailOff++;
      // The push goes with it. A push that fails is only a push: the email never goes again for it.
      try {
        const r = await deliver(admin, coachId, pushMsg, 'alerts', { pref: pref || null });
        if (r.sent) out.pushes++;
      } catch (e) { console.warn('coach-report: push not delivered for', coachId, errMsg(e)); }
    } catch (e) {
      out.failed++;
      console.error('coach-report failed for', coachId, errMsg(e));
      // Nothing went: the week goes back to a later hour. (Once the email has gone, the claim stands.)
      if (claim && !emailed) await releaseWeek(admin, coachId, W.from, claim.prev);
    }
  }
}

// Thursdays: who's behind by Wednesday, one push per coach.
// deno-lint-ignore no-explicit-any
async function runMidweek(admin: any, today: string, dryRun: boolean): Promise<Record<string, unknown>> {
  const W = CR.weekSoFar(today);
  const T = await loadTeams(admin, W.from, W.to);
  const out = { coaches: T.coachIds.length, pushes: 0, nobody: 0, failed: 0, preview: [] as Row[] };
  for (const coachId of T.coachIds) {
    try {
      const lifters = T.roster.get(coachId) || [];
      const lid = lifters.map((a) => a.id);
      const list = CR.midweekBehind(CR.fromRows({ athletes: lifters, programs: pick(T.programs, lid), stats: pick(T.stats, lid), busy: pick(T.busy, lid) }, { coachId, today }), today);
      const push = CR.midweekPush(list);
      if (!push) { out.nobody++; continue; }
      const pref = T.prefBy.get(coachId);
      if (dryRun) { out.preview.push({ coach: coachId, push, behind: list.length, pushMuted: !!(pref && pref.push_alerts === false) }); continue; }
      const r = await deliver(admin, coachId, { title: push.title, body: push.body, url: '/coach.html', tag: 'powa-midweek' }, 'alerts', { pref: pref || null });
      if (r.sent) out.pushes++;
    } catch (e) {
      out.failed++;
      console.error('midweek failed for', coachId, errMsg(e));
    }
  }
  return dryRun ? out : { ...out, preview: undefined };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return jsonResponse(200, { ok: true });
  if (req.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });

  // --- Shared-secret gate (Verify JWT is OFF for cron). Fail closed. ---
  if (!CRON_SECRET) {
    console.error('CRON_SECRET not set — refusing to run');
    return jsonResponse(500, { error: 'Server not configured' });
  }
  const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const headerSecret = req.headers.get('x-cron-secret') || auth;
  if (!headerSecret || !(await timingSafeEqual(headerSecret, CRON_SECRET))) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }

  if (!SUPABASE_URL || !SERVICE_ROLE) {
    console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set');
    return jsonResponse(500, { error: 'Server not configured' });
  }
  const apiKey = Deno.env.get('RESEND_API_KEY') || '';
  if (!apiKey) console.error('RESEND_API_KEY not set: no emails, pushes still go');

  // Only now, behind the secret: { job, dryRun, today } (the cron sends {}: the weekday decides).
  let body: unknown = {};
  try { body = await req.json(); } catch { /* empty body ok */ }
  const plan = CR.jobPlan(body, new Date(Date.now()).toISOString());
  if (plan.error) return jsonResponse(400, { error: plan.error });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const result: Record<string, unknown> = { today: plan.today, now: plan.now, dryRun: plan.dryRun, jobs: plan.jobs };
  for (const job of plan.jobs) {
    try {
      if (job === 'digest') result.digest = apiKey ? await runLifterDigest(admin, apiKey, plan.dryRun) : { error: 'Email service not configured' };
      else if (job === 'coach-report') result['coach-report'] = await runCoachReport(admin, apiKey, plan);
      else if (job === 'midweek') result.midweek = await runMidweek(admin, plan.today, plan.dryRun);
    } catch (e) {
      console.error(job + ' failed:', errMsg(e));
      result[job] = { error: errMsg(e) };
    }
  }
  // Every run: tell the owner about new club reports and marketplace submissions (owner-alerts.ts, audit TRUTH-06).
  try { result.ownerAlerts = await runOwnerAlerts(admin, apiKey, { dryRun: plan.dryRun, from: FROM }); }
  catch (e) { console.error('owner alerts failed:', errMsg(e)); result.ownerAlerts = { error: errMsg(e) }; }
  // Every run: a "You bought" email that didn't go (Resend down at the sale, a crash) goes now, once (purchase-email.ts).
  if (!plan.dryRun) {
    try { result.purchaseEmails = await retryPurchaseEmails(admin, apiKey); }
    catch (e) { console.error('purchase emails failed:', errMsg(e)); result.purchaseEmails = { error: errMsg(e) }; }
  }
  return jsonResponse(200, result);
});
