/* POWALIFTA — Supabase data layer
 * Loaded after the Supabase JS client (window.supabase namespace).
 * Exposes:
 *   - sb        : Supabase client
 *   - DB        : auth + table operations
 *   - mapDb*    : row mappers (snake_case → camelCase)
 *   - mapJs*    : reverse mappers
 */

// home.js repeats these two (the homepage counts the programs shop without loading this file): change both together.
const SUPABASE_URL = 'https://cxnotrikxvzncupswvio.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN4bm90cmlreHZ6bmN1cHN3dmlvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3OTgwNDAsImV4cCI6MjA5MzM3NDA0MH0.fLl1sXdHnI8IeKUIKOB9Sh0HVATCdshcLXZs5oKuCuU';

// A password-reset link that lands anywhere but the reset page goes there first, token and
// all, before the client below reads it and signs the visitor in. (Supabase falls back to the
// site's home page when a reset's return address isn't on its allow list; the lifter then saw
// their account instead of a "choose a new password" page.)
(function routeRecoveryLink() {
  try {
    if (/(^|[#&])type=recovery(&|$)/.test(location.hash) && !/\/reset-password\.html$/.test(location.pathname)) {
      location.replace('/reset-password.html' + location.hash);
    }
  } catch (e) {}
})();

// A session in the address (login CSRF, sweep 2026-10-28 #9 and #12). supabase-js takes any session
// it finds in the URL (#access_token=… or ?access_token=…) and saves it over whoever is signed in
// here, so a link someone sends could sign this browser into their account. Two real flows bring a
// session in the URL, and only these are taken:
//   · Apple / Google sign-in on the website, back on the page it left from: this tab saved
//     social-auth.js's pending state before it went (sessionStorage; taken up to an hour later, so a
//     slow Apple ID or two-factor step still signs in). The person asked for it in this tab, so it
//     may replace whoever was signed in.
//   · A password-reset link (type=recovery): only reset-password.html reads it, into a client of its
//     own that never saves it, so it never becomes this browser's sign-in and never replaces one.
// Anything else is refused and its tokens leave the address bar: a link someone sent, or an email
// confirmation (the email is confirmed by then and the person logs in, as the sign-up toast says;
// signed out, the log-in opens). Nothing else in the app puts a session in a URL: the iPhone app signs
// in with Apple's token (signInWithIdToken), and its Google sign-in (1.5) comes back from the system's
// sign-in sheet to powalifta://auth-callback, which the sheet hands to the native plugin, never to this
// page's address (social-auth.js then calls DB.setSession). Its links carry invite codes only.
// Pure (test/url-session.test.cjs): o = { params, path, pending, now } → 'none' (no session in the
// URL) | 'adopt' | 'recovery' (reset-password.html's own client takes it) | 'forward' (routeRecoveryLink
// above is moving it there) | 'refuse'.
const POWA_SOCIAL_PENDING_KEY = 'powa-social-pending';
const POWA_SOCIAL_PENDING_TTL_MS = 60 * 60 * 1000;   // social-auth.js keeps what the modal knew for 15 minutes; past that it asks again
const POWA_URL_SESSION_KEYS = ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'expires_in', 'expires_at', 'token_type', 'type'];
function powaUrlSessionVerdict(o) {
  o = o || {};
  const p = o.params || {};
  if (!p.access_token && !p.refresh_token) return 'none';
  if (p.type === 'recovery') return /\/reset-password\.html$/.test(String(o.path || '')) ? 'recovery' : 'forward';
  let pend = o.pending;
  try { if (typeof pend === 'string') pend = JSON.parse(pend); } catch (e) { pend = null; }
  const at = pend && pend.v === 1 ? Number(pend.at) : 0;
  const now = Number(o.now) || Date.now();
  return at > 0 && now - at <= POWA_SOCIAL_PENDING_TTL_MS ? 'adopt' : 'refuse';
}
// The address without a session's parameters (hash or query); everything else stays.
function powaUrlWithoutSession(href) {
  const u = new URL(href);
  POWA_URL_SESSION_KEYS.forEach(k => u.searchParams.delete(k));
  let hash = u.hash.replace(/^#/, '');
  if (hash) {
    const hp = new URLSearchParams(hash);
    if (POWA_URL_SESSION_KEYS.some(k => hp.has(k))) { POWA_URL_SESSION_KEYS.forEach(k => hp.delete(k)); hash = hp.toString(); }
  }
  const q = u.searchParams.toString();
  return u.pathname + (q ? '?' + q : '') + (hash ? '#' + hash : '');
}
function _powaUrlParams(loc) {
  const params = {};
  try { new URLSearchParams(String(loc.hash || '').replace(/^#/, '')).forEach((v, k) => { params[k] = v; }); } catch (e) {}
  try { new URLSearchParams(String(loc.search || '')).forEach((v, k) => { params[k] = v; }); } catch (e) {}
  return params;
}
function _powaSocialPending() { try { return sessionStorage.getItem(POWA_SOCIAL_PENDING_KEY); } catch (e) { return null; } }
// A refused session leaves the address before supabase-js (or social-auth.js) reads it.
(function refuseUrlSession() {
  try {
    const params = _powaUrlParams(location);
    const verdict = powaUrlSessionVerdict({ params, path: location.pathname, pending: _powaSocialPending(), now: Date.now() });
    // A reset session in the query string (not a real link: Supabase puts it in the hash, which routeRecoveryLink
    // moves) goes nowhere either: refused like any other.
    const stray = verdict === 'forward' && !/(^|[#&])type=recovery(&|$)/.test(location.hash);
    if (verdict !== 'refuse' && !stray) return;
    let signedIn = false;
    for (let i = 0; i < localStorage.length; i++) { if (/^sb-.*-auth-token$/.test(localStorage.key(i) || '')) { signedIn = true; break; } }
    console.warn('POWALIFTA: a session in this link was not used (only this tab\'s own Apple or Google sign-in, or a password-reset link, signs in from a link).');
    // An Apple / Google return this tab can't take (it started in another tab or window, or over an hour
    // ago), seen by nobody signed in: social-auth.js says the sign-in didn't finish instead of nothing.
    if (verdict === 'refuse' && !signedIn && (params.provider_token || !params.type)) window._powaSocialRefused = true;
    let clean = powaUrlWithoutSession(location.href);
    if (params.type === 'signup' && !signedIn && clean.indexOf('#') < 0) { clean += '#login'; window._powaEmailConfirmed = true; }
    history.replaceState(history.state, '', clean);
  } catch (e) {}
})();

// ---- Sign-up with email confirmation (security audit 2026-11-16 M1, scan blocker 1). Pure: test/signup-confirm.test.cjs.
// Where the confirmation email's link lands: the website's home page, which refuses the link's session (above),
// opens the log-in and says the email is confirmed. From the iPhone app (capacitor://) the website too, with
// ?from=app so it can offer to open the app (the link is opened from Mail, in Safari). Its address must be on
// Supabase's Redirect URLs list; one that isn't falls back to the Site URL, which says the same.
function powaSignupRedirect(loc) {
  loc = loc || {};
  const web = /^https?:$/.test(String(loc.protocol || '')) && loc.origin;
  return web ? loc.origin + '/index.html' : 'https://www.powalifta.com/index.html?from=app';
}
// The metadata a sign-up sends: the profile's fields plus what the first signed-in moment owes (the welcome email,
// and a coach's invite code when one was given). An invite code is six letters or digits, or nothing.
function powaSignupMeta(base, code) {
  const meta = Object.assign({}, base || {});
  meta.powa_welcome = meta.user_type === 'coach' ? 'coach' : 'athlete';
  const c = String(code || '').trim().toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(c)) meta.powa_invite = c;
  return meta;
}
// What a user's sign-up still owes, from their metadata: { welcome, invite, name } or null for nothing.
function powaSignupOwed(user) {
  const m = (user && user.user_metadata) || {};
  const welcome = m.powa_welcome === 'coach' || m.powa_welcome === 'athlete' ? m.powa_welcome : null;
  const c = String(m.powa_invite || '').toUpperCase();
  const invite = /^[A-Z0-9]{6}$/.test(c) ? c : null;
  if (!welcome && !invite) return null;
  return { welcome, invite, name: String(m.name || '') };
}
// An invite code that didn't link at sign-up (8 Dec 2026). claim_invite returns null for a wrong, used or own code
// (a raise would undo its rate limit); the plan-limit trigger and the rate limit raise; anything else is the network.
// Before this the failure was a console line, the code was erased and the lifter landed on a solo dashboard with
// nobody told. Now the code is kept on this device and the Coach tab opens with it filled in and the reason said.
// → 'used' | 'full' | 'rate' | 'offline'
function powaClaimReason(error) {
  if (!error) return 'used';
  const m = String((error && (error.message || error.code)) || error);
  if (/ATHLETE_LIMIT_REACHED|plan limit/i.test(m)) return 'full';
  if (/too many tries/i.test(m)) return 'rate';
  if (/invalid or already-used|not signed in|enter a code/i.test(m)) return 'used';
  return 'offline';
}
// What the lifter reads under the code on the Coach tab.
function powaClaimText(reason) {
  if (reason === 'full') return 'Your coach\'s plan is full right now. Ask them to make room, then tap Join.';
  if (reason === 'rate') return 'Too many tries. Wait a few minutes, then tap Join.';
  if (reason === 'offline') return 'We couldn\'t reach your coach just now. Tap Join to try again.';
  return 'That code didn\'t work: it may have been used already. Ask your coach for a new link, or check the code.';
}
const POWA_JOIN_KEY = 'powa-join-pending';
const POWA_JOIN_DAYS = 14;
function powaKeepJoinCode(code, reason) {
  try { localStorage.setItem(POWA_JOIN_KEY, JSON.stringify({ code: String(code || '').toUpperCase(), reason: reason || 'used', at: Date.now() })); } catch (e) {}
}
// The kept code, or null (none, malformed, or older than two weeks).
function powaJoinPending(now) {
  try {
    const v = JSON.parse(localStorage.getItem(POWA_JOIN_KEY) || 'null');
    if (!v || !/^[A-Z0-9]{6}$/.test(String(v.code || ''))) return null;
    if (!(Number(v.at) > 0) || (now || Date.now()) - Number(v.at) > POWA_JOIN_DAYS * 86400000) { powaClearJoinPending(); return null; }
    return { code: v.code, reason: v.reason || 'used', text: powaClaimText(v.reason) };
  } catch (e) { return null; }
}
function powaClearJoinPending() { try { localStorage.removeItem(POWA_JOIN_KEY); } catch (e) {} }

if (!window.supabase || !window.supabase.createClient) {
  console.error('Supabase JS not loaded. Make sure <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script> is included BEFORE db.js');
}
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    // Only the sign-ins above come from the address (powaUrlSessionVerdict). It must answer at once:
    // supabase-js 2.110 calls it without await, so a Promise would count as yes.
    detectSessionInUrl: (url, params) => {
      params = params || {};
      const v = powaUrlSessionVerdict({ params, path: url && url.pathname, pending: _powaSocialPending(), now: Date.now() });
      if (v === 'none') return !!(params.error || params.error_description || params.error_code);   // as before: a provider's error
      return v === 'adopt';
    }
  }
});
// Two-factor (sql/migration-mfa-aal2-2026-10-28.sql): supabase-js gives Realtime a new token only on SIGNED_IN /
// TOKEN_REFRESHED. After a code is entered (MFA_CHALLENGE_VERIFIED: at sign-in, at boot, or turning 2FA on) the
// socket would keep the aal1 token, on which the database sends a 2FA account nothing: hand it the aal2 one.
try {
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'MFA_CHALLENGE_VERIFIED' && s && s.access_token) {
      try { Promise.resolve(sb.realtime.setAuth(s.access_token)).catch(() => {}); } catch (e) {}
    }
  });
} catch (e) {}

// ============================================================
// MAPPERS — DB row (snake_case) ↔ JS object (camelCase)
// ============================================================
function mapDbProfileToCoach(r) {
  return {
    id: r.id, name: r.name, email: r.email, bio: r.bio || '',
    avatarUrl: r.avatar_url || null,
    countryCode: r.country_code || null,
    instagram: r.instagram || null,
    tiktok: r.tiktok || null,
    directoryListed: r.directory_listed === true,   // D30: Show me in Find a coach (false before the migration)
    referralCode: r.referral_code || null,
    referredByCode: r.referred_by_code || null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now()
  };
}
function mapDbProfileToAthlete(r) {
  return {
    id: r.id, name: r.name, email: r.email, coachId: r.coach_id,
    // The lifter's kg / lb (profiles.unit, migration-program-integrity-2026-10-22.sql), null until set.
    unit: r.unit === 'lb' ? 'lbs' : r.unit === 'kg' ? 'kg' : null,
    // Their name on the coach's Results cards (migration-results-optout-2026-10-31.sql), on until they turn it off.
    nameOnResults: r.name_on_results !== false,
    avatarUrl: r.avatar_url || null,
    countryCode: r.country_code || null,
    instagram: r.instagram || null,
    tiktok: r.tiktok || null,
    referralCode: r.referral_code || null,
    referredByCode: r.referred_by_code || null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now()
  };
}
function mapDbReferral(r) {
  return {
    id: r.id, referrerId: r.referrer_id, referredId: r.referred_id,
    referredName: r.referred_name || 'New lifter', status: r.status || 'joined',
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now()
  };
}
function mapDbRewardClaim(r) {
  return {
    id: r.id, userId: r.user_id, tierAt: r.tier_at,
    status: r.status || 'requested',
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now()
  };
}
// A row of the Feedback box (sql/migration-feedback-2026-11-03.sql): an idea or a problem, its details, the owner's status.
function mapDbFeedback(r) {
  return { id: r.id, userId: r.user_id || null, kind: r.kind === 'problem' ? 'problem' : 'idea', body: r.body || '',
    context: r.context && typeof r.context === 'object' && !Array.isArray(r.context) ? r.context : {},
    status: r.status || 'new', adminNote: r.admin_note || '', handledAt: r.handled_at || null, createdAt: r.created_at || null };
}
const _FB_COLS = 'id, user_id, kind, body, context, status, admin_note, handled_at, created_at';
function mapDbClientError(r) {
  return {
    id: r.id, kind: r.kind || 'error',
    msg: r.msg || '', stack: r.stack || null,
    url: r.url || null, ua: r.ua || null,
    src: r.src || null, line: r.line, col: r.col,
    ts: r.ts ? new Date(r.ts).getTime() : null,
    receivedAt: r.received_at ? new Date(r.received_at).getTime() : (r.ts ? new Date(r.ts).getTime() : Date.now())
  };
}
function mapDbEmailPrefs(r) {
  // Missing row = opted in (the digest job treats absence as default-true too).
  // The push_* columns arrive with migration-notification-prefs.sql; before that
  // migration runs they're simply absent → still default-true here (opted in),
  // and send-push falls back to sending. So reads are safe pre- or post-migration.
  return {
    userId: r ? r.user_id : null,
    weeklyDigest: r ? r.weekly_digest !== false : true,
    // Marketing is opt-in (2026-10-21): off unless the person switched it on.
    productEmails: r ? r.product_emails === true : false,
    unsubToken: r ? (r.unsub_token || null) : null,
    // Push notification categories (#30) — default on.
    pushMessages: r ? r.push_messages !== false : true,
    pushFormChecks: r ? r.push_form_checks !== false : true,
    pushProgram: r ? r.push_program !== false : true,
    // Coach alerts (migration-coach-alerts-2026-10-28.sql): a lifter's PR, Thursday's missed sessions
    // and the weekly summary. Absent before the migration = on, like the rest.
    pushAlerts: r ? r.push_alerts !== false : true,
    // When a coach's weekly report comes (migration-coach-report-schedule-2026-11-02.sql): Sunday evening or Monday
    // morning, the hour, their time zone. scheduleReady: false when the row came back without those columns (the
    // migration hasn't run: Settings shows the row as available soon); null with no row to tell.
    reportDay: r && r.report_day === 'mon' ? 'mon' : 'sun',
    reportHour: r && r.report_hour != null && isFinite(Number(r.report_hour)) ? Number(r.report_hour) : 18,
    tz: r && r.tz ? String(r.tz) : null,
    scheduleReady: r ? 'report_day' in r : null
  };
}
// ---------- CLUBS (migration-clubs.sql) ----------
function mapDbClub(r) {
  if (!r) return null;
  return {
    id: r.id, name: r.name, city: r.city || '', description: r.description || '',
    code: r.code, visibility: r.visibility || 'public', ownerId: r.owner_id,
    memberCount: r.member_count || 0, createdAt: r.created_at
  };
}
function mapDbClubMember(r) {
  const n = (v) => (v == null ? null : Number(v));   // keep null ≠ 0 (no stats ≠ zero stats)
  return {
    clubId: r.club_id, userId: r.user_id, role: r.role, displayName: r.display_name,
    sex: r.sex || null, bodyweightKg: n(r.bodyweight_kg),
    squatKg: n(r.squat_kg), benchKg: n(r.bench_kg), deadliftKg: n(r.deadlift_kg),
    totalKg: n(r.total_kg), dots: n(r.dots),
    weekStart: r.week_start || null, weekSessions: r.week_sessions || 0,
    weekTonnageKg: Number(r.week_tonnage_kg) || 0,
    instagram: r.instagram || null,
    tiktok: r.tiktok || null,
    // Fair boards (migration-boards-tiktok.sql); null on rows from before it.
    weekPoints: n(r.week_points), weekPrs: n(r.week_prs), weekHardSets: n(r.week_hard_sets),
    improvePct: n(r.improve_pct),
    seasonId: n(r.season_id), seasonPoints: n(r.season_points), prevSeasonPoints: n(r.prev_season_points),
    statsUpdatedAt: r.stats_updated_at || null, joinedAt: r.joined_at
  };
}
function mapJsClubStats(s) {
  return {
    display_name: String(s.displayName || 'Lifter').slice(0, 60),
    sex: s.sex === 'female' ? 'female' : (s.sex === 'male' ? 'male' : null),
    bodyweight_kg: s.bodyweightKg, squat_kg: s.squatKg, bench_kg: s.benchKg, deadlift_kg: s.deadliftKg,
    total_kg: s.totalKg, dots: s.dots,
    week_start: s.weekStart || null, week_sessions: s.weekSessions || 0, week_tonnage_kg: s.weekTonnageKg || 0,
    instagram: s.instagram || null,
    tiktok: s.tiktok || null,
    week_points: s.weekPoints == null ? null : Math.max(0, Math.min(1000, Math.round(s.weekPoints))),
    week_prs: s.weekPrs == null ? null : Math.max(0, Math.min(10, s.weekPrs)),
    week_hard_sets: s.weekHardSets == null ? null : Math.max(0, Math.min(500, s.weekHardSets)),
    improve_pct: s.improvePct == null ? null : Math.max(-100, Math.min(1000, s.improvePct)),
    season_id: s.seasonId == null ? null : Math.round(s.seasonId),
    season_points: s.seasonPoints == null ? null : Math.max(0, Math.min(10000, Math.round(s.seasonPoints))),
    prev_season_points: s.prevSeasonPoints == null ? null : Math.max(0, Math.min(10000, Math.round(s.prevSeasonPoints))),
    stats_updated_at: new Date().toISOString()
  };
}
// Which of `cols` a PostgREST error says is missing ("Could not find the 'tiktok'
// column of 'profiles' in the schema cache"), or null when it's some other error.
function _missingCol(error, cols) {
  const msg = String((error && (error.message || error.details || error.hint)) || '');
  const col = (cols || []).find(c => new RegExp("['\"\\s.]" + c + "['\"\\s]|column[^a-z]*" + c + "\\b", 'i').test(msg)) || null;
  if (col) _raWarn('missing column ' + col + ': ' + msg.slice(0, 160), null);   // TRUTH-28: a real gap now, said
  return col;
}
// A listing's App Store product id refused by the database (migration-apple-programs-2026-12-13.sql), in plain words;
// any other error as it came.
function _appleProductErr(error) {
  const msg = String((error && (error.message || error.details)) || '');
  if (/apple_product_id_key|duplicate key.*apple_product_id/i.test(msg)) return new Error('Another listing already uses that Apple product id.');
  if (/apple_product_id_check/i.test(msg)) return new Error('The Apple product id must look like com.powalifta.app.program.your-program (lower case).');
  if (/apple_product_id/i.test(msg) && /does not exist|Could not find/i.test(msg)) return new Error('Run sql/migration-apple-programs-2026-12-13.sql first, then save the Apple product id.');
  return error;
}
// A friendly Error from a PostgREST/RPC failure. Before the migration runs the
// tables/functions don't exist — say so plainly instead of leaking SQL.
function _clubErr(error, notReadyMsg) {
  const m = String((error && (error.message || error.details)) || '');
  if (/does not exist|could not find the function|schema cache|PGRST20[0-9]|42P01|42883/i.test(m + ' ' + (error && error.code))) {
    _raWarn('not ready: ' + m.slice(0, 160), null);   // TRUTH-28: reported, not only tolerated
    const e = new Error(notReadyMsg || 'Clubs aren\'t switched on yet.'); e.notReady = true; return e;
  }
  return new Error(m.replace(/^.*?:\s*/, '') || 'Something went wrong. Try again.');
}
// ---------- CLUBS v2 (migration-clubs-social.sql): requests + feed ----------
function mapDbBuddy(r) {
  return { id: r.id, clubId: r.club_id, requesterId: r.requester_id, addresseeId: r.addressee_id, status: r.status,
    createdAt: r.created_at, acceptedAt: r.accepted_at || null, lastNudgeBy: r.last_nudge_by || null, lastNudgeAt: r.last_nudge_at || null };
}
function mapDbClubRequest(r) {
  return { id: r.id, clubId: r.club_id, userId: r.user_id, displayName: r.display_name || 'Lifter',
    message: r.message || '', status: r.status || 'pending', createdAt: r.created_at };
}
function mapDbClubPost(r) {
  const n = (v) => (v == null ? null : Number(v));
  return {
    id: r.id, clubId: r.club_id, userId: r.user_id, displayName: r.display_name || 'Lifter',
    kind: r.kind || 'set', lift: r.lift || null, exercise: r.exercise || '',
    weightKg: n(r.weight_kg), reps: n(r.reps), rpe: n(r.rpe), e1rmKg: n(r.e1rm_kg),
    setsCount: n(r.sets_count), tonnageKg: n(r.tonnage_kg), caption: r.caption || '', createdAt: r.created_at
  };
}
const CLUB_POST_LIFTS = ['squat', 'bench', 'deadlift', 'push', 'pull', 'legs', 'cardio', 'other'];
function mapJsClubPost(p) {
  const r1 = (v) => (v == null || !isFinite(v) ? null : Math.round(Number(v) * 10) / 10);
  const int = (v) => (v == null || !isFinite(v) ? null : Math.round(Number(v)));
  return {
    club_id: p.clubId, user_id: p.userId,
    kind: ['set', 'pr', 'session', 'note'].includes(p.kind) ? p.kind : 'set',
    lift: CLUB_POST_LIFTS.includes(p.lift) ? p.lift : (p.lift ? 'other' : null),
    exercise: p.exercise ? String(p.exercise).slice(0, 60) : null,
    weight_kg: r1(p.weightKg), reps: int(p.reps), rpe: p.rpe >= 1 && p.rpe <= 10 ? r1(p.rpe) : null, e1rm_kg: r1(p.e1rmKg),
    sets_count: int(p.setsCount), tonnage_kg: int(p.tonnageKg),
    caption: p.caption ? String(p.caption).slice(0, 280) : null
  };
}

function mapDbLeaderboardEntry(r) {
  return {
    userId: r.user_id,
    displayName: r.display_name || 'Lifter',
    sex: r.sex || null,
    bodyweightKg: r.bodyweight_kg != null ? Number(r.bodyweight_kg) : null,
    totalKg: r.total_kg != null ? Number(r.total_kg) : 0,
    dots: r.dots != null ? Number(r.dots) : 0,
    basis: r.basis || 'gym',
    countryCode: r.country_code || null,
    updatedAt: r.updated_at ? new Date(r.updated_at).getTime() : Date.now()
  };
}
function mapJsLeaderboardEntry(e) {
  const row = {
    user_id: e.userId,
    display_name: e.displayName || 'Lifter',
    total_kg: e.totalKg,
    dots: e.dots,
    basis: e.basis || 'gym',
    updated_at: new Date().toISOString()
  };
  if (e.sex) row.sex = e.sex;
  if (e.bodyweightKg != null) row.bodyweight_kg = e.bodyweightKg;
  if (e.countryCode) row.country_code = e.countryCode;
  return row;
}
function mapDbCoachRequest(r) {
  return {
    id: r.id, athleteId: r.athlete_id, coachId: r.coach_id,
    athleteName: r.athlete_name || 'An athlete', note: r.note || '',
    status: r.status || 'pending',
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now()
  };
}
// Program JSON is written by a coach or a seller: a week's number must be a number before
// anything renders it (a string there reached innerHTML once).
function _cleanWeekNumbers(weeks) {
  return (Array.isArray(weeks) ? weeks : []).map((w, i) => {
    const n = Number(w && w.number);
    return Object.assign({}, w, { number: n > 0 && n < 1000 ? Math.round(n) : i + 1 });
  });
}
// programs.set_fields (migration-set-fields-2026-10-22.sql): which set fields a program's builder
// shows ({ on: ['tempo', …], cols: ['Bar', …] }). Until the column exists it's kept on this device
// (the values themselves live on the sets, in weeks, so nothing the lifter sees depends on it).
function _sfDefLocal(id, def) {
  const k = 'powa-setfields-' + id;
  try {
    if (def === undefined) { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; }
    if (def) localStorage.setItem(k, JSON.stringify(def)); else localStorage.removeItem(k);
  } catch (e) {}
  return null;
}
function _cleanSfDef(d) { return typeof cleanSetFieldsDef === 'function' ? cleanSetFieldsDef(d) : null; }
function mapDbProgram(r) {
  const p = _mapDbProgramRow(r);
  _rememberProgBase(p);
  return p;
}
// The row as a program, without making it this device's base (a live row is merged first: app.js liveFlush).
function _mapDbProgramRow(r) {
  const p = { id: r.id, athleteId: r.athlete_id, coachId: r.coach_id, name: r.name, weeks: _cleanWeekNumbers(r.weeks), maxes: r.maxes || null };
  if (r.rev != null) p.rev = Number(r.rev);   // migration-program-integrity-2026-10-22.sql
  // migration-meet-calendar-2026-10-22.sql: the block's first Monday and its meet (W-n labels).
  if (r.starts_on) p.startsOn = String(r.starts_on).slice(0, 10);
  if (r.meet_date) p.meetDate = String(r.meet_date).slice(0, 10);
  const sf = r.set_fields !== undefined ? _cleanSfDef(r.set_fields) : _cleanSfDef(_sfDefLocal(r.id));
  if (sf) p.setFields = sf;
  return p;
}
// programs.maxes arrives with migration-blocks-2026-10-22.sql; until then it's left out.
let _noProgramMaxes = false;
// programs.rev arrives with migration-program-integrity-2026-10-22.sql; until then saves are plain.
let _noProgramRev = false;
// programs.starts_on / meet_date arrive with migration-meet-calendar-2026-10-22.sql.
let _noProgramDates = false;
const _isoOrNull = (v) => { const d = String(v || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null; };
let _noSetFields = false;
function mapJsProgram(p) {
  const row = { id: p.id, athlete_id: p.athleteId, coach_id: p.coachId, name: p.name, weeks: p.weeks || [], updated_at: new Date().toISOString() };
  if (!_noProgramMaxes && p.maxes !== undefined) row.maxes = p.maxes && Object.keys(p.maxes).length ? p.maxes : null;
  if (!_noSetFields && p.setFields !== undefined) row.set_fields = _cleanSfDef(p.setFields);
  if (!_noProgramRev && typeof p.rev === 'number' && isFinite(p.rev)) row.rev = p.rev;
  if (!_noProgramDates) {
    if (p.startsOn !== undefined) row.starts_on = _isoOrNull(p.startsOn);
    if (p.meetDate !== undefined) row.meet_date = _isoOrNull(p.meetDate);
  }
  return row;
}
// SAFE SAVING: the last copy of each program this device read from or wrote to the server, the
// common ancestor a three-way merge needs (app.js mergeProgramVersions). A JSON string, so nothing
// edits it by accident.
const _progBase = {};
function _progSnap(p) { return JSON.stringify({ name: (p && p.name) || '', weeks: (p && p.weeks) || [], maxes: (p && p.maxes) || null }); }
// A block's dates (starts_on, meet_date) as this device last read or wrote them: the base the
// conflict merge needs so a calendar drag on another device isn't written back over.
const _progDatesBase = {};
// The rev each remembered copy is at: a copy older than the one remembered never replaces it (a slow
// save reply landing after a live row already brought a newer one in).
const _progBaseRev = {};
function _rememberProgBase(p, rev) {
  if (!p || !p.id) return;
  const r = typeof rev === 'number' ? rev : (typeof p.rev === 'number' ? p.rev : null);
  if (r != null && typeof _progBaseRev[p.id] === 'number' && r < _progBaseRev[p.id]) return;
  if (r != null) _progBaseRev[p.id] = r; else delete _progBaseRev[p.id];
  _progBase[p.id] = _progSnap(p);
  _progDatesBase[p.id] = { startsOn: _isoOrNull(p.startsOn), meetDate: _isoOrNull(p.meetDate) };
}
// Three-way, per date: mine when this device changed it since base, else theirs. A device that
// doesn't know its base keeps the server's (dates are moved through setProgramDates).
function _mergeProgDates(base, mine, theirs) {
  const out = {};
  ['startsOn', 'meetDate'].forEach(k => {
    if (mine[k] === undefined) return;
    const t = _isoOrNull(theirs && theirs[k]), m = _isoOrNull(mine[k]);
    out[k] = base && k in base && _isoOrNull(base[k]) !== m ? m : t;
  });
  return out;
}
function _isRevConflict(error) {
  return !!error && (error.code === 'PT409' || /powa_rev_conflict/.test(String(error.message || '') + ' ' + String(error.details || '')));
}
// weeks is null until the block is opened (getProgramBlockWeeks): the list carries stats only.
function mapDbBlock(r) {
  return { id: r.id, athleteId: r.athlete_id, coachId: r.coach_id, name: r.name || 'Block', weeks: r.weeks ? _cleanWeekNumbers(r.weeks) : null, maxes: r.maxes || null,
    stats: r.stats || null, startedOn: r.started_on, endedOn: r.ended_on, createdAt: r.created_at };
}
const _BLOCK_COLS = 'id, athlete_id, coach_id, name, maxes, stats, started_on, ended_on, created_at';
// Coach-private notes (migration-coach-notes-2026-10-22.sql): only the coach who wrote one reads it.
function mapDbCoachNote(r) {
  return { id: r.id, coachId: r.coach_id, athleteId: r.athlete_id, body: r.body || '', createdAt: r.created_at, updatedAt: r.updated_at || r.created_at };
}
const _COACH_NOTE_COLS = 'id, coach_id, athlete_id, body, created_at, updated_at';
// Clients + payments (migration-clients-2026-10-27.sql): the coach's own record of a lifter's package
// and of the payments they took elsewhere (no money moves through the app). Coach-only: the athlete
// never reads either table. The lists mirror the tables' check constraints (clients.js has them too).
const _CLIENT_CADENCES = ['weekly', 'fortnightly', '4-weekly', 'monthly', 'quarterly', 'yearly', 'one-off'];
const _CLIENT_METHODS = ['bank', 'card', 'paypal', 'cash', 'other'];
function _clStr(v, max) { const t = String(v == null ? '' : v).trim(); return t ? t.slice(0, max) : null; }
function _clCur(c) { const t = String(c || '').trim().toUpperCase(); return /^[A-Z]{3}$/.test(t) ? t : 'USD'; }
function mapDbClientBilling(r) {
  return { id: r.id, coachId: r.coach_id, athleteId: r.athlete_id, package: r.package || 'Online coaching',
    amountCents: Number(r.amount_cents) || 0, currency: r.currency || 'USD', cadence: r.cadence || 'monthly',
    nextDue: r.next_due || null, dueDay: r.due_day == null ? null : Number(r.due_day), status: r.status || 'active',
    startedOn: r.started_on || null, phone: r.phone || null, timezone: r.timezone || null, note: r.note || null,
    createdAt: r.created_at || null, updatedAt: r.updated_at || r.created_at || null };
}
// Only the fields the caller gave go to the server (undefined = not given, null = clear it), so a
// partial save (just nextDue, say) never resets the package to the defaults; a new row takes the
// table's defaults for the rest.
function mapJsClientBilling(b) {
  const row = { coach_id: b.coachId, athlete_id: b.athleteId };
  const has = (k) => b[k] !== undefined;
  if (has('package')) row.package = _clStr(b.package, 80) || 'Online coaching';
  if (has('amountCents')) row.amount_cents = Math.max(0, Math.min(100000000, Math.round(Number(b.amountCents) || 0)));
  if (has('currency')) row.currency = _clCur(b.currency);
  if (has('cadence')) row.cadence = _CLIENT_CADENCES.includes(b.cadence) ? b.cadence : 'monthly';
  if (has('nextDue')) row.next_due = _isoOrNull(b.nextDue);
  if (has('dueDay')) { const d = Math.round(Number(b.dueDay)); row.due_day = d >= 1 && d <= 31 ? d : null; }
  if (has('status')) row.status = b.status === 'paused' || b.status === 'ended' ? b.status : 'active';
  if (has('startedOn')) row.started_on = _isoOrNull(b.startedOn);
  if (has('phone')) row.phone = _clStr(b.phone, 40);
  if (has('timezone')) row.timezone = _clStr(b.timezone, 64);
  if (has('note')) row.note = _clStr(b.note, 500);
  return row;
}
const _CLIENT_BILLING_DEFAULTS = { package: 'Online coaching', amountCents: 0, currency: 'USD', cadence: 'monthly', nextDue: null, dueDay: null,
  status: 'active', startedOn: null, phone: null, timezone: null, note: null };
const _CLIENT_BILLING_COLS = 'id, coach_id, athlete_id, package, amount_cents, currency, cadence, next_due, due_day, status, started_on, phone, timezone, note, created_at, updated_at';
function mapDbClientPayment(r) {
  return { id: r.id, coachId: r.coach_id, athleteId: r.athlete_id, amountCents: Number(r.amount_cents) || 0, currency: r.currency || 'USD',
    paidOn: r.paid_on || null, method: r.method || null, period: r.period || null, note: r.note || null, createdAt: r.created_at || null };
}
function mapJsClientPayment(p) {
  return { coach_id: p.coachId, athlete_id: p.athleteId, amount_cents: Math.max(1, Math.min(100000000, Math.round(Number(p.amountCents) || 0))),
    currency: _clCur(p.currency), paid_on: _isoOrNull(p.paidOn), method: _CLIENT_METHODS.includes(p.method) ? p.method : null,
    period: _clStr(p.period, 40), note: _clStr(p.note, 200) };
}
const _CLIENT_PAYMENT_COLS = 'id, coach_id, athlete_id, amount_cents, currency, paid_on, method, period, note, created_at';
// The intake (migration-intake-2026-10-27.sql): the lifter's answers, which their current coach reads.
// answers is one object (the questionnaire's shape lives in clients.js); coach_id is set by the server.
function mapDbIntake(r) {
  return { athleteId: r.athlete_id, coachId: r.coach_id || null,
    answers: r.answers && typeof r.answers === 'object' && !Array.isArray(r.answers) ? r.answers : {},
    submittedAt: r.submitted_at || null, updatedAt: r.updated_at || null };
}
const _INTAKE_COLS = 'athlete_id, coach_id, answers, submitted_at, updated_at';
// Busy weeks (migration-schedule-requests-2026-10-28.sql): the days a lifter can train this week and the
// plan for them (busy-week.js); their coach approves or declines. days: 'Mon'…'Sun'; coach_id is the server's.
function mapDbScheduleRequest(r) {
  return { id: r.id, athleteId: r.athlete_id, coachId: r.coach_id || null, weekStart: String(r.week_start || '').slice(0, 10),
    days: Array.isArray(r.days) ? r.days.map(String) : [], proposal: r.proposal && typeof r.proposal === 'object' && !Array.isArray(r.proposal) ? r.proposal : {},
    status: r.status || 'pending', note: r.note || null, createdAt: r.created_at || null, decidedAt: r.decided_at || null };
}
const _SR_COLS = 'id, athlete_id, coach_id, week_start, days, proposal, status, note, created_at, decided_at';
// An application from a coach's profile (migration-coach-applications-2026-10-30.sql): loads and bodyweight in kg, the
// rest as typed. The coach reads only confirmed ones (RLS), so confirmedAt is when the applicant opened their link.
function mapDbApplication(r) {
  const n = (v) => (v == null ? null : Number(v));
  return { id: r.id, coachId: r.coach_id, name: r.name || '', email: r.email || '', trainingYears: r.training_years == null ? null : Number(r.training_years),
    squat: n(r.squat_kg), bench: n(r.bench_kg), deadlift: n(r.deadlift_kg), bodyweight: n(r.bodyweight_kg), nextMeet: r.next_meet || null,
    goals: r.goals || '', note: r.note || '',
    status: r.status || 'new', inviteCode: r.invite_code || null, createdAt: r.confirmed_at || r.created_at || null, decidedAt: r.decided_at || null };
}
const _APP_COLS = 'id, coach_id, name, email, training_years, squat_kg, bench_kg, deadlift_kg, bodyweight_kg, next_meet, goals, note, status, invite_code, created_at, confirmed_at, decided_at';
// The apply-to-coach edge function's answer, whatever its status: { status, body } (body: its JSON, or null). A
// function that isn't deployed is a 404; no connection throws (FunctionsFetchError) and is { status: 0 }.
async function _applyFn(body, timeoutMs) {
  const call = (async () => {
    const { data, error } = await sb.functions.invoke('apply-to-coach', { body });
    if (!error) return { status: 200, body: data || null };
    let status = 0, j = null;
    try {
      if (error.context && typeof error.context.clone === 'function') { status = error.context.status || 0; j = await error.context.clone().json(); }
    } catch (_) { /* not JSON */ }
    return { status, body: j, error };
  })();
  if (!timeoutMs) return call;
  return Promise.race([call, new Promise((r) => setTimeout(() => r({ status: 0, body: null, timedOut: true }), timeoutMs))]);
}
const _SR_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// Last week's Monday on this device's calendar: requests from then on are the ones that matter.
function _srWeekAgo() {
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function mapDbTemplate(r) {
  return { id: r.id, coachId: r.coach_id, name: r.name, createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(), payload: r.payload };
}
function mapJsTemplate(t) {
  return { id: t.id, coach_id: t.coachId, name: t.name, payload: t.payload };
}
function mapDbLog(r) {
  const l = { id: r.id, athleteId: r.athlete_id, lift: r.lift, variant: r.variant || '', exerciseName: r.exercise_name || '',
    weight: Number(r.weight), reps: Number(r.reps), rpe: Number(r.rpe), e1rm: Number(r.e1rm), e1rmComp: Number(r.e1rm_comp),
    note: r.note || '', date: r.date };
  if (Array.isArray(r.gear) && r.gear.length) l.gear = r.gear;   // raw / equipped tags (unused by the app yet)
  // Today's estimate from what was logged (app.js e1rmOfLog, the tighter rules of 20 Nov); the stored one is kept
  // as l.e1rmStored. A set saved with no RPE (rpe 0) has no estimate.
  try { if (typeof e1rmOfLog === 'function') e1rmOfLog(l); } catch (e) {}
  return l;
}
function mapJsLog(l) {
  const row = { id: l.id, athlete_id: l.athleteId, lift: l.lift, variant: l.variant || null, exercise_name: l.exerciseName || null,
    weight: l.weight, reps: l.reps, rpe: l.rpe, e1rm: l.e1rm, e1rm_comp: l.e1rmComp,
    note: l.note || null, date: l.date };
  // workout_logs.gear (migration-program-integrity-2026-10-22.sql): only sent when a set carries tags.
  if (Array.isArray(l.gear) && l.gear.length) row.gear = l.gear.slice(0, 6);
  return row;
}
// PAIN FLAGS: what hurt, where, how much; the coach's resolution beside it.
function mapDbPainReport(r) {
  return { id: r.id, athleteId: r.athlete_id, coachId: r.coach_id || null, day: r.day, bodyPart: r.body_part, side: r.side || null,
    severity: Number(r.severity), phase: r.phase || null, lift: r.lift || null, setRef: (r.set_ref && typeof r.set_ref === 'object') ? r.set_ref : null,
    note: r.note || '', createdAt: r.created_at, resolvedAt: r.resolved_at || null, resolvedBy: r.resolved_by || null, coachNote: r.coach_note || '' };
}
function mapJsPainReport(p) {
  const sev = Math.max(0, Math.min(10, Math.round(Number(p.severity) || 0)));
  return { id: p.id, athlete_id: p.athleteId, day: p.day || null, body_part: p.bodyPart, side: p.side || null, severity: sev,
    phase: p.phase || null, lift: p.lift ? String(p.lift).slice(0, 40) : null, set_ref: p.setRef || null, note: p.note ? String(p.note).slice(0, 500) : null };
}
function mapDbBw(r) { return { id: r.id, athleteId: r.athlete_id, date: r.date, weight: Number(r.weight) }; }
function mapJsBw(b) { return { id: b.id, athlete_id: b.athleteId, date: b.date, weight: b.weight }; }

// MEETS — a finished competition result. Best successful lift per discipline
// is stored in kg (internal unit); null = bombed / not contested (so the total
// must sum only the non-null lifts, never coerce null → 0).
function mapDbMeet(r) {
  const n = (v) => (v == null ? null : Number(v));
  return {
    id: r.id, athleteId: r.athlete_id,
    name: r.name || 'Meet', date: r.meet_date,
    federation: r.federation || '', weightClass: r.weight_class || '',
    bodyweight: n(r.bodyweight_kg),
    squat: n(r.squat_kg), bench: n(r.bench_kg), deadlift: n(r.deadlift_kg),
    notes: r.notes || '', createdAt: r.created_at,
    // migration-meet-calendar-2026-10-22.sql (before it: no status; app.js isPlannedMeet reads a
    // future meet with no lifts as planned).
    status: r.status || null, planned: r.status === 'planned',
    division: r.division || '', weighIn: r.weigh_in || null, weighInAt: r.weigh_in_at || null,
    // MEET DAY hook: the coach's attempt plan (migration-meet-day-2026-10-22.sql); never sent by saveMeet.
    attemptPlan: (r.attempt_plan && typeof r.attempt_plan === 'object') ? r.attempt_plan : null
  };
}
let _noMeetPlanCols = false;
const _dbUuid = () => (typeof uid === 'function' ? uid() : crypto.randomUUID());
function mapJsMeet(m) {
  const n = (v) => (v == null || v === '' ? null : Number(v));
  const out = {
    athlete_id: m.athleteId,
    name: m.name || 'Meet', meet_date: m.date,
    federation: m.federation || '', weight_class: m.weightClass || '',
    bodyweight_kg: n(m.bodyweight),
    squat_kg: n(m.squat), bench_kg: n(m.bench), deadlift_kg: n(m.deadlift),
    notes: m.notes || ''
  };
  const planned = m.status === 'planned' || m.planned === true;
  if (planned) { out.squat_kg = null; out.bench_kg = null; out.deadlift_kg = null; }   // a plan is never a result
  if (!_noMeetPlanCols) {
    out.status = planned ? 'planned' : 'done';
    out.division = String(m.division || '').slice(0, 80);
    out.weigh_in = m.weighIn === '2h' || m.weighIn === '24h' ? m.weighIn : null;
    out.weigh_in_at = m.weighInAt || null;
  }
  if (m.id) out.id = m.id;   // present → upsert on PK; absent → DB generates
  return out;
}
function mapDbNote(r) {
  return {
    id: r.id, athleteId: r.athlete_id, weekId: r.week_id, dayId: r.day_id,
    note: r.note, date: r.date,
    coachComment: r.coach_comment || null,
    coachCommentAt: r.coach_comment_at || null,
    coachId: r.coach_id || null
  };
}
function mapJsNote(n) {
  const out = { id: n.id, athlete_id: n.athleteId, week_id: n.weekId, day_id: n.dayId, note: n.note, date: n.date };
  if (n.coachComment !== undefined) out.coach_comment = n.coachComment;
  if (n.coachCommentAt !== undefined) out.coach_comment_at = n.coachCommentAt;
  if (n.coachId !== undefined) out.coach_id = n.coachId;
  return out;
}
// Marketplace program — db ↔ js shape
// Every column but program_payload (sql/migration-security-2026-10-20.sql revokes it from
// the public role; buyers, the owner and admins read it through get_marketplace_payload).
const MP_COLS = 'category, coach_id, created_at, description, id, ls_checkout_url, ls_product_id, ls_variant_id, price_cents, reference_1rms, sold_count, status, tier, title, updated_at, week_count';
// A program's contents: through the RPC once the security migration has run; until then
// (PGRST202, no such function) the column is still readable directly, so read it that way.
async function _marketplacePayload(id) {
  const { data, error } = await sb.rpc('get_marketplace_payload', { p_id: id });
  if (!error) return data || null;
  if (error.code !== 'PGRST202') throw error;
  const { data: rows, error: e2 } = await sb.from('marketplace_programs').select('program_payload').eq('id', id).limit(1);
  if (e2) throw e2;
  return rows && rows[0] ? rows[0].program_payload : null;
}
function mapDbMarketplaceProgram(r) {
  return {
    id: r.id,
    coachId: r.coach_id,
    title: r.title,
    description: r.description || '',
    tier: r.tier,
    category: r.category || null,
    priceCents: r.price_cents,
    weekCount: r.week_count || 0,
    status: r.status,
    lsProductId: r.ls_product_id || null,
    lsVariantId: r.ls_variant_id || null,
    lsCheckoutUrl: r.ls_checkout_url || null,
    // The admin's checkout check (migration-marketplace-checkout-check-2026-12-09.sql; admin reads only): null = not checked.
    lsTestMode: r.ls_test_mode == null ? null : !!r.ls_test_mode,
    lsPriceCents: r.ls_price_cents == null ? null : Number(r.ls_price_cents),
    programPayload: r.program_payload,
    // Train like (migration-train-like-2026-12-10.sql): who sells it and under whose name. Before that file runs the
    // columns are not read and every listing is a coach's, as before. lifterSharePct is the admin's only (never public).
    seller: r.seller === 'platform' ? 'platform' : 'coach',
    featuredLifterId: r.featured_lifter_id || null,
    lifterSharePct: r.lifter_share_pct == null ? null : Number(r.lifter_share_pct),
    // The App Store product that sells it in the iPhone app (migration-apple-programs-2026-12-13.sql); null = not in the app.
    appleProductId: r.apple_product_id || null,
    reference1RMs: r.reference_1rms || null,
    soldCount: r.sold_count || 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}
function mapJsMarketplaceProgram(m) {
  const out = {
    id: m.id, coach_id: m.coachId,
    title: m.title, description: m.description || null,
    tier: m.tier, price_cents: m.priceCents,
    week_count: m.weekCount || 0,
    status: m.status || 'pending_review',
    program_payload: m.programPayload,
    reference_1rms: m.reference1RMs || null,
    updated_at: new Date().toISOString()
  };
  // Only send `category` when set — keeps inserts working before the
  // taxonomy migration has been applied (missing column → key absent).
  if (m.category) out.category = m.category;
  return out;
}
function mapDbSale(r) {
  return {
    id: r.id,
    marketplaceProgramId: r.marketplace_program_id,
    buyerId: r.buyer_id,
    coachId: r.coach_id,
    amountCents: r.amount_cents,
    // REV-S02: only the admin's read (admin_sales) carries the fee; a coach's own sales work it out (amount - payout).
    platformFeeCents: r.platform_fee_cents != null ? r.platform_fee_cents : Math.max(0, (Number(r.amount_cents) || 0) - (Number(r.coach_payout_cents) || 0) - (Number(r.lifter_payout_cents) || 0) - (Number(r.store_fee_cents) || 0)),
    coachPayoutCents: r.coach_payout_cents,
    payoutStatus: r.payout_status,
    paidAt: r.paid_at,
    lsOrderId: r.ls_order_id,
    lsEventId: r.ls_event_id,
    // Train like: a platform sale pays the featured lifter (lifterPayoutCents) and no coach.
    seller: r.seller === 'platform' ? 'platform' : 'coach',
    featuredLifterId: r.featured_lifter_id || null,
    lifterPayoutCents: Number(r.lifter_payout_cents) || 0,
    // REV-S07: a tester's test-mode order (no payout owed, not a sale); REV-S08: refunded (after a payout if paidAt).
    testMode: r.test_mode === true,
    refundedAt: r.refunded_at || null,
    // Who sold it (migration-apple-programs-2026-12-13.sql): 'lemonsqueezy' | 'apple' | 'manual'. Before that file
    // runs a sale is a web one unless the manual delivery marked it. storeFeeCents = Apple's cut (bps on the row).
    provider: r.provider || (/^manual-/.test(String(r.ls_event_id || '')) ? 'manual' : 'lemonsqueezy'),
    storeFeeBps: Number(r.store_fee_bps) || 0,
    storeFeeCents: Number(r.store_fee_cents) || 0,
    appleTransactionId: r.apple_transaction_id || null,
    appleEnvironment: r.apple_environment || null,
    createdAt: r.created_at
  };
}
// REV-S02 (review 10 Dec): the columns a signed-in user may read of program_sales (a receipt, a coach's earnings);
// never lifter_payout_cents or platform_fee_cents. test_mode / refunded_at come with migration-review-fixes; before it
// runs the read goes again without them (_salesRead).
const SALE_COLS = 'id, marketplace_program_id, buyer_id, coach_id, amount_cents, coach_payout_cents, payout_status, paid_at, ls_order_id, created_at';
const SALE_COLS_NEW = ', seller, featured_lifter_id, test_mode, refunded_at';
// migration-apple-programs-2026-12-13.sql: who sold it and Apple's cut (granted to signed-in readers). Asked for first;
// without that file the read goes again without them, then (before review-fixes) without SALE_COLS_NEW too.
const SALE_COLS_APPLE = ', provider, store_fee_bps, store_fee_cents';
let _noSaleNewCols = false, _noSaleAppleCols = false;
async function _salesRead(name, build) {
  for (let i = 0; i < 3; i++) {
    const cols = SALE_COLS + (_noSaleNewCols ? '' : SALE_COLS_NEW) + (_noSaleNewCols || _noSaleAppleCols ? '' : SALE_COLS_APPLE);
    const res = await _readAll(name, (countOpt) => build(cols, countOpt), { order: [['created_at', false]], count: false });
    if (res.error && !_noSaleAppleCols && !_noSaleNewCols && _missingCol(res.error, ['provider', 'store_fee_bps', 'store_fee_cents'])) { _noSaleAppleCols = true; continue; }
    if (res.error && !_noSaleNewCols && _missingCol(res.error, ['seller', 'featured_lifter_id', 'test_mode', 'refunded_at'])) { _noSaleNewCols = true; continue; }
    return res;
  }
  return { rows: [], error: null };
}

// Featured lifter ("Train like", migration-train-like-2026-12-10.sql). The agreement and share fields come only
// from the admin's read (admin_featured_lifters); the public read never has them.
const FL_PUBLIC_COLS = 'id, slug, name, photo_path, headline, bio, best_squat, best_bench, best_deadlift, best_total, bests_unit, social_url, is_published, created_at, updated_at';
function mapDbFeaturedLifter(r) {
  const n = (v) => (v == null || v === '' ? null : Number(v));
  return {
    id: r.id, slug: r.slug, name: r.name || '', photoPath: r.photo_path || null,
    headline: r.headline || '', bio: r.bio || '',
    bests: { squat: n(r.best_squat), bench: n(r.best_bench), deadlift: n(r.best_deadlift), total: n(r.best_total), unit: r.bests_unit === 'lb' ? 'lb' : 'kg' },
    socialUrl: r.social_url || null, isPublished: !!r.is_published,
    agreementOnFile: r.agreement_on_file == null ? null : !!r.agreement_on_file,
    agreementDate: r.agreement_date || null, agreementNote: r.agreement_note || '',
    sharePct: r.share_pct == null ? null : Number(r.share_pct),
    createdAt: r.created_at, updatedAt: r.updated_at
  };
}
function mapJsFeaturedLifter(l) {
  const n = (v) => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));
  const b = l.bests || {};
  return {
    slug: l.slug, name: l.name, photo_path: l.photoPath || null, headline: l.headline || null, bio: l.bio || null,
    best_squat: n(b.squat), best_bench: n(b.bench), best_deadlift: n(b.deadlift), best_total: n(b.total), bests_unit: b.unit === 'lb' ? 'lb' : 'kg',
    social_url: l.socialUrl || null, is_published: !!l.isPublished,
    agreement_on_file: !!l.agreementOnFile, agreement_date: l.agreementDate || null, agreement_note: l.agreementNote || null,
    share_pct: n(l.sharePct), updated_at: new Date().toISOString()
  };
}
// The shop's reads ask for seller / featured_lifter_id too. Before the Train like file runs those columns are missing
// (or not granted: 42501), so the read is asked again without them, once per page, and the shop is exactly as before.
let _tlCols = null;
// Quiet on purpose (no _missingCol / _isNotReady report): until the Train like file runs this is expected on every
// shop visit, and TRUTH-28's report would fill client_errors with it.
function _tlColsMissing(error) {
  if (!error) return false;
  const m = String(error.message || error.details || '') + ' ' + error.code;
  return error.code === '42501' || /permission denied|42703|PGRST204/i.test(m) || /(seller|featured_lifter_id)/.test(m);
}
const _tlNotReady = (error) => !!error && /does not exist|could not find|schema cache|PGRST20[0-9]|42P01|42883|404/i.test(String(error.message || error.details || '') + ' ' + error.code + ' ' + (error.status || ''));
let _tlProbe = null;
async function _mpSelect(build) {
  // Known missing in this tab in the last 10 minutes: don't ask with them again (one failed read per visit at most).
  if (_tlCols === null) { try { const t = Number(sessionStorage.getItem('powa-tl-cols-missing')); if (t && Date.now() - t < 600000) _tlCols = false; } catch (e) { /* none */ } }
  // WALK2-N2: the shop starts three reads at once. Only the first asks with the new columns; the others wait for its
  // answer (they each asked, so each load made 3 failed requests before the migration).
  if (_tlCols === null && _tlProbe) { try { await _tlProbe; } catch (e) { /* none */ } }
  if (_tlCols !== false) {
    let settle = null;
    if (_tlCols === null) _tlProbe = new Promise((r) => { settle = r; });
    try {
      const res = await build(MP_COLS + ', seller, featured_lifter_id');
      if (!res.error) { _tlCols = true; return res; }
      if (!_tlColsMissing(res.error)) return res;
      _tlCols = false;
      try { sessionStorage.setItem('powa-tl-cols-missing', String(Date.now())); } catch (e) { /* none */ }
    } finally { if (settle) { settle(); _tlProbe = null; } }
  }
  return build(MP_COLS);
}
// WALK2-N2: the featured_lifters table, known missing in this tab (10 minutes, like the columns above): not asked again.
function _flKnownMissing() { try { const t = Number(sessionStorage.getItem('powa-fl-missing')); return !!t && Date.now() - t < 600000; } catch (e) { return false; } }
const _tlUuid = () => (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8); return v.toString(16); });

function mapDbReview(r) {
  return {
    id: r.id,
    marketplaceProgramId: r.marketplace_program_id,
    coachId: r.coach_id,
    buyerId: r.buyer_id,
    buyerName: r.buyer_name || 'Verified buyer',
    rating: r.rating,
    body: r.body || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}

function mapDbMessage(r) {
  return {
    id: r.id,
    coachId: r.coach_id,
    athleteId: r.athlete_id,
    senderId: r.sender_id,
    body: r.body || '',
    meta: (r.meta && typeof r.meta === 'object') ? r.meta : null,
    createdAt: r.created_at,
    readAt: r.read_at || null
  };
}
function mapDbReaction(r) {
  return { messageId: r.message_id || null, postId: r.post_id || null, userId: r.user_id, reaction: r.reaction || null,
    coachId: r.coach_id || null, athleteId: r.athlete_id || null, clubId: r.club_id || null, updatedAt: r.updated_at };
}
// Every migration these fallbacks wait for is in production (audit 9 Dec, TRUTH-28): when one fires now it is a real
// gap (a dropped column, a renamed function, a bug), so it is reported to client_errors as well as tolerated.
// programs.athlete_id is unique: an insert for a lifter who already has a program (WALK2-F1).
const _isSlotTaken = (error) => !!error && (String(error.code) === '23505' || /duplicate key/i.test(String(error.message || ''))) &&
  /programs_athlete_id_key|athlete_id/i.test(String(error.message || '') + ' ' + String(error.details || ''));
// A request that never reached the server (no network, a dropped connection): supabase-js answers it as an error.
const _isOfflineErr = (error) => (typeof navigator !== 'undefined' && navigator.onLine === false) ||
  /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String((error && (error.message || error.details)) || ''));
const _isNotReady = (error) => {
  const s = String((error && (error.message || error.details)) || '') + ' ' + (error && error.code);
  const hit = /does not exist|could not find|schema cache|PGRST20[0-9]|42P01|42703|42883/i.test(s);
  if (hit) _raWarn('not ready: ' + s.slice(0, 160), null);
  return hit;
};

function mapDbFormCheck(r) {
  return {
    id: r.id,
    athleteId: r.athlete_id,
    coachId: r.coach_id,
    storagePath: r.storage_path,
    lift: r.lift || '',
    note: r.note || '',
    coachReply: r.coach_reply || null,
    coachReplyAt: r.coach_reply_at || null,
    createdAt: r.created_at
  };
}

function mapDbCheckinQuestion(r) {
  return { id: r.id, coachId: r.coach_id, prompt: r.prompt || '', kind: r.kind, choices: r.choices || null,
    cadence: r.cadence || 'weekly', athleteIds: r.athlete_ids || null, position: r.position || 0, active: r.active !== false,
    createdAt: r.created_at };
}
function mapJsCheckinQuestion(q) {
  return { coach_id: q.coachId, prompt: String(q.prompt || '').trim().slice(0, 140), kind: q.kind,
    choices: q.kind === 'choice' ? (q.choices || []).map(c => String(c).trim().slice(0, 40)).filter(Boolean).slice(0, 6) : null,
    cadence: q.cadence === 'daily' ? 'daily' : 'weekly', athlete_ids: q.athleteIds && q.athleteIds.length ? q.athleteIds : null,
    position: Number(q.position) || 0, active: q.active !== false };
}
function mapDbCheckinAnswer(r) {
  return { id: r.id, questionId: r.question_id, athleteId: r.athlete_id, coachId: r.coach_id, period: r.period,
    num: r.value_num == null ? null : Number(r.value_num), text: r.value_text, updatedAt: r.updated_at };
}
function mapJsCheckinAnswer(a) {
  return { question_id: a.questionId, athlete_id: a.athleteId, coach_id: a.coachId, period: a.period,
    value_num: a.num == null || a.num === '' ? null : Number(a.num), value_text: a.text == null || a.text === '' ? null : String(a.text).slice(0, 500) };
}
function mapDbCheckin(r) {
  return {
    id: r.id, athleteId: r.athlete_id, weekStart: r.week_start,
    sleep: r.sleep, soreness: r.soreness, stress: r.stress, feel: r.feel,
    note: r.note || '', createdAt: r.created_at
  };
}
function mapJsCheckin(c) {
  return {
    athlete_id: c.athleteId, week_start: c.weekStart,
    sleep: c.sleep, soreness: c.soreness, stress: c.stress, feel: c.feel,
    note: c.note || null
  };
}
function mapDbGoals(r) {
  return { id: r.athlete_id, athleteId: r.athlete_id,
    squat: r.squat || null, bench: r.bench || null, deadlift: r.deadlift || null, total: r.total || null,
    bodyweight: r.bodyweight || null, bwDirection: r.bw_direction || 'maintain',
    // The cut (migration-readiness-cut-2026-10-22.sql); absent before it runs.
    kcalTarget: r.kcal_target != null ? Number(r.kcal_target) : null, proteinTarget: r.protein_g_target != null ? Number(r.protein_g_target) : null,
    cutBy: r.cut_by || null, targetClass: r.target_class != null ? Number(r.target_class) : null };
}
const GOAL_CUT_COLS = ['kcal_target', 'protein_g_target', 'cut_by', 'target_class'];
function mapJsGoals(g) {
  const row = { athlete_id: g.athleteId, squat: g.squat, bench: g.bench, deadlift: g.deadlift, total: g.total,
    bodyweight: g.bodyweight, bw_direction: g.bwDirection || 'maintain', updated_at: new Date().toISOString() };
  if (g.kcalTarget !== undefined) row.kcal_target = g.kcalTarget || null;
  if (g.proteinTarget !== undefined) row.protein_g_target = g.proteinTarget || null;
  if (g.cutBy !== undefined) row.cut_by = g.cutBy || null;
  if (g.targetClass !== undefined) row.target_class = g.targetClass || null;
  return row;
}
function mapDbRest(r) { return { id: r.id, athleteId: r.athlete_id, date: r.date, note: r.note || '' }; }
function mapJsRest(r) { return { id: r.id, athlete_id: r.athleteId, date: r.date, note: r.note || null }; }
// An invited lifter's program (invite_programs), as the builder's program: its lifter id is 'invite:CODE'.
let _inviteDraftsReady = false;
function mapDbInviteDraft(r) {
  const aid = 'invite:' + String(r.code || '').toUpperCase();
  const p = { id: aid, athleteId: aid, coachId: r.coach_id, name: r.name || 'Program', weeks: _cleanWeekNumbers(r.weeks), maxes: r.maxes || null,
    inviteCode: r.code, pendingName: r.lifter_name || '' };
  const sf = _cleanSfDef(r.set_fields);
  if (sf) p.setFields = sf;
  return p;
}
function mapDbInvite(r) { return { code: r.code, coachId: r.coach_id, email: r.email, used: r.used, createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now() }; }
function mapJsInvite(i) { return { code: i.code, coach_id: i.coachId, email: i.email, used: !!i.used }; }

// ============================================================
// PAGED READS (2026-10-28)
// PostgREST hands back at most 1,000 rows a read (the project's max-rows), however big .limit() is.
// Every read that can pass that goes through _readAll: a stable order (the columns asked for, then a
// tiebreak), .range() pages, and, when the first page comes back full, the exact count it asked for
// plans the rest, which go out together (6 at a time across every read). A failed page is tried twice
// more. Past the ceiling the read stops and says so (the console and error-log.js), never silently.
// A row written or deleted while the pages are read moves every row after it one place, across the
// page edges. So: the rows are told apart by their key (_raPlan: id when the order has it, else the
// whole order, which is unique; it has to be among the columns read, or it's said); each page after
// the first starts 50 rows into the one before (_RA_OVERLAP), so a row deleted mid-read can't let
// another slip between two pages, and the rows read twice come once; a page that comes back full is
// followed by another (rows written mid-read push the oldest past the plan); and two pages that no
// longer meet (more rows gone mid-read than the overlap) read the whole thing again, once, then say so.
//   build(countOpt) → a fresh query: sb.from(t).select(cols, countOpt) plus its filters (no order, no range)
//   opts: { order: [['date', true], ['created_at', true]] (true = ascending), tiebreak: ['id'] | [] ,
//           count (default true), ceiling (default _RA_CEILING), page (default 1000) }
//   → { rows, count (null when unknown), capped, partial, error }  (error with rows [] = the first page failed)
// ============================================================
const _RA_PAGE = 1000;
const _RA_POOL = 6;
const _RA_CEILING = 200000;
const _RA_OVERLAP = 50;
const _raQ = { active: 0, waiting: [] };
function _raSlot(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      _raQ.active++;
      Promise.resolve().then(fn).then(resolve, reject).finally(() => { _raQ.active--; const next = _raQ.waiting.shift(); if (next) next(); });
    };
    if (_raQ.active < _RA_POOL) run(); else _raQ.waiting.push(run);
  });
}
function _raWarn(label, detail) {
  try {
    if (typeof window !== 'undefined' && typeof window.__powaWarn === 'function') window.__powaWarn(label, detail);   // error-log.js: kept, forwarded, on the console
    else console.warn('[POWA] ' + label, detail);
  } catch (e) {}
}
const _raWait = (ms) => new Promise(r => setTimeout(r, ms));
// A read's order (the columns asked for, then the tiebreak's) and its key: the columns that tell two of
// its rows apart (id when the order has it, else the whole order).
function _raPlan(opts) {
  opts = opts || {};
  const tie = opts.tiebreak === undefined ? ['id'] : (opts.tiebreak || []);
  const order = (opts.order || []).slice();
  tie.forEach(c => { if (!order.some(o => o[0] === c)) order.push([c, true]); });
  return { order, key: order.some(o => o[0] === 'id') ? ['id'] : order.map(o => o[0]) };
}
async function _readAll(label, build, opts) {
  opts = opts || {};
  const PAGE = opts.page || _RA_PAGE;
  const ceiling = Math.max(PAGE, opts.ceiling || _RA_CEILING);
  const { order, key } = _raPlan(opts);
  const page = (from, countOpt) => {
    let q = build(countOpt);
    order.forEach(o => { q = q.order(o[0], { ascending: o[1] !== false }); });
    return q.range(from, from + PAGE - 1);
  };
  const tries = async (from) => {
    let last = null;
    for (let i = 0; i < 3; i++) {
      if (i) await _raWait(250 * i * i + 50);
      const r = await page(from);
      if (!r.error) return r;
      last = r;
    }
    return last;
  };
  const first = await page(0, opts.count === false ? undefined : { count: 'exact' });
  if (first.error) return { rows: [], count: null, capped: false, partial: false, error: first.error, status: first.status };   // status: 0 = no connection (listAthletesForCoach)
  const p0 = first.data || [];
  const count = typeof first.count === 'number' ? first.count : null;
  if (p0.length < PAGE) return { rows: p0.slice(), count: count == null ? p0.length : count, capped: false, partial: false, error: null };
  // Rows that can't be told apart (a key column isn't read): pages edge to edge, as before, and said.
  const keyed = key.length > 0 && key.every(c => Object.prototype.hasOwnProperty.call(p0[0] || {}, c));
  if (!keyed) _raWarn(label + ': its rows carry no ' + (key.join(' + ') || 'order') + ', so a row written mid-read can come twice', null);
  const OV = keyed && PAGE >= 4 ? Math.min(_RA_OVERLAP, Math.floor(PAGE / 4)) : 0;
  const STEP = PAGE - OV;
  const keyOf = (r) => { if (!r) return null; const v = key.map(c => r[c]); return v.some(x => x == null) ? null : v.join('\u0001'); };
  const pages = [p0];
  let error = null, partial = false, at = 0;   // at: where the last page read starts
  if (count != null) {
    // Planned from the count: the rest go out together, kept in page order.
    const want = Math.min(count, ceiling), starts = [];
    for (let s = STEP; s - STEP + PAGE < want; s += STEP) starts.push(s);
    const got = await Promise.all(starts.map(s => _raSlot(() => tries(s))));
    for (let i = 0; i < got.length; i++) {
      if (got[i].error) { error = got[i].error; partial = true; break; }
      pages.push(got[i].data || []);
      at = starts[i];
    }
  }
  // A last page that came back full may not be the last (no count, or rows written mid-read pushed the
  // oldest past the plan): on, a page at a time, until a short one or the ceiling.
  while (!partial && pages[pages.length - 1].length === PAGE && at + PAGE < ceiling) {
    const r = await _raSlot(() => tries(at + STEP));
    if (r.error) { error = r.error; partial = true; break; }
    pages.push(r.data || []);
    at += STEP;
  }
  // Each page after a full one holds one of that page's last OV rows, or rows between the two were
  // never read (more gone mid-read than the overlap covers): then the whole read goes again, once.
  let torn = false;
  for (let i = 1; OV && i < pages.length && !torn; i++) {
    if (pages[i - 1].length < PAGE) continue;
    const tail = new Set(pages[i - 1].slice(-OV).map(keyOf).filter(k => k != null));
    torn = tail.size > 0 && !pages[i].some(r => tail.has(keyOf(r)));
  }
  if (torn && !opts._again) { await _raWait(200); return _readAll(label, build, Object.assign({}, opts, { _again: true })); }
  // Every row once, in page order.
  let rows = [];
  if (keyed) {
    const seen = new Set();
    pages.forEach(pg => pg.forEach(r => {
      const k = keyOf(r);
      if (k != null) { if (seen.has(k)) return; seen.add(k); }
      rows.push(r);
    }));
  } else pages.forEach(pg => { rows.push(...pg); });
  if (rows.length > ceiling) rows = rows.slice(0, ceiling);
  const capped = count != null ? count > ceiling : (!partial && pages[pages.length - 1].length === PAGE);
  if (capped) _raWarn(label + ': read stopped at ' + rows.length + ' rows', { total: count });
  if (partial) _raWarn(label + ': a page failed, ' + rows.length + ' rows kept', { total: count, error: String((error && error.message) || error) });
  if (torn) { partial = true; _raWarn(label + ': rows moved too far while it was read (twice), ' + rows.length + ' rows kept', { total: count }); }
  return { rows, count, capped, partial, error };
}
// The same over an id list (athlete_id in the roster…): `size` ids a read (a short URL, a small sort
// per page), the reads together, the rows in id-chunk order (each chunk in the read's own order).
//   build(ids, countOpt) → a fresh query for those ids.
async function _readAllIn(label, ids, size, build, opts) {
  const list = (ids || []).filter(x => x != null);
  if (!list.length) return { rows: [], count: 0, capped: false, partial: false, error: null };
  const chunks = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  const res = await Promise.all(chunks.map(c => _readAll(label, (countOpt) => build(c, countOpt), opts)));
  const firstErr = res.find(r => r.error && !r.rows.length);
  if (firstErr && res.every(r => r.error && !r.rows.length)) return { rows: [], count: null, capped: false, partial: false, error: firstErr.error };
  // Some groups came, some didn't (a blip, not a missing table): those go again once, then it's said.
  for (let i = 0; i < res.length; i++) {
    if (!(res[i].error && !res[i].rows.length)) continue;
    await _raWait(300);
    res[i] = await _readAll(label, (countOpt) => build(chunks[i], countOpt), opts);
    if (res[i].error && !res[i].rows.length) _raWarn(label + ': ' + chunks[i].length + ' of ' + list.length + ' ids could not be read', { error: String((res[i].error && res[i].error.message) || res[i].error) });
  }
  const rows = [];
  res.forEach(r => rows.push(...r.rows));
  return { rows, count: res.every(r => r.count != null) ? res.reduce((a, r) => a + r.count, 0) : null,
    capped: res.some(r => r.capped), partial: res.some(r => r.partial || (r.error && !r.rows.length)), error: (res.find(r => r.error) || {}).error || null };
}
// A list that couldn't be read (no signal, a timeout, a server error) is not an empty list. It still answers []
// (every caller works as before), marked readFailed; so is a read that kept some pages and lost others. A refresh
// keeps the list it has rather than an empty or half one (coach.html reloadRoster), and so does the boot (app.js
// bootstrap keeps this device's copy). A table that isn't there yet (_isNotReady) is a real, empty list.
function _markFailed(a) { try { Object.defineProperty(a, 'readFailed', { value: true }); } catch (e) {} return a; }
function _failedList(error) { return error && _isNotReady(error) ? [] : _markFailed([]); }
function _listOf(res, map) { const out = res.rows.map(map); return res.partial ? _markFailed(out) : out; }
// Bumped by every message this page sends or hears live: a thread read already on its way when one
// lands can't stand in for a read asked for after it (DB._coachThreadRows).
let _threadSeq = 0;
// The pain channel (DB.subscribePainReports): one at a time, for the roster it was given.
const _pain = { ch: null, cb: null, ids: [] };
const _PAIN_UNDO_MS = 10000;   // the lifter's Undo stays up 4.6 s (app.js toastAction): looked up again after that
function _painStop(cb) {
  if (cb && _pain.cb !== cb) return;
  if (_pain.ch) { try { sb.removeChannel(_pain.ch); } catch (e) {} }
  _pain.ch = null; _pain.cb = null; _pain.ids = [];
}
async function _painRecheck(ch, id, onChange) {
  if (_pain.ch !== ch || !id) return;
  try {
    const { data, error } = await sb.from('pain_reports').select('id').in('id', [id]);
    if (error || _pain.ch !== ch) return;
    if (!data || !data.length) onChange({ id }, 'DELETE');
  } catch (e) {}
}
// workout_logs as the app maps them (mapDbLog): the import columns (source, import_key, imported_by)
// and created_at stay on the server. gear arrives with migration-program-integrity-2026-10-22.sql.
const _LOG_COLS = 'id, athlete_id, lift, variant, exercise_name, weight, reps, rpe, e1rm, e1rm_comp, note, date';
let _noLogGear = false;
const _logCols = () => _LOG_COLS + (_noLogGear ? '' : ', gear');
// Read newest first (a read that ever stops at its ceiling, or keeps its pages after one fails, keeps
// the newest sets), then turned round: the lifter's own order everywhere is by date, then as logged
// (created_at), then id. created_at stays on the server: the pages are joined up by id (_raPlan).
const _LOG_ORDER_DESC = [['date', false], ['created_at', false], ['id', false]];
const _BW_COLS = 'id, athlete_id, date, weight';
const _NOTE_COLS = 'id, athlete_id, week_id, day_id, note, date, coach_comment, coach_comment_at, coach_id';
const _ANSWER_COLS = 'id, question_id, athlete_id, coach_id, period, value_num, value_text, updated_at';

// Rescale every exercise weight in a program by the buyer's relative strength.
// Both coach1RMs and buyer1RMs are { squat, bench, deadlift } in kg.
// Per-lift exercises scale by their own ratio; accessories scale by the average.
// Round to nearest 2.5 kg (the smallest plate jump). Returns a new weeks array.
function scaleWeeksToBuyer(weeks, coach1RMs, buyer1RMs) {
  const ratios = {};
  ['squat', 'bench', 'deadlift'].forEach(lift => {
    const c = Number(coach1RMs?.[lift]);
    const b = Number(buyer1RMs?.[lift]);
    if (c > 0 && b > 0) ratios[lift] = b / c;
  });
  const vals = Object.values(ratios);
  if (!vals.length) return weeks; // nothing to scale against
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;

  const roundTo = (w) => Math.round(w / 2.5) * 2.5;
  const scaleSet = (s, ratio) => {
    if (!s || !ratio) return s;
    const w = Number(s.weight);
    if (!isFinite(w) || w <= 0) return s;
    return { ...s, weight: roundTo(w * ratio) };
  };

  return weeks.map(wk => ({
    ...wk,
    days: (wk.days || []).map(day => ({
      ...day,
      exercises: (day.exercises || []).map(ex => {
        const lift = String(ex.lift || '').toLowerCase();
        let ratio;
        if (ratios[lift]) ratio = ratios[lift];
        else if (lift === 'squat' || lift === 'bench' || lift === 'deadlift') ratio = avg;
        else ratio = avg; // accessories
        return { ...ex, sets: (ex.sets || []).map(s => scaleSet(s, ratio)) };
      })
    }))
  }));
}

// ============================================================
// DB API — async wrappers around Supabase queries
// ============================================================
const DB = {
  // ---------- AUTH ----------
  // null = signed out (no session, or the server refused the token). A refresh that couldn't reach the
  // server is not a sign-out: it throws { transient: true } so the caller can wait or open from the snapshot.
  async getSession() {
    const { data, error } = await sb.auth.getSession();
    if (data && data.session) return data.session;
    if (error && (error.name === 'AuthRetryableFetchError' || error.status === 0 || /fetch|network|timed? ?out|load failed/i.test(String(error.message || '')))) {
      const e = new Error(error.message || 'Network error'); e.transient = true; throw e;
    }
    return null;
  },
  async getUserId() {
    try { const s = await this.getSession(); return s ? s.user.id : null; } catch (e) { return null; }
  },

  // ---------- AI ASSISTANT ----------
  // Calls the JWT-gated `ai-chat` edge function. The Gemini key lives
  // server-side; sb.functions.invoke auto-attaches the user's session, so
  // the browser never sees a secret. Returns { text } or throws.
  async aiChat(payload) {
    const { data, error } = await sb.functions.invoke('ai-chat', { body: payload });
    if (error) {
      // Surface the function's JSON body (e.g. 429 daily-limit message) if present.
      let detail = null;
      try { detail = await error.context?.json?.(); } catch (_) { /* ignore */ }
      const e = new Error((detail && (detail.message || detail.error)) || error.message || 'AI request failed');
      e.detail = detail;
      throw e;
    }
    return data;
  },
  // Who an invite code belongs to, for the sign-up screens: { coachName, avatarUrl, team, logoUrl, color }
  // or null for a code that doesn't match an open invite. The team fields come only for a coach whose
  // plan includes branding (invite_preview, migration-invite-brand-2026-10-27.sql). Cached per code.
  async invitePreview(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(c)) return null;
    this._ipCache = this._ipCache || {};
    if (c in this._ipCache) return this._ipCache[c];
    const { data, error } = await sb.rpc('invite_preview', { p_code: c });
    if (error) return undefined;   // couldn't check (offline, rate limit): say nothing either way
    const row = Array.isArray(data) ? data[0] : data;
    const out = row ? { coachName: String(row.coach_name || '').trim(), avatarUrl: row.avatar_url || null, team: String(row.brand_name || '').trim() || null,
      logoUrl: row.brand_logo_url || null, color: /^#[0-9a-f]{6}$/i.test(String(row.brand_color || '')) ? row.brand_color : null } : null;
    this._ipCache[c] = out;
    return out;
  },
  // Program from a photo (program-photo.js): the picture or PDF goes to the program-read function,
  // which returns the program in the builder's cell notation. Nothing is stored on the server.
  async readProgramPhoto(payload) {
    const { data, error } = await sb.functions.invoke('program-read', { body: payload });
    if (error) {
      let detail = null;
      try { detail = await error.context?.json?.(); } catch (_) { /* ignore */ }
      const e = new Error((detail && (detail.message || detail.error)) || error.message || 'Read failed');
      e.detail = detail;
      e.status = error.context && error.context.status;
      throw e;
    }
    return data;
  },

  // ---------- WEB PUSH ----------
  // sql/migration-push-save-2026-12-09.sql: save a device for the signed-in account even when another account on the
  // same phone or browser saved it first (the plain upsert below fails on RLS then). true = saved; false = the
  // function isn't there yet (use the upsert); any other failure throws, so the caller never claims "on".
  async _savePushRpc(endpoint, p256dh, auth, platform, userAgent) {
    const { error } = await sb.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: p256dh || null, p_auth: auth || null,
      p_platform: platform, p_user_agent: userAgent || null });
    if (!error) return true;
    if (_isNotReady(error)) return false;
    throw error;
  },
  // Save (upsert by endpoint) the browser's PushManager subscription for the
  // signed-in user. `sub` is a raw PushSubscription.toJSON() shape.
  async savePushSubscription(userId, sub, userAgent) {
    if (await this._savePushRpc(sub.endpoint, sub.keys && sub.keys.p256dh, sub.keys && sub.keys.auth, 'web', userAgent)) return true;
    const row = {
      user_id: userId,
      endpoint: sub.endpoint,
      p256dh: sub.keys && sub.keys.p256dh,
      auth: sub.keys && sub.keys.auth,
      user_agent: userAgent || null
    };
    const { error } = await sb.from('push_subscriptions').upsert(row, { onConflict: 'endpoint' });
    if (error) throw error;
    return true;
  },
  async deletePushSubscription(endpoint) {
    const { error } = await sb.from('push_subscriptions').delete().eq('endpoint', endpoint);
    if (error) throw error;
    return true;
  },
  // Save a NATIVE push token (APNs on iOS / FCM on Android) for the signed-in
  // user. The device token goes in `endpoint` (still the UNIQUE key) with
  // platform ios|android; p256dh/auth are Web-Push-only so they're left null
  // (needs migration-push-platform.sql). Retries without `platform` if that
  // column isn't there yet, so this is safe to ship before the migration runs.
  async saveNativePushToken(userId, token, platform, userAgent) {
    if (await this._savePushRpc(token, null, null, platform || 'ios', userAgent)) return true;
    const base = { user_id: userId, endpoint: token, user_agent: userAgent || null };
    let { error } = await sb.from('push_subscriptions').upsert(
      Object.assign({}, base, { platform: platform || 'ios', p256dh: null, auth: null }),
      { onConflict: 'endpoint' }
    );
    if (error && /platform|p256dh|auth|column/i.test(error.message || '')) {
      // Pre-migration DB: platform col missing OR p256dh/auth still NOT NULL.
      ({ error } = await sb.from('push_subscriptions').upsert(
        Object.assign({}, base, { p256dh: '', auth: '' }), { onConflict: 'endpoint' }
      ));
    }
    if (error) throw error;
    return true;
  },
  // Fire a push at another user (self for a test, or a linked coach/athlete).
  // Routes through the JWT-gated `send-push` edge function; never throws fatally.
  async sendPush({ toUserId, title, body, url, tag, category }) {
    try {
      const { data, error } = await sb.functions.invoke('send-push', {
        body: { toUserId, title, body, url, tag, category }
      });
      if (error) return { ok: false, error };
      return data || { ok: true };
    } catch (e) {
      return { ok: false, error: e };
    }
  },

  // ---------- INVITE EMAIL ----------
  // Emails a prospective athlete that their coach invited them. The code +
  // coach name are resolved server-side from the caller's own unused invite
  // (see send-invite/index.ts), so the client only passes the recipient.
  // Routes through the JWT-gated `send-invite` edge function; never throws
  // fatally — caller keeps the manual "📧 Send via email" mailto as fallback.
  async sendInvite(athleteEmail) {
    try {
      const { data, error } = await sb.functions.invoke('send-invite', {
        body: { athleteEmail }
      });
      if (error) {
        // supabase-js surfaces non-2xx as a FunctionsHttpError and hides the
        // function's JSON body in error.context (the raw Response). Dig it out
        // so the real cause ("No matching invite" / "Email send failed" / …)
        // reaches the UI + console instead of a generic failure.
        let status, reason = error.message || String(error);
        try {
          if (error.context && typeof error.context.clone === 'function') {
            status = error.context.status;
            const body = await error.context.clone().json();
            if (body && (body.error || body.detail)) {
              reason = body.error + (body.detail ? ' – ' + body.detail : '');
            }
          }
        } catch (_) { /* body wasn't JSON */ }
        console.error('sendInvite failed', status, reason, error);
        return { ok: false, status, reason, error };
      }
      if (data && data.sent) return { ok: true, id: data.id };
      console.error('sendInvite unexpected response', data);
      return { ok: false, reason: (data && data.error) || 'Unexpected response', error: data };
    } catch (e) {
      console.error('sendInvite threw', e);
      return { ok: false, reason: String((e && e.message) || e), error: e };
    }
  },

  // ---------- FEEDBACK (the Feedback box, feedback.js) ----------
  // An idea or a problem report to the JWT-gated send-feedback function (the user comes from the session, never the
  // body). Never throws: { ok: true, id } or { ok: false, status, error, message } where error is the function's
  // ('invalid' | 'rate_limited' | 'not_ready' | 'save_failed' | 'aal2_required'…), 'network' (no answer) or 'timeout'.
  async sendFeedback({ kind, body, context }) {
    const call = (async () => {
      try {
        const { data, error } = await sb.functions.invoke('send-feedback', { body: { kind, body, context: context || {} } });
        if (!error) return data && data.ok ? { ok: true, id: data.id || null } : { ok: false, status: 200, error: 'unexpected', message: '' };
        let status = 0, j = null;
        try {
          if (error.context && typeof error.context.clone === 'function') { status = error.context.status || 0; j = await error.context.clone().json(); }
        } catch (_) { /* not JSON */ }
        return { ok: false, status, error: (j && (j.error || j.code)) || (status ? 'http_' + status : 'network'), message: (j && j.message) || '' };
      } catch (e) {
        return { ok: false, status: 0, error: 'network', message: '' };
      }
    })();
    return Promise.race([call, new Promise((r) => setTimeout(() => r({ ok: false, status: 0, error: 'timeout', message: '' }), 20000))]);
  },

  // ---------- ACCOUNT DELETION / GDPR ERASURE ----------
  // Hard-deletes the CALLER's account + all cascading data. The uid is derived
  // server-side from the session JWT (never sent), so a caller can only ever
  // erase themselves. Routes through the JWT-gated `delete-account` edge
  // function (service role → auth.admin.deleteUser + Storage sweep). Never
  // throws fatally — the caller decides what to do with {ok:false} (we do NOT
  // sign the user out on failure; we surface the reason + the email fallback).
  async deleteAccount() {
    try {
      // Note where this person's voice notes are while the rows still exist (read only), but
      // delete nothing until the account is really gone: a failed deletion keeps every recording.
      // The redeployed function sweeps them itself (purged.voice); the older one doesn't, so then
      // we remove them here (the storage policy only checks the token's uid against the path).
      let voicePaths = [];
      try { const s = await sb.auth.getSession(); const uid = s && s.data && s.data.session && s.data.session.user && s.data.session.user.id; if (uid) voicePaths = await this._myVoicePaths(uid); } catch (e) {}
      const { data, error } = await sb.functions.invoke('delete-account', { body: {} });
      if (error) {
        // Same FunctionsHttpError unwrap as sendInvite — the function's JSON
        // body (real cause) is hidden in error.context (the raw Response).
        let status, reason = error.message || String(error);
        try {
          if (error.context && typeof error.context.clone === 'function') {
            status = error.context.status;
            const body = await error.context.clone().json();
            if (body && (body.error || body.detail)) {
              reason = body.error + (body.detail ? ' – ' + body.detail : '');
            }
          }
        } catch (_) { /* body wasn't JSON */ }
        console.error('deleteAccount failed', status, reason, error);
        return { ok: false, status, reason, error };
      }
      if (data && data.deleted) {
        if (voicePaths.length && !(data.purged && data.purged.voice != null)) await this._removeVoicePaths(voicePaths);
        return { ok: true, purged: data.purged };
      }
      console.error('deleteAccount unexpected response', data);
      return { ok: false, reason: (data && data.error) || 'Unexpected response', error: data };
    } catch (e) {
      console.error('deleteAccount threw', e);
      return { ok: false, reason: String((e && e.message) || e), error: e };
    }
  },

  // ---------- SUBSCRIPTION / BILLING PORTAL (#34) ----------
  // Asks the `ls-portal` edge function for a SIGNED per-subscription Lemon
  // Squeezy customer-portal link. The uid is derived server-side from the JWT;
  // the function resolves the caller's own ls_subscription_id via service role
  // and calls the LS API (gated on LEMON_SQUEEZY_API_KEY). Returns {ok,url} on
  // success. Never throws fatally — on any {ok:false} the client falls back to
  // the no-code email-magic-link portal, so this is safe to call before the
  // secret/function are deployed (the invoke just errors → {ok:false}).
  async subscriptionPortal() {
    try {
      const { data, error } = await sb.functions.invoke('ls-portal', { body: {} });
      if (error) {
        let reason = error.message || String(error);
        try {
          if (error.context && typeof error.context.clone === 'function') {
            const body = await error.context.clone().json();
            if (body && (body.error || body.reason)) reason = body.error || body.reason;
          }
        } catch (_) { /* body wasn't JSON */ }
        return { ok: false, reason };
      }
      if (data && data.ok && data.url) return { ok: true, url: data.url };
      return { ok: false, reason: (data && (data.reason || data.error)) || 'no portal link' };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e) };
    }
  },

  // Realtime nudge when my own profiles row changes (a plan bought on another
  // device, a billing webhook landing). Needs profiles in the supabase_realtime
  // publication (migration-payments-2026-10-22.sql); before that it never fires and
  // the app relies on refreshing at focus. RLS still decides who hears which row.
  subscribeMyProfile(uid, onChange) {
    try {
      const ch = sb.channel('profile-' + uid)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: 'id=eq.' + uid },
          () => { try { onChange(); } catch (e) { console.warn('subscribeMyProfile cb', e); } })
        .subscribe();
      return () => { try { sb.removeChannel(ch); } catch (e) {} };
    } catch (e) { console.warn('subscribeMyProfile', e); return null; }
  },

  // ---- Apple In-App Purchase (native shell only) --------------------------
  // Redeem a StoreKit 2 signed transaction: the `apple-iap` edge function
  // verifies Apple's signature chain server-side and writes subscription_tier.
  // Same FunctionsHttpError unwrap pattern as subscriptionPortal above.
  async appleIapSync(signedTransaction) {
    try {
      const { data, error } = await sb.functions.invoke('apple-iap', { body: { signedTransaction } });
      if (error) {
        let reason = error.message || String(error);
        try {
          if (error.context && typeof error.context.clone === 'function') {
            const body = await error.context.clone().json();
            if (body && (body.error || body.reason)) reason = body.error || body.reason;
          }
        } catch (_) { /* body wasn't JSON */ }
        return { ok: false, reason };
      }
      if (data && data.ok) return { ok: true, tier: data.tier, expiresAt: data.expiresAt || null };
      return { ok: false, reason: (data && (data.reason || data.error)) || 'sync failed' };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e) };
    }
  },
  // A marketplace program bought in the iPhone app (apple-programs.js): the same apple-iap function, which verifies
  // the signed transaction and records the sale. The whole answer comes back, with the HTTP status (0 = no answer),
  // so the app can tell a final answer from one worth retrying: { ok, kind, programId, saleId, duplicate } or
  // { ok: false, reason, status }.
  async appleProgramSync(signedTransaction) {
    try {
      const { data, error } = await sb.functions.invoke('apple-iap', { body: { signedTransaction } });
      if (error) {
        let reason = error.message || String(error), status = 0;
        try {
          if (error.context) {
            status = Number(error.context.status) || 0;
            if (typeof error.context.clone === 'function') {
              const body = await error.context.clone().json();
              if (body && (body.error || body.reason)) reason = body.error || body.reason;
            }
          }
        } catch (_) { /* body wasn't JSON */ }
        return { ok: false, reason, status };
      }
      if (data && data.ok) return Object.assign({ status: 200 }, data);
      return { ok: false, reason: (data && (data.reason || data.error)) || 'sync failed', status: 200 };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e), status: 0 };
    }
  },
  // The published listings sold in the iPhone app: [{ id, appleProductId }]. [] before
  // migration-apple-programs-2026-12-13.sql runs (the column is missing) or when the read fails.
  async listAppleProgramProducts() {
    const { data, error } = await sb.from('marketplace_programs').select('id, apple_product_id')
      .eq('status', 'published').not('apple_product_id', 'is', null);
    // Before the migration the column is missing: quietly nothing (the shop stays hidden, as before).
    if (error) { if (!/apple_product_id/.test(String(error.message || ''))) console.warn('listAppleProgramProducts', error); return []; }
    return (data || []).filter(r => r.apple_product_id).map(r => ({ id: r.id, appleProductId: r.apple_product_id }));
  },
  // A password log-in. The first one after an email confirmation also finishes the sign-up (finishSignup below):
  // the coach's invite code is claimed and the welcome email goes out.
  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    try { if (data && data.user) data.claim = await this.finishSignup(data.user); } catch (e) { console.warn('finish sign-up', e && e.message); }
    return data;
  },
  // The confirmation email again ("Send it again" on the check-your-email step and on a log-in Auth refused
  // because the address isn't confirmed yet).
  async resendConfirmation(email) {
    const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: powaSignupRedirect(location) } });
    if (error) throw error;
  },
  // The welcome email (send-welcome edge function). The signed-in person's token rides along when there is one,
  // so the function can insist on it (security audit 2026-11-16, Low 1). Returns a promise that never rejects: true
  // when the function took it. Callers that navigate next MUST await it: a page change cancels the request, and until
  // 9 Dec only the CORS preflight ever reached the function (audit PROD-01: no welcome email was ever sent). It waits
  // at most 6 s, so a slow network never holds the sign-up.
  sendWelcome(email, name, type) {
    try {
      const send = Promise.resolve(sb.auth.getSession()).catch(() => null).then((r) => {
        const tok = r && r.data && r.data.session && r.data.session.access_token;
        const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
        if (tok) headers.Authorization = 'Bearer ' + tok;
        return fetch(SUPABASE_URL + '/functions/v1/send-welcome', {
          method: 'POST', headers, body: JSON.stringify({ email, name, type: type === 'coach' ? 'coach' : 'athlete' })
        });
      }).then((res) => {
        if (res && !res.ok) { _raWarn('welcome email status ' + res.status, null); return false; }
        return !!res;
      }).catch((e) => { _raWarn('welcome email failed', { message: e && e.message }); return false; });
      return Promise.race([send, new Promise((resolve) => setTimeout(() => resolve(false), 6000))]);
    } catch (e) { console.warn('welcome email setup failed', e); return Promise.resolve(false); }
  },
  // What a sign-up still owes once the account is real (it has a session): the auth user's metadata carries it from
  // signUpAthlete / signUpCoach (powaSignupMeta), so it survives the email-confirmation round trip on any device.
  // Claims the invite code, sends the welcome, then clears both so neither happens twice. A user without them
  // (every account made before this, Apple / Google) costs nothing: no request at all.
  // A code that didn't link is kept on this device (powaKeepJoinCode), never retried by itself at a later log-in
  // (that could switch coach without asking): the Coach tab offers it with the reason, and Join retries it.
  // → { invite, claimed, claimError } (claimed: the coach id claim_invite returned, or null; claimError: why not).
  async finishSignup(user) {
    const owed = powaSignupOwed(user);
    if (!owed) return { invite: null, claimed: null, claimError: null };
    let claimed = null, claimError = null;
    if (owed.invite) {
      try {
        const { data, error } = await sb.rpc('claim_invite', { invite_code: owed.invite });
        if (error) { console.warn('Could not claim the invite code:', error.message); claimError = powaClaimReason(error); }
        else if (data) claimed = data;
        else claimError = 'used';
      } catch (e) { console.warn('Could not claim the invite code:', e && e.message); claimError = powaClaimReason(e); }
      if (claimError) powaKeepJoinCode(owed.invite, claimError);
      else powaClearJoinPending();
    }
    try {
      const { error } = await sb.auth.updateUser({ data: { powa_welcome: null, powa_invite: null } });
      if (error) console.warn('sign-up markers', error.message);
    } catch (e) { console.warn('sign-up markers', e && e.message); }
    // Awaited: the sign-up form moves to the dashboard as soon as this returns, which would cancel the request.
    if (owed.welcome && user.email) await this.sendWelcome(user.email, owed.name, owed.welcome);
    return { invite: owed.invite, claimed, claimError };
  },
  // The invite code a sign-up couldn't link (above), for the Coach tab: { code, reason, text } or null.
  joinPending() { return powaJoinPending(); },
  clearJoinPending() { powaClearJoinPending(); },
  // Why a Join didn't work, in words (the same reasons as at sign-up).
  claimProblemText(e) { return powaClaimText(powaClaimReason(e)); },
  async signUp(email, password) {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) throw error;
    return data;
  },
  // scope 'local': this device only (a session the server already refused, or a cancelled two-factor prompt: the
  // person's other sessions stay signed in). Default: every device (a chosen log-out).
  async signOut(scope) {
    await sb.auth.signOut(scope === 'local' ? { scope: 'local' } : undefined);
  },
  // What Auth answers for this session's account (GET /user): { user, error }. The user as Auth has it now, with
  // its factors (the stored session's copy can predate one turned on from another device: app.js mfaCodeOwed), or
  // the error (app.js authErrorUserGone tells a deleted account from an ended session or a network failure).
  async authUser() {
    try {
      const { data, error } = await sb.auth.getUser();
      return { user: (!error && data && data.user) || null, error: error || null };
    } catch (e) { return { user: null, error: e || new Error('getUser failed') }; }
  },
  // fn() when this browser's session ends: a log-out (here or in another tab), or one the server
  // refused while it refreshed. fn must not await supabase-js inside (its auth lock is held there).
  // → unsubscribe function.
  onSignedOut(fn) {
    try {
      const { data } = sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { try { fn(); } catch (e) {} } });
      return () => { try { data.subscription.unsubscribe(); } catch (e) {} };
    } catch (e) { return () => {}; }
  },

  // Password reset — sends an email with a recovery link that lands on
  // /reset-password.html with a recovery token in the URL hash. Supabase
  // picks the token up automatically when the page loads + the JS client runs.
  async requestPasswordReset(email) {
    // Always the website's reset page: from the iPhone app the origin is capacitor://localhost,
    // which Supabase rejects (and the email is usually opened on another device anyway).
    const base = /^https?:$/.test(location.protocol) ? location.origin : 'https://www.powalifta.com';
    const redirectTo = base + '/reset-password.html';
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
  },
  // Called from reset-password.html after the recovery session is established.
  async updatePassword(newPassword) {
    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) throw error;
  },

  // ---------- 2FA / MFA (TOTP, Supabase Auth native) ----------
  // These run against Supabase Auth (GoTrue) with the anon client. The database
  // enforces the result (sql/migration-mfa-aal2-2026-10-28.sql: an account with a
  // verified factor reads and writes nothing below aal2), so do the edge functions
  // (supabase/functions/_shared/aal.ts); the prompt is app.js promptMfaChallenge().
  // Every wrapper is soft-failing: it returns {ok:false, reason} instead of
  // throwing, so the UI can degrade gracefully if the project has TOTP MFA
  // disabled in the dashboard (Authentication → Multi-Factor). `unsupported`
  // is surfaced so callers can hide the feature rather than show an error.
  _mfaUnavailable(reason) {
    const r = String(reason || '').toLowerCase();
    return r.includes('not enabled') || r.includes('disabled') ||
           r.includes('unsupported') || r.includes('mfa_') || r.includes('not available');
  },
  // List this user's TOTP factors. `verified` = the ones actually protecting
  // the account (an abandoned enroll leaves an `unverified` factor behind).
  async mfaListFactors() {
    try {
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) return { ok: false, reason: error.message, unsupported: this._mfaUnavailable(error.message), factors: [], verified: [] };
      const totp = (data && data.totp) || [];
      return { ok: true, factors: totp, verified: totp.filter(f => f.status === 'verified') };
    } catch (e) { const m = String((e && e.message) || e); return { ok: false, reason: m, unsupported: this._mfaUnavailable(m), factors: [], verified: [] }; }
  },
  // Begin TOTP enrollment. Prunes abandoned unverified factors first so a
  // repeat enroll never collides. Returns the QR (SVG data URL), the manual
  // secret, and the otpauth URI + the new factor id to verify against.
  async mfaEnrollTotp(friendlyName) {
    try {
      try {
        const list = await sb.auth.mfa.listFactors();
        const all = (list && list.data && (list.data.all || list.data.totp)) || [];
        for (const f of all) { if (f && f.status === 'unverified') { try { await sb.auth.mfa.unenroll({ factorId: f.id }); } catch (_) {} } }
      } catch (_) { /* pruning is best-effort */ }
      const opts = { factorType: 'totp' };
      if (friendlyName) opts.friendlyName = friendlyName;
      const { data, error } = await sb.auth.mfa.enroll(opts);
      if (error) return { ok: false, reason: error.message, unsupported: this._mfaUnavailable(error.message) };
      const totp = (data && data.totp) || {};
      return { ok: true, factorId: data.id, qr: totp.qr_code || '', secret: totp.secret || '', uri: totp.uri || '' };
    } catch (e) { const m = String((e && e.message) || e); return { ok: false, reason: m, unsupported: this._mfaUnavailable(m) }; }
  },
  // Confirm enrollment: challenge the new factor then verify the 6-digit code.
  // On success the current session is auto-elevated to AAL2 by Supabase.
  async mfaVerifyEnroll(factorId, code) {
    try {
      const ch = await sb.auth.mfa.challenge({ factorId });
      if (ch.error) return { ok: false, reason: ch.error.message };
      const { error } = await sb.auth.mfa.verify({ factorId, challengeId: ch.data.id, code: String(code || '').trim() });
      if (error) return { ok: false, reason: error.message };
      return { ok: true };
    } catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
  },
  // Turn 2FA off by removing a factor.
  async mfaUnenroll(factorId) {
    try {
      const { error } = await sb.auth.mfa.unenroll({ factorId });
      if (error) return { ok: false, reason: error.message };
      return { ok: true };
    } catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
  },
  // Current vs required assurance level. After a password login on an account
  // WITH 2FA, currentLevel='aal1' + nextLevel='aal2' → a challenge is owed.
  // client: another supabase-js client (reset-password.html's link client); default this one.
  async mfaAssurance(client) {
    try {
      const { data, error } = await (client || sb).auth.mfa.getAuthenticatorAssuranceLevel();
      if (error) return { ok: false, reason: error.message };
      return { ok: true, currentLevel: data.currentLevel, nextLevel: data.nextLevel };
    } catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
  },
  // Login-time step-up: verify a 6-digit code against the first VERIFIED TOTP
  // factor to lift the fresh session from AAL1 → AAL2. client: as mfaAssurance.
  async mfaChallengeVerify(code, client) {
    const c = client || sb;
    try {
      const list = await c.auth.mfa.listFactors();
      if (list.error) return { ok: false, reason: list.error.message };
      const factor = ((list.data && list.data.totp) || []).find(f => f.status === 'verified');
      if (!factor) return { ok: false, reason: 'no verified authenticator on this account' };
      const ch = await c.auth.mfa.challenge({ factorId: factor.id });
      if (ch.error) return { ok: false, reason: ch.error.message };
      const { error } = await c.auth.mfa.verify({ factorId: factor.id, challengeId: ch.data.id, code: String(code || '').trim() });
      if (error) return { ok: false, reason: error.message };
      return { ok: true };
    } catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
  },

  // `consent` ({ age_16_plus, terms_accepted_at }) rides in the auth user's metadata: the record
  // that they confirmed they're 16+ and accepted the Terms at sign-up (privacy.html "Children").
  // Both sign-ups work with "Confirm email" on or off (security audit 2026-11-16, M1):
  //   · off: Auth answers with a session, and the invite claim + welcome happen now (finishSignup).
  //   · on: a user and no session. The invite code and the welcome wait in the user's metadata, the email's
  //     link comes back to the website (powaSignupRedirect), and the first log-in finishes them (signIn).
  // → the auth user, with .needsConfirm true when the email has to be confirmed before anyone can log in.
  async _signUp(email, password, meta) {
    const { data, error } = await sb.auth.signUp({
      email, password,
      options: { emailRedirectTo: powaSignupRedirect(location), data: meta }
    });
    if (error) throw error;
    if (!data.user) throw new Error('Signup did not return a user.');
    if (data.session) { try { data.user.claim = await this.finishSignup(data.user); } catch (e) { console.warn('finish sign-up', e && e.message); } }
    data.user.needsConfirm = !data.session;
    return data.user;
  },
  async signUpCoach(name, email, password, bio, consent) {
    // Profile row is created by the on_auth_user_created trigger using this metadata.
    return this._signUp(email, password, powaSignupMeta({ name, user_type: 'coach', bio: bio || '', ...(consent || {}) }, ''));
  },
  async signUpAthlete(name, email, password, code, consent) {
    return this._signUp(email, password, powaSignupMeta({ name, user_type: 'athlete', ...(consent || {}) }, code));
  },
  async claimInviteCode(code) {
    const { data, error } = await sb.rpc('claim_invite', { invite_code: code });
    if (error) throw error;
    // The function returns NULL for a wrong, used or self code (a raise would undo its rate limit).
    if (!data) throw new Error('Invalid or already-used code');
    return data;
  },

  // ---------- SOCIAL SIGN-IN (Continue with Apple / Google — social-auth.js) ----------
  // Website: Supabase's redirect flow. The tab leaves for the provider and comes back to
  // redirectTo (it must be on the dashboard's Redirect URLs list, see docs/social-sign-in-
  // runbook.md) with the session in the URL hash, which this client reads as it loads.
  // routeRecoveryLink above moves only password-reset links, so the two never collide.
  async signInWithProvider(provider, redirectTo) {
    const options = { redirectTo };
    if (provider === 'google') options.queryParams = { prompt: 'select_account' };   // several Google accounts: pick one
    const { data, error } = await sb.auth.signInWithOAuth({ provider, options });
    if (error) throw error;
    return data;
  },
  // iPhone app (1.5), Google without Google's SDK: the same Supabase sign-in as the website, opened in the
  // system's sign-in sheet (native PowaWebAuth, social-auth.js). This only builds the address: the WebView
  // never leaves (skipBrowserRedirect), and no request is made. The sheet comes back to redirectTo
  // (powalifta://auth-callback, which must be on Supabase's Redirect URLs: docs/social-sign-in-runbook.md)
  // with the session in the hash, for setSession below.
  async oauthSignInUrl(provider, redirectTo) {
    const options = { redirectTo: redirectTo || 'powalifta://auth-callback', skipBrowserRedirect: true };
    if (provider === 'google') options.queryParams = { prompt: 'select_account' };   // several Google accounts: pick one
    const { data, error } = await sb.auth.signInWithOAuth({ provider, options });
    if (error) throw error;
    if (!data || !data.url) throw new Error('Sign-in could not start.');
    return data.url;
  },
  // The session the sign-in sheet came back with. supabase-js checks the access token with the server
  // (or refreshes it) before it saves it, so a made-up token opens nothing.
  async setSession(tokens) {
    const t = tokens || {};
    if (!t.access_token || !t.refresh_token) throw new Error('Sign-in did not return a session.');
    const { data, error } = await sb.auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token });
    if (error) throw error;
    if (!data || !data.session) throw new Error('Sign-in did not return a session.');
    return data;
  },
  // iPhone app: the native Apple / Google sheet hands back an identity token and Supabase
  // checks it and opens a session. Apple: `nonce` is the RAW nonce (its SHA-256 went to
  // Apple). Google: `accessToken` lets Supabase check the token's at_hash claim.
  async signInWithIdToken(provider, token, nonce, accessToken) {
    const creds = { provider, token };
    if (nonce) creds.nonce = nonce;
    if (accessToken) creds.access_token = accessToken;
    const { data, error } = await sb.auth.signInWithIdToken(creds);
    if (error) throw error;
    if (!data || !data.session) throw new Error('Sign-in did not return a session.');
    return data;
  },
  async getProfileOrNull(userId) {
    const { data, error } = await sb.from('profiles').select('*').in('id', [userId]);
    if (error) throw error;
    return (data && data[0]) || null;
  },
  // A first-time Apple / Google account picks athlete or coach after signing in (the email
  // form asks before). finish_social_signup (migration-social-sign-in-2026-10-25.sql) writes
  // the role once, server-side, and marks the account so it can't be chosen twice. Until
  // that migration runs the sign-up trigger has already made an athlete row: an athlete
  // just gets their name saved, a coach is told to use email for now.
  async finishSocialSignup(userType, name) {
    const role = userType === 'coach' ? 'coach' : 'athlete';
    const { data, error } = await sb.rpc('finish_social_signup', { p_user_type: role, p_name: name || null });
    if (!error) return data || { ok: true, user_type: role };
    if (!_isNotReady(error)) throw error;
    return this._finishSocialSignupFallback(role, name);
  },
  async _finishSocialSignupFallback(role, name) {
    const { data: u } = await sb.auth.getUser();
    const user = u && u.user;
    if (!user) throw new Error('Sign in first');
    const row = await this.getProfileOrNull(user.id);
    if (!row) {
      // profiles_insert_self + the INSERT guard (migration-rls-hardening-3.sql) allow this own-row insert.
      const { error } = await sb.from('profiles').insert({ id: user.id, name: name || String(user.email || '').split('@')[0] || 'Lifter', email: user.email, user_type: role, coach_id: null });
      if (error) throw error;
    } else if (row.user_type === role || row.user_type === 'admin') {
      if (name && name !== row.name) await this.updateProfile(user.id, { name });
    } else {
      const e = new Error(role === 'coach'
        ? 'Coach accounts through Apple or Google switch on with the next update. For now, sign up as a coach with your email.'
        : 'This account is already set up as a ' + row.user_type + '.');
      e.notReady = true;
      throw e;
    }
    return { ok: true, user_type: role, fallback: true };
  },
  // Writes into the account's own metadata (what the email sign-up sends as options.data).
  async setUserMetadata(patch) {
    const { error } = await sb.auth.updateUser({ data: patch || {} });
    if (error) throw error;
  },

  // ---------- PROFILES ----------
  async getProfile(userId) {
    const { data, error } = await sb.from('profiles').select('*').in('id', [userId]);
    if (error) throw error;
    if (!data || !data.length) throw new Error('Profile not found for ' + userId);
    return data[0];
  },
  async updateProfile(userId, patch) {
    // Before a column's migration runs (instagram, tiktok) PostgREST names the
    // missing column: drop just that one, save the rest, and say so.
    const rest = Object.assign({}, patch);
    let { error } = await sb.from('profiles').update(rest).in('id', [userId]);
    let dropped = null;
    for (let i = 0; error && i < 2; i++) {
      const col = _missingCol(error, ['instagram', 'tiktok', 'directory_listed'].filter(c => c in rest));
      if (!col) break;
      delete rest[col]; dropped = col;
      ({ error } = await sb.from('profiles').update(rest).in('id', [userId]));
    }
    if (!error && dropped) {
      const e = new Error('Saved. ' + (dropped === 'directory_listed' ? 'Showing you in Find a coach switches on'
        : (dropped === 'tiktok' ? 'TikTok' : 'Instagram') + ' links switch on') + ' with the next update'); e.partial = true; e.dropped = dropped; throw e;
    }
    if (error) throw error;
  },
  // A coach takes a lifter off their roster (the lifter's coach_id becomes null; their training stays
  // theirs) through coach_release_lifter: a coach's direct update of the lifter's profile is refused
  // live (42501). Throws a plain-words Error; .notReady when this database doesn't have the function
  // yet, and then nothing has changed.
  // keep (D14, coach decisions 13 Dec 2026): true / false, the coach's answer for this lifter (coach_release_lifter's
  // two-argument form, row 110); left out, the one-argument form (the coach's standing choice on the server).
  async releaseLifter(athleteId, keep) {
    if (!athleteId) throw new Error('No lifter to remove');
    const { data, error } = await sb.rpc('coach_release_lifter', typeof keep === 'boolean' ? { p_athlete: athleteId, p_keep: keep } : { p_athlete: athleteId });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883' || /could not find the function|schema cache/i.test(String(error.message || ''))) {
        const e = new Error('Removing a lifter switches on with the next update. Nothing changed.'); e.notReady = true; e.cause = error; throw e;
      }
      throw error;
    }
    return data;
  },
  // ===== D14 (coach decisions, 13 Dec 2026): when a lifter leaves, the coach decides what they keep.
  // profiles.leaver_keeps_program (row 110): the coach's standing choice. Before the migration runs every read says
  // { ready: false } and the app offers no choice (it behaves as before).
  //   getLeaverKeeps(userId)        → { ready, keep }
  //   setLeaverKeeps(userId, keep)  → { ok, keep } | { ok: false, notReady?, error }   (saved only when the row says so)
  //   myCoachLeaverKeeps()          → true | false | null (no coach) | undefined (not ready / failed)
  async getLeaverKeeps(userId) {
    if (!userId) return { ready: false, keep: true };
    const { data, error } = await sb.from('profiles').select('leaver_keeps_program').eq('id', userId).maybeSingle();
    if (error || !data || typeof data.leaver_keeps_program !== 'boolean') return { ready: false, keep: true, error: error || null };
    return { ready: true, keep: data.leaver_keeps_program };
  },
  async setLeaverKeeps(userId, keep) {
    if (!userId || typeof keep !== 'boolean') return { ok: false, error: new Error('Nothing to save') };
    const { data, error } = await sb.from('profiles').update({ leaver_keeps_program: keep }).eq('id', userId).select('leaver_keeps_program').maybeSingle();
    if (error) return { ok: false, notReady: _isNotReady(error) || !!_missingCol(error, ['leaver_keeps_program']), error };
    if (!data || data.leaver_keeps_program !== keep) return { ok: false, error: new Error('Not saved') };
    return { ok: true, keep: data.leaver_keeps_program };
  },
  async myCoachLeaverKeeps() {
    try {
      const { data, error } = await sb.rpc('my_coach_leaver_keeps');
      if (error) return undefined;
      return typeof data === 'boolean' ? data : null;
    } catch (e) { return undefined; }
  },
  // ===== end D14
  async listCoaches() {
    // Public directory: safe columns only (migration-profiles-privacy.sql). Before
    // that migration runs the function doesn't exist and we fall back to the old read.
    const rpc = await sb.rpc('list_public_coaches');
    if (!rpc.error) return (rpc.data || []).map(mapDbProfileToCoach);
    const { data, error } = await sb.from('profiles').select('*').eq('user_type', 'coach');
    if (error) { console.warn('listCoaches', error); return []; }
    // Filter client-side (not .eq) so this works whether or not the
    // directory_hidden column exists yet — rows without it are visible.
    return (data || []).filter(r => !r.directory_hidden).map(mapDbProfileToCoach);
  },

  // ---------- COACH REQUESTS (coachless athlete → coach "request to join") ----------
  // Athlete files/refiles a request. Upsert on the (athlete_id, coach_id) unique
  // pair so re-requesting after a decline flips it back to 'pending' instead of
  // erroring. athlete_name is denormalised so the coach (who can't read an
  // unlinked athlete's profile) can show who's asking. See migration-coach-requests.sql.
  async createCoachRequest(athleteId, athleteName, coachId, note) {
    const row = {
      athlete_id: athleteId, coach_id: coachId,
      athlete_name: athleteName || 'An athlete', note: note || '',
      status: 'pending', updated_at: new Date().toISOString()
    };
    const { error } = await sb.from('coach_requests').upsert(row, { onConflict: 'athlete_id,coach_id' });
    if (error) throw error;
    return true;
  },
  // Athlete: my outstanding requests (drives the "Requested" button state).
  async listMyCoachRequests(athleteId) {
    const { data, error } = await sb.from('coach_requests').select('*').in('athlete_id', [athleteId]);
    if (error) { console.warn('listMyCoachRequests', error); return []; }
    return (data || []).map(mapDbCoachRequest);
  },
  // Coach: pending requests addressed to me (Roster-tab panel).
  async listCoachRequestsForCoach(coachId) {
    const { data, error } = await sb.from('coach_requests')
      .select('*').in('coach_id', [coachId]).eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (error) { console.warn('listCoachRequestsForCoach', error); return []; }
    return (data || []).map(mapDbCoachRequest);
  },
  // Coach accepts → SECURITY DEFINER links the athlete + marks accepted. Returns athlete uuid.
  async acceptCoachRequest(requestId) {
    const { data, error } = await sb.rpc('accept_coach_request', { request_id: requestId });
    if (error) throw error;
    return data;
  },
  // Coach declines → ordinary status UPDATE (allowed by coach_requests_update, its coach_id = auth.uid() arm; cr_coach_update before migration-rls-perf-2026-10-28.sql).
  async declineCoachRequest(requestId) {
    const { error } = await sb.from('coach_requests')
      .update({ status: 'declined', updated_at: new Date().toISOString() }).in('id', [requestId]);
    if (error) throw error;
    return true;
  },

  // Upload a profile picture for the current user. File lives at avatars/{user_id}/avatar.{ext}
  // and is publicly readable. Returns the public URL.
  async uploadAvatar(file, userId) {
    if (!file) throw new Error('No file given');
    if (!userId) throw new Error('Missing user id');
    // The avatars bucket takes 2 MB at most (migration-avatars-limits-2026-11-17.sql): say so before storage refuses
    // it with its own words (9 Dec audit TRUTH-16: this said 3 MB).
    if (file.size > 2 * 1024 * 1024) throw new Error('Image too large (max 2 MB)');
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = userId + '/avatar.' + ext;
    const { error: upErr } = await sb.storage.from('avatars').upload(path, file, {
      upsert: true,
      cacheControl: '3600',
      contentType: file.type || undefined
    });
    if (upErr) throw upErr;
    const { data } = sb.storage.from('avatars').getPublicUrl(path);
    // Cache-bust so the new image shows immediately
    const url = data.publicUrl + '?t=' + Date.now();
    // Persist URL on the profile
    await this.updateProfile(userId, { avatar_url: url });
    return url;
  },

  // ---------- ADMIN ----------
  // Paged (_readAll): PostgREST stops a read at 1,000 rows, and the logs and weigh-ins had .limit(500), so the admin
  // page's "Sets logged" could never pass 500 (audit 9 Dec TRUTH-29). A failed read is logged and gives [] as before.
  _adminRows(label, res, map) {
    if (res.error) { console.warn('admin ' + label, res.error); return []; }
    return map ? res.rows.map(map) : res.rows;
  },
  async listAllProfiles() {
    return this._adminRows('listAllProfiles', await _readAll('listAllProfiles', (c) => sb.from('profiles').select('*', c), { order: [['created_at', false]], count: false }));
  },
  async listAllInvites() {
    return this._adminRows('listAllInvites', await _readAll('listAllInvites', (c) => sb.from('invites').select('*', c), { order: [['created_at', false]], tiebreak: ['code'], count: false }), mapDbInvite);
  },
  async listAllPrograms() {
    return this._adminRows('listAllPrograms', await _readAll('listAllPrograms', (c) => sb.from('programs').select('*', c), { order: [['updated_at', false]], count: false }), mapDbProgram);
  },
  async listAllLogs() {
    return this._adminRows('listAllLogs', await _readAll('listAllLogs', (c) => sb.from('workout_logs').select('*', c), { order: [['date', false]], count: false }), mapDbLog);
  },
  async listAllBw() {
    return this._adminRows('listAllBw', await _readAll('listAllBw', (c) => sb.from('bodyweight').select('*', c), { order: [['date', false]], count: false }), mapDbBw);
  },
  async listAllGoals() {
    return this._adminRows('listAllGoals', await _readAll('listAllGoals', (c) => sb.from('goals').select('*', c), { tiebreak: ['athlete_id'], count: false }), mapDbGoals);
  },
  // Forwarded client-side errors (send-client-error edge fn → client_errors).
  // Admin-only read (migration-client-errors-admin-read.sql). Returns [] when
  // the table/policy/endpoint isn't live yet, so the Errors tab stays graceful.
  async listClientErrors(limit) {
    const { data, error } = await sb.from('client_errors')
      .select('*').order('received_at', { ascending: false }).limit(limit || 500);
    if (error) { console.warn('admin listClientErrors', error); return []; }
    return (data || []).map(mapDbClientError);
  },
  // The Feedback tab (admin.html): every row, newest first (RLS: admins read all). { rows, notReady, error }
  async listFeedbackAdmin(limit) {
    const { data, error } = await sb.from('feedback').select(_FB_COLS).order('created_at', { ascending: false }).limit(limit || 500);
    if (error) { if (!_isNotReady(error)) console.warn('admin listFeedback', error); return { rows: [], notReady: _isNotReady(error), error }; }
    return { rows: (data || []).map(mapDbFeedback) };
  },
  // Mark seen / done / new, or the owner's note. patch: { status?, adminNote? }. The table's guard stamps handled_at and
  // keeps everything else. → { ok, row } (RLS answering no row is { ok: false }: not an admin).
  async updateFeedbackAdmin(id, patch) {
    const row = {};
    if (patch && patch.status) row.status = patch.status;
    if (patch && 'adminNote' in patch) row.admin_note = Array.from(String(patch.adminNote || '').replace(/\p{Cs}/gu, '').trim()).slice(0, 2000).join('') || null;
    const { data, error } = await sb.from('feedback').update(row).eq('id', id).select(_FB_COLS).maybeSingle();
    if (error) return { ok: false, error };
    if (!data) return { ok: false, error: { message: 'Not updated (admins only)' } };
    return { ok: true, row: mapDbFeedback(data) };
  },
  // Club + post reports for the admin Reports tab (App Store 1.2: act on
  // reports). Admin read/delete policies live in migration-clubs-social.sql.
  // Returns { reports, posts: {id: post}, clubs: {id: club} }; empty pre-migration.
  async listClubReportsAdmin(limit) {
    const { data, error } = await sb.from('club_reports').select('*')
      .order('created_at', { ascending: false }).limit(limit || 200);
    if (error) { console.warn('admin listClubReports', error); return { reports: [], posts: {}, clubs: {} }; }
    const reports = (data || []).map(r => ({ id: r.id, clubId: r.club_id, postId: r.post_id || null,
      reportedUserId: r.reported_user_id || null, reporterId: r.reporter_id || null, reason: r.reason || '', createdAt: r.created_at,
      clubName: r.club_name || '', postSnapshot: r.post_snapshot ? mapDbClubPost(r.post_snapshot) : null }));
    const postIds = [...new Set(reports.map(r => r.postId).filter(Boolean))];
    const clubIds = [...new Set(reports.map(r => r.clubId).filter(Boolean))];
    const [pRes, cRes] = await Promise.all([
      postIds.length ? sb.from('club_posts').select('*').in('id', postIds) : Promise.resolve({ data: [] }),
      clubIds.length ? sb.from('clubs').select('*').in('id', clubIds) : Promise.resolve({ data: [] })
    ]);
    const posts = {}; ((pRes && pRes.data) || []).forEach(p => { posts[p.id] = mapDbClubPost(p); });
    const clubs = {}; ((cRes && cRes.data) || []).forEach(c => { clubs[c.id] = mapDbClub(c); });
    return { reports, posts, clubs };
  },
  async dismissClubReport(reportId) {
    const { error } = await sb.from('club_reports').delete().in('id', [reportId]);
    if (error) throw _clubErr(error);
  },
  async adminDeleteClubPost(postId) {
    const { data, error } = await sb.from('club_posts').delete().in('id', [postId]).select('id');
    if (error) throw _clubErr(error);
    if (!data || !data.length) throw new Error('Couldn\'t remove that post');
  },
  // ---------- ADMIN · CLUBS (migration-clubs-admin.sql) ----------
  // The admin Clubs tab: every club (public AND private), its members, pending
  // requests, bans and recent posts, plus edit / remove / allow back / delete.
  // Admin-only RLS lives in migration-clubs-admin.sql (all keyed on is_admin()).
  // Reads fail soft ([] / nulls) so the tab shows its setup state before the
  // migrations land. Writes .select() what they touched and treat 0 rows as a
  // failure: an RLS-filtered write returns no error, it just changes nothing.
  // Biggest first. Each club also carries ownerName (the owner's club display
  // name) as a fallback for when the owner's profile isn't in the admin cache.
  async listAllClubsAdmin() {
    const [cRes, oRes] = await Promise.all([
      sb.from('clubs').select('*')
        .order('member_count', { ascending: false }).order('created_at', { ascending: false }).limit(1000),
      sb.from('club_members').select('club_id, display_name').eq('role', 'owner').limit(1000)
    ]).catch(e => [{ error: e }, { error: e }]);
    if (!cRes || cRes.error) { console.warn('admin listAllClubs', cRes && cRes.error); return []; }
    const owners = {};
    ((oRes && !oRes.error && oRes.data) || []).forEach(m => { owners[m.club_id] = m.display_name || ''; });
    return (cRes.data || []).map(r => Object.assign(mapDbClub(r), { ownerName: owners[r.id] || '' }));
  },
  async listClubMembersAdmin(clubId) {
    const { data, error } = await sb.from('club_members').select('*').in('club_id', [clubId])
      .order('joined_at', { ascending: true });
    if (error) { console.warn('admin listClubMembers', error); return []; }
    return (data || []).map(mapDbClubMember);
  },
  // Newest first.
  async listClubPostsAdmin(clubId, limit = 50) {
    const { data, error } = await sb.from('club_posts').select('*').in('club_id', [clubId])
      .order('created_at', { ascending: false }).limit(limit || 50);
    if (error) { console.warn('admin listClubPosts', error); return []; }
    return (data || []).map(mapDbClubPost);
  },
  // Pending only, oldest first (declined rows only exist to hold the 7-day cooldown).
  async listClubRequestsAdmin(clubId) {
    const { data, error } = await sb.from('club_join_requests').select('*').in('club_id', [clubId])
      .eq('status', 'pending').order('created_at', { ascending: true });
    if (error) { console.warn('admin listClubRequests', error); return []; }
    return (data || []).map(mapDbClubRequest);
  },
  async listClubBansAdmin(clubId) {
    const { data, error } = await sb.from('club_bans').select('*').in('club_id', [clubId])
      .order('created_at', { ascending: false });
    if (error) { console.warn('admin listClubBans', error); return []; }
    return (data || []).map(r => ({ clubId: r.club_id, userId: r.user_id, displayName: r.display_name || 'Lifter',
      bannedBy: r.banned_by || null, createdAt: r.created_at }));
  },
  // Header counts for the Clubs tab (HEAD requests, no rows shipped). null = couldn't count.
  async clubActivityCountsAdmin(sinceIso) {
    const n = async (q) => { try { const { count, error } = await q; return error || count == null ? null : count; } catch (e) { return null; } };
    const [postsSince, openReports] = await Promise.all([
      n(sb.from('club_posts').select('id', { count: 'exact', head: true }).gte('created_at', sinceIso)),
      n(sb.from('club_reports').select('id', { count: 'exact', head: true }))
    ]);
    return { postsSince, openReports };
  },
  // Name / city / description / visibility only. clubs_guard freezes code /
  // owner / count regardless, and rotates the code on a public → private switch.
  // Lengths mirror the clubs CHECK constraints so the admin gets a plain message.
  async adminUpdateClub(clubId, patch) {
    const p = patch || {};
    const len = (s) => Array.from(s).length;   // code points, like Postgres char_length
    const row = {};
    if (p.name != null) {
      const v = String(p.name).trim();
      if (len(v) < 2 || len(v) > 60) throw new Error('The club name needs 2 to 60 characters');
      row.name = v;
    }
    if (p.city != null) {
      const v = String(p.city).trim();
      if (len(v) > 60) throw new Error('City can be 60 characters at most');
      row.city = v || null;
    }
    if (p.description != null) {
      const v = String(p.description).trim();
      if (len(v) > 280) throw new Error('About can be 280 characters at most');
      row.description = v || null;
    }
    if (p.visibility != null) {
      if (p.visibility !== 'public' && p.visibility !== 'private') throw new Error('Visibility must be public or private');
      row.visibility = p.visibility;
    }
    if (!Object.keys(row).length) throw new Error('Nothing to save');
    const { data, error } = await sb.from('clubs').update(row).in('id', [clubId]).select('*');
    if (error) throw _clubErr(error);
    if (!data || !data.length) throw new Error('Nothing was saved. The club may be gone, or sql/migration-clubs-admin.sql hasn\'t been run');
    return mapDbClub(data[0]);
  },
  // Never the owner (club_members_owner_stays refuses; delete the club instead).
  // The ban-on-remove trigger bans them from this club, banned_by = the admin.
  async adminRemoveClubMember(clubId, userId) {
    const { data, error } = await sb.from('club_members').delete()
      .in('club_id', [clubId]).in('user_id', [userId]).select('user_id');
    if (error) throw _clubErr(error);
    if (!data || !data.length) throw new Error('Nobody was removed. They may have left already, or sql/migration-clubs-admin.sql hasn\'t been run');
  },
  async adminUnbanClubMember(clubId, userId) {
    const { data, error } = await sb.from('club_bans').delete()
      .in('club_id', [clubId]).in('user_id', [userId]).select('user_id');
    if (error) throw _clubErr(error);
    if (!data || !data.length) throw new Error('No ban was lifted. It may be gone already, or sql/migration-clubs-admin.sql hasn\'t been run');
  },
  // Cascades members, posts, requests and bans. Reports stay (club_id → NULL, club_name kept).
  async adminDeleteClub(clubId) {
    const { data, error } = await sb.from('clubs').delete().in('id', [clubId]).select('id');
    if (error) throw _clubErr(error);
    if (!data || !data.length) throw new Error('Nothing was deleted. The club may be gone already, or sql/migration-clubs-admin.sql hasn\'t been run');
  },
  async listAthletesForCoach(coachId) {
    // RLS allows coach to read profiles where coach_id = auth.uid() — combined
    // with user_type filter, this returns only athletes coached by current user.
    // Filter on coach_id too: an admin who also coaches can read every profile,
    // and must still only load their own roster.
    // Paged (_readAll: past 1,000 lifters every row comes, once, in order).
    const res = await _readAll('listAthletesForCoach', (countOpt) => {
      const q = sb.from('profiles').select('*', countOpt).eq('user_type', 'athlete');
      return coachId ? q.eq('coach_id', coachId) : q;
    }, { count: false });
    if (res.error && !res.rows.length) {
      // No connection is not "no lifters": the boot opens this device's copy, or says it couldn't load
      // (coach.html's Try again), instead of a coach with a roster seeing "Bring in your first lifter".
      if (!res.status || /fetch|network|timed? ?out|load failed/i.test(String(res.error.message || ''))) {
        const e = new Error('The roster did not load: ' + (res.error.message || 'network')); e.transient = true; throw e;
      }
      console.warn('listAthletesForCoach', res.error); return _failedList(res.error);
    }
    return _listOf(res, mapDbProfileToAthlete);
  },

  // ---------- INVITES ----------
  async listInvites(coachId) {
    // RLS already filters to current coach's invites — no need for explicit eq
    const res = await _readAll('listInvites', (countOpt) => sb.from('invites').select('*', countOpt), { tiebreak: ['code'], count: false });
    if (res.error && !res.rows.length) { console.warn('listInvites', res.error); return _failedList(res.error); }
    return _listOf(res, mapDbInvite);
  },
  async addInvite(invite) {
    const { error } = await sb.from('invites').insert(mapJsInvite(invite));
    if (error) throw error;
    // The funnel (track.js): a coach's first invite, once per account; plain labels only (never the code or email).
    try { if (invite && invite.coachId && window.powaTrackOnce) powaTrackOnce('Lifter invited', 'user:' + invite.coachId, { role: 'coach' }); } catch (e) {}
  },
  async deleteInvite(code) {
    const { error } = await sb.from('invites').delete().eq('code', code);
    if (error) throw error;
  },

  // ---------- INVITE PROGRAMS (sql/migration-invite-program-2026-12-13.sql, WIDE-C05) ----------
  // A program written for an invited lifter: the builder's program under the id 'invite:CODE' (app.js inviteAid), saved
  // here (invite_programs), never to programs. Until the migration runs the read answers notReady and the app offers
  // nothing (inviteDraftsReady() stays false); no errors are shown.
  // → { ready, drafts: [program], landed: [{ code, name, lifterName, athleteId, programId, kept, landedAt }] }
  inviteDraftsReady() { return _inviteDraftsReady; },
  // The demo (?demo=1) reads no tables: it treats the migrations behind the features it shows as run, here, in the
  // flags the real reads set, so its screens go through the same gates (app.js inviteDraftsOn) and the same words.
  demoAssumeApplied() { _inviteDraftsReady = true; },
  async listInviteDrafts() {
    const { data, error } = await sb.from('invite_programs').select('*');
    if (error) {
      if (_isNotReady(error)) { _inviteDraftsReady = false; return { ready: false, drafts: [], landed: [] }; }
      console.warn('listInviteDrafts', error);
      return { ready: _inviteDraftsReady, failed: true, drafts: [], landed: [] };
    }
    _inviteDraftsReady = true;
    const rows = data || [];
    return {
      ready: true,
      drafts: rows.filter(r => !r.landed_at).map(mapDbInviteDraft),
      landed: rows.filter(r => r.landed_at && !r.coach_seen_at).map(r => ({ code: r.code, name: r.name || 'Program', lifterName: r.lifter_name || '',
        athleteId: r.landed_athlete || null, programId: r.landed_program || null, kept: r.landed_kept || null, landedAt: r.landed_at }))
    };
  },
  // The program saved to its invite (an upsert by code: the coach's own live invite, RLS). Same answer shape as
  // upsertProgram. A refusal (the invite was used, revoked or ran out meanwhile) throws e.inviteGone.
  async saveInviteDraft(prog) {
    const code = typeof inviteAidCode === 'function' ? inviteAidCode(prog && prog.athleteId) : '';
    if (!code) throw new Error('Not an invite');
    const row = { code, coach_id: prog.coachId, name: String(prog.name || 'Program').slice(0, 200), weeks: prog.weeks || [],
      maxes: prog.maxes && Object.keys(prog.maxes).length ? prog.maxes : null, set_fields: _cleanSfDef(prog.setFields) || null,
      lifter_name: String((typeof inviteLifterNameFor === 'function' && inviteLifterNameFor(code)) || '').slice(0, 80) };
    const { data, error } = await sb.from('invite_programs').upsert(row, { onConflict: 'code' }).select('code');
    if (error || !data || !data.length) {
      const e = error || new Error('The invite is no longer open');
      if (!error || String(error.code || '') === '42501' || /row-level security|violates/i.test(String(error.message || ''))) e.inviteGone = true;
      throw e;
    }
    return { rev: undefined, merged: false, tookSlot: null };
  },
  async deleteInviteDraft(code) {
    const { error } = await sb.from('invite_programs').delete().in('code', [code]);
    if (error && !_isNotReady(error)) throw error;
  },
  // The coach's name for an invited lifter, saved on its draft (only when one exists).
  async renameInviteDraft(code, name) {
    const { error } = await sb.from('invite_programs').update({ lifter_name: String(name || '').slice(0, 80) }).in('code', [code]);
    if (error && !_isNotReady(error)) throw error;
  },
  // Told once: the lifter (first open after joining) or the coach (it landed). Fails quiet.
  async inviteProgramSeen(code) {
    const { error } = await sb.rpc('invite_program_seen', { p_code: code });
    if (error && !_isNotReady(error)) console.warn('inviteProgramSeen', error);
    return !error;
  },
  // The lifter's notes: [{ code, name, coachName, kept }] (kept: their own program's name, now a past block). [] before.
  async lifterInvitePrograms() {
    const { data, error } = await sb.rpc('lifter_invite_programs');
    if (error) { if (!_isNotReady(error)) console.warn('lifterInvitePrograms', error); return []; }
    return (data || []).map(r => ({ code: r.code, name: r.name || 'Program', coachName: r.coach_name || 'Your coach', kept: r.kept || null }));
  },

  // ---------- REFERRALS ----------
  // >>> D11 REFERRALS (13 Dec 2026, sql/migration-referrals-2026-12-13.sql): the referrer reads my_referral_status()
  // (first name, when, one status word: joined / qualified / approved / not_counted) and my_referral_rewards() (each
  // reward's state, never the admin's notes). Direct reads of the two tables are taken away by that file; before it
  // runs, the old reads below answer (every referral 'joined', every claim as stored).
  async listMyReferrals(userId) {
    const rpc = await sb.rpc('my_referral_status');
    if (!rpc.error) return (rpc.data || []).map(r => ({ referredName: r.first_name || 'Someone', status: r.status || 'joined',
      createdAt: r.joined_at ? new Date(r.joined_at).getTime() : Date.now() }));
    if (!_isNotReady(rpc.error)) { console.warn('listMyReferrals', rpc.error); return []; }
    return this._listMyReferralsOld(userId);
  },
  async listMyRewardClaims(userId) {
    const rpc = await sb.rpc('my_referral_rewards');
    if (!rpc.error) return (rpc.data || []).map(r => ({ tierAt: r.tier_at, status: r.status || 'requested', outcome: r.outcome || null,
      grantedUntil: r.granted_until || null, seen: r.seen !== false, approvedCount: Number(r.approved_count) || 0,
      // row 113 (cash back for a coach who pays on the web); absent before it runs
      creditCents: r.credit_cents == null ? null : Number(r.credit_cents), creditCurrency: r.credit_currency || null,
      refundState: r.refund_state || null, refundedCents: r.refunded_cents == null ? null : Number(r.refunded_cents), refundedOn: r.refunded_on || null }));
    if (!_isNotReady(rpc.error)) { console.warn('listMyRewardClaims', rpc.error); return []; }
    return this._listMyRewardClaimsOld(userId);
  },
  async markReferralRewardsSeen() {
    const { error } = await sb.rpc('my_referral_rewards_seen');
    if (error && !_isNotReady(error)) console.warn('markReferralRewardsSeen', error);
  },
  // <<< D11 REFERRALS
  // RLS returns only rows where the current user is the referrer (or referred).
  async _listMyReferralsOld(userId) {
    const { data, error } = await sb.from('referrals')
      .select('*').in('referrer_id', [userId])
      .order('created_at', { ascending: false });
    if (error) { console.warn('listMyReferrals', error); return []; }
    return (data || []).map(mapDbReferral);
  },
  // Stamp the code that referred the current user onto their own profile.
  // A SECURITY DEFINER trigger resolves code → referrer and writes the
  // referrals row; the column is write-once, so calling this again is a no-op.
  // Self-referrals and unknown codes are ignored server-side.
  async applyReferral(userId, code) {
    if (!userId || !code) return;
    const { error } = await sb.from('profiles')
      .update({ referred_by_code: String(code).trim().toUpperCase() })
      .in('id', [userId]);
    if (error) throw error;
  },
  // Reward claims the current user has already made (RLS: own rows only). Before the 13 Dec file only.
  async _listMyRewardClaimsOld(userId) {
    const { data, error } = await sb.from('referral_reward_claims')
      .select('*').in('user_id', [userId])
      .order('tier_at', { ascending: true });
    if (error) { console.warn('listMyRewardClaims', error); return []; }
    return (data || []).map(mapDbRewardClaim);
  },
  // Claim a referral tier reward. A SECURITY DEFINER rpc counts the caller's OWN
  // referrals and refuses any tier they haven't earned (clients have no direct
  // INSERT policy). Idempotent server-side — re-claiming returns the same row.
  async claimReferralReward(tierAt) {
    const { data, error } = await sb.rpc('claim_referral_reward', { p_tier_at: tierAt });
    if (error) throw error;
    return Array.isArray(data) ? (data[0] ? mapDbRewardClaim(data[0]) : null)
                               : (data ? mapDbRewardClaim(data) : null);
  },

  // ---------- EMAIL PREFERENCES ----------
  // One row per user (RLS: own row only). Backs the weekly-digest opt-out (#19)
  // and product-email/unsubscribe prefs (#36). Absence of a row = opted in, so
  // a read miss returns sensible defaults rather than erroring.
  // opts.strict: a failed read throws, so Settings never paints every switch on from the defaults.
  async getEmailPrefs(userId, opts) {
    if (!userId) return mapDbEmailPrefs(null);
    const { data, error } = await sb.from('email_preferences')
      .select('*').in('user_id', [userId]).limit(1);
    if (error) { console.warn('getEmailPrefs', error); if (opts && opts.strict) throw error; return mapDbEmailPrefs(null); }
    return mapDbEmailPrefs((data && data[0]) || null);
  },
  // Toggle the caller's own flags. UPSERT so the first toggle creates the row
  // (WITH CHECK user_id = auth.uid() on both insert + update). Never touches
  // unsub_token (server default / stable). `patch` keys: weeklyDigest, productEmails.
  // `patch` keys: weeklyDigest, productEmails (email) + pushMessages,
  // pushFormChecks, pushProgram (#30). If the push_* columns don't exist yet
  // (migration-notification-prefs.sql not run), the upsert fails with a
  // column-missing error → we strip the push keys and retry with just the email
  // columns, so email prefs keep working before the notif migration lands
  // (same forward-compat pattern as the marketplace-category writes).
  // pushAlerts (coach alerts, migration-coach-alerts-2026-10-28.sql) works the same way: before that
  // migration the push_alerts key is dropped and the rest saved. When the only thing asked for is a
  // column that isn't there yet, it throws (notReady) so the switch goes back instead of saying "saved".
  async updateEmailPrefs(userId, patch) {
    if (!userId) throw new Error('No user');
    const full = { user_id: userId };
    if (typeof patch.weeklyDigest === 'boolean')   full.weekly_digest = patch.weeklyDigest;
    if (typeof patch.productEmails === 'boolean')  full.product_emails = patch.productEmails;
    if (typeof patch.pushMessages === 'boolean')   full.push_messages = patch.pushMessages;
    if (typeof patch.pushFormChecks === 'boolean') full.push_form_checks = patch.pushFormChecks;
    if (typeof patch.pushProgram === 'boolean')    full.push_program = patch.pushProgram;
    if (typeof patch.pushAlerts === 'boolean')     full.push_alerts = patch.pushAlerts;
    // The weekly report's schedule (coaches): a day, an hour, the device's time zone.
    if (patch.reportDay === 'sun' || patch.reportDay === 'mon') full.report_day = patch.reportDay;
    if (Number.isInteger(patch.reportHour) && patch.reportHour >= 0 && patch.reportHour <= 23) full.report_hour = patch.reportHour;
    if (typeof patch.tz === 'string' && /^[A-Za-z0-9_+\/-]{1,64}$/.test(patch.tz)) full.tz = patch.tz;
    const asked = Object.keys(full).filter(k => k !== 'user_id');
    let row = full;
    let res = await sb.from('email_preferences')
      .upsert(row, { onConflict: 'user_id' }).select('*').limit(1);
    for (let i = 0; i < 3 && res.error; i++) {
      const msg = String(res.error.message || '');
      const drop = /report_day|report_hour|report_sent_week|'tz'|\btz\b/.test(msg) && ('report_day' in row || 'report_hour' in row || 'tz' in row) ? ['report_day', 'report_hour', 'tz']
        : /push_alerts/.test(msg) && 'push_alerts' in row ? ['push_alerts']
        : /push_(messages|form_checks|program|alerts)/.test(msg) ? ['push_messages', 'push_form_checks', 'push_program', 'push_alerts'] : null;
      if (!drop) break;
      row = Object.assign({}, row);
      drop.forEach(k => { delete row[k]; });
      if (!asked.some(k => k in row)) { const e = new Error('That switch turns on with the next update'); e.notReady = true; throw e; }
      res = await sb.from('email_preferences')
        .upsert(row, { onConflict: 'user_id' }).select('*').limit(1);
    }
    if (res.error) throw res.error;
    return mapDbEmailPrefs((res.data && res.data[0]) || row);
  },

  // One-click email unsubscribe by token (#36). UNAUTHENTICATED — powers
  // unsubscribe.html, which the footer link in every email points at. The
  // `unsub_token` is the capability; the `unsubscribe` edge function (Verify
  // JWT OFF) resolves it server-side via the service role. Pass `set` to
  // mutate ({ weeklyDigest?, productEmails? }) or omit it to just read state.
  // Always resolves to { ok, weeklyDigest?, productEmails?, reason? } — never
  // throws, so the landing page can render a friendly state on any failure.
  async unsubscribeEmail(token, set) {
    try {
      const body = { token: String(token || '') };
      if (set && typeof set === 'object') body.set = set;
      const { data, error } = await sb.functions.invoke('unsubscribe', { body });
      if (error) {
        let reason = error.message || String(error);
        try {
          if (error.context && typeof error.context.clone === 'function') {
            const b = await error.context.clone().json();
            if (b && (b.reason || b.error)) reason = b.reason || b.error;
          }
        } catch (_) {}
        return { ok: false, reason };
      }
      if (data && data.ok) {
        return { ok: true, weeklyDigest: data.weeklyDigest !== false, productEmails: data.productEmails !== false };
      }
      return { ok: false, reason: (data && (data.reason || data.error)) || 'unavailable' };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e) };
    }
  },

  // ---------- LEADERBOARD ----------
  // Public, opt-in DOTS board. Every row exists only because its owner published
  // it (publishing IS the opt-in; deleting IS the opt-out) and every column is one
  // the owner chose to share — so anon + authenticated read all rows. profiles is
  // never exposed; this denormalised projection is read instead (same pattern as
  // program_reviews). Ordered by DOTS desc (indexed).
  async listLeaderboard(opts = {}) {
    const filtered = (q) => (opts.sex === 'male' || opts.sex === 'female' ? q.eq('sex', opts.sex) : q);
    if (!opts.limit) {
      // The whole board: paged, as a read past 1,000 rows would stop there (audit 9 Dec TRUTH-29).
      const res = await _readAll('listLeaderboard', (countOpt) => filtered(sb.from('leaderboard_entries').select('*', countOpt)),
        { order: [['dots', false]], tiebreak: ['user_id'], count: false });
      if (res.error) { console.warn('listLeaderboard', res.error); return []; }
      return res.rows.map(mapDbLeaderboardEntry);
    }
    const { data, error } = await filtered(sb.from('leaderboard_entries').select('*').order('dots', { ascending: false })).limit(opts.limit);
    if (error) { console.warn('listLeaderboard', error); return []; }
    return (data || []).map(mapDbLeaderboardEntry);
  },
  // D42: how many lifters are on the board, a head-only count (no rows travel); null when it can't be read.
  async leaderboardCount() {
    try {
      const { count, error } = await sb.from('leaderboard_entries').select('user_id', { count: 'exact', head: true });
      if (error) { console.warn('leaderboardCount', error); return null; }
      return typeof count === 'number' && count >= 0 ? count : null;
    } catch (e) { return null; }
  },
  // The current user's own row, or null if they haven't opted in.
  async myLeaderboardEntry(userId) {
    if (!userId) return null;
    const { data, error } = await sb.from('leaderboard_entries')
      .select('*').in('user_id', [userId]).limit(1);
    if (error) { console.warn('myLeaderboardEntry', error); return null; }
    return data && data[0] ? mapDbLeaderboardEntry(data[0]) : null;
  },
  // Publish / refresh the caller's row. UPDATE-then-INSERT (RLS-safe upsert: the
  // UPDATE path succeeds for an existing row where a plain INSERT-with-CHECK can
  // trip RLS). user_id must equal auth.uid() per the owner-only write policies.
  async upsertLeaderboardEntry(entry) {
    const row = mapJsLeaderboardEntry(entry);
    const { data: upd, error: uErr } = await sb.from('leaderboard_entries')
      .update(row).in('user_id', [entry.userId]).select();
    if (uErr) throw uErr;
    if (upd && upd.length) return mapDbLeaderboardEntry(upd[0]);
    const { data: ins, error: iErr } = await sb.from('leaderboard_entries')
      .insert(row).select();
    if (iErr) throw iErr;
    return ins && ins[0] ? mapDbLeaderboardEntry(ins[0]) : null;
  },
  // Leave the board. RLS lets a caller delete only their own row.
  async removeLeaderboardEntry(userId) {
    const { error } = await sb.from('leaderboard_entries')
      .delete().in('user_id', [userId]);
    if (error) throw error;
  },

  // ---------- CLUBS (migration-clubs.sql) ----------
  // Reads fail soft (null / []) so the Club tab falls back to its join screen
  // before the migration lands; writes throw a readable Error (see _clubErr).
  // UUID columns are filtered with .in(col, [id]), same as the leaderboard.
  // No club is null; a read that failed (a weak signal) throws, so a pull to refresh keeps the club on screen
  // (clubs.js reloadClub) instead of the join screen. Before the migration (no club tables): null.
  async getMyClub(userId) {
    if (!userId) return null;
    const failed = (error) => {
      if (_isNotReady(error)) return null;
      const e = new Error('Your club did not load: ' + ((error && error.message) || 'network')); e.transient = true; throw e;
    };
    const { data: mine, error } = await sb.from('club_members').select('club_id, role').in('user_id', [userId]).limit(1);
    if (error) return failed(error);
    if (!mine || !mine[0]) return null;
    const clubId = mine[0].club_id;
    const [cRes, mRes] = await Promise.all([
      sb.from('clubs').select('*').in('id', [clubId]).limit(1),
      sb.from('club_members').select('*').in('club_id', [clubId])
    ]);
    if (cRes.error) return failed(cRes.error);
    if (!cRes.data || !cRes.data[0]) return null;
    if (mRes.error) return failed(mRes.error);   // a club with nobody on its board is not what's there
    return { club: mapDbClub(cRes.data[0]), role: mine[0].role, members: (mRes.data || []).map(mapDbClubMember) };
  },
  async listPublicClubs(opts = {}) {
    let q = sb.from('clubs').select('*').eq('visibility', 'public')
      .order('member_count', { ascending: false }).limit(opts.limit || 30);
    // .or() takes a filter STRING — strip the characters that would break out of it.
    const s = String(opts.search || '').replace(/[%,()*\\]/g, ' ').trim();
    if (s) q = q.or('name.ilike.%' + s + '%,city.ilike.%' + s + '%');
    const { data, error } = await q;
    if (error) { console.warn('listPublicClubs', error); return []; }
    return (data || []).map(mapDbClub);
  },
  async createClub(fields) {
    const { data, error } = await sb.rpc('create_club', {
      p_name: fields.name, p_city: fields.city || null, p_description: fields.description || null,
      p_visibility: fields.visibility === 'private' ? 'private' : 'public', p_display_name: fields.displayName || null
    });
    if (error) throw _clubErr(error);
    return mapDbClub(Array.isArray(data) ? data[0] : data);
  },
  async joinClub(code, displayName) {
    const { data, error } = await sb.rpc('join_club', { p_code: String(code || '').trim().toUpperCase(), p_display_name: displayName || null });
    if (error) throw _clubErr(error);
    // A wrong code comes back empty (NULL), not as an error (see migration-clubs-social-2).
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !row.id) throw new Error('No club with that code');
    return mapDbClub(row);
  },
  async leaveClub(userId) {
    const { error } = await sb.from('club_members').delete().in('user_id', [userId]);
    if (error) throw _clubErr(error);
  },
  // The caller's own shared stats row (RLS: self-update only; club/role are trigger-guarded).
  async updateMyClubStats(userId, stats) {
    const row = mapJsClubStats(stats);
    let { error } = await sb.from('club_members').update(row).in('user_id', [userId]);
    // Columns that arrive with later migrations: drop whichever one isn't there yet.
    const optional = ['instagram', 'tiktok', 'week_points', 'week_prs', 'week_hard_sets', 'improve_pct', 'season_id', 'season_points', 'prev_season_points'];
    for (let i = 0; error && i < optional.length; i++) {
      const col = _missingCol(error, optional.filter(c => c in row));
      if (!col) break;
      delete row[col];
      ({ error } = await sb.from('club_members').update(row).in('user_id', [userId]));
    }
    if (error) { console.warn('updateMyClubStats', error); return false; }
    return true;
  },
  async updateClub(clubId, patch) {
    const row = {};
    if (patch.name != null) row.name = String(patch.name).trim();
    if (patch.city != null) row.city = String(patch.city).trim() || null;
    if (patch.description != null) row.description = String(patch.description).trim() || null;
    if (patch.visibility) row.visibility = patch.visibility === 'private' ? 'private' : 'public';
    const { data, error } = await sb.from('clubs').update(row).in('id', [clubId]).select();
    if (error) throw _clubErr(error);
    return data && data[0] ? mapDbClub(data[0]) : null;
  },
  async removeClubMember(clubId, userId) {
    const { error } = await sb.from('club_members').delete().in('club_id', [clubId]).in('user_id', [userId]);
    if (error) throw _clubErr(error);
  },
  async deleteClub(clubId) {
    const { error } = await sb.from('clubs').delete().in('id', [clubId]);
    if (error) throw _clubErr(error);
  },
  async reportClub(clubId, reporterId, reason) {
    const { error } = await sb.from('club_reports').insert({ club_id: clubId, reporter_id: reporterId, reason: String(reason || '').slice(0, 500) });
    if (error) throw _clubErr(error);
  },

  // ---------- CLUBS v2 (migration-clubs-social.sql) ----------
  // Directory: public AND private clubs (cards only, never codes or members),
  // with the caller's status. Before the migration lands it falls back to the
  // v1 public-only read, so the join screen still lists something.
  async searchClubs(query, limit) {
    const { data, error } = await sb.rpc('search_clubs', { p_query: query || null, p_limit: limit || 30 });
    if (error) {
      const list = await this.listPublicClubs({ search: query, limit: limit || 30 });
      return list.map(c => Object.assign({}, c, { myStatus: null, legacy: true }));
    }
    return (data || []).map(r => ({
      id: r.id, name: r.name, city: r.city || '', description: r.description || '',
      visibility: r.visibility || 'public', memberCount: r.member_count || 0, myStatus: r.my_status || null
    }));
  },
  // 'joined' (public) | 'requested' (private) | 'member' (already in it).
  async joinOrRequestClub(clubId, displayName, message) {
    const { data, error } = await sb.rpc('join_or_request_club', { p_club: clubId, p_display_name: displayName || null, p_message: message || null });
    if (error) throw _clubErr(error, 'Finding clubs needs one more update. Use a club code for now.');
    return Array.isArray(data) ? data[0] : data;
  },
  async cancelClubRequest(clubId, userId) {
    const { error } = await sb.from('club_join_requests').delete().in('club_id', [clubId]).in('user_id', [userId]);
    if (error) throw _clubErr(error);
  },
  // Owner/admin: who's waiting. [] before the migration (fails soft).
  async listClubRequests(clubId) {
    const { data, error } = await sb.from('club_join_requests').select('*').in('club_id', [clubId])
      .eq('status', 'pending').order('created_at', { ascending: true });
    if (error) return [];
    return (data || []).map(mapDbClubRequest);
  },
  // 'accepted' | 'declined' | 'stale' (they joined another club meanwhile).
  async respondClubRequest(requestId, accept) {
    const { data, error } = await sb.rpc('respond_club_request', { p_request: requestId, p_accept: !!accept });
    if (error) throw _clubErr(error);
    return Array.isArray(data) ? data[0] : data;
  },
  // Newest first. null = the feed isn't switched on yet (pre-migration); a read that failed throws (the callers
  // catch it: a pull to refresh keeps the posts it has).
  async listClubPosts(clubId, opts = {}) {
    let q = sb.from('club_posts').select('*').in('club_id', [clubId])
      .order('created_at', { ascending: false }).limit(opts.limit || 40);
    if (opts.before) q = q.lt('created_at', opts.before);
    const { data, error } = await q;
    if (error) {
      if (_isNotReady(error)) return null;
      console.warn('listClubPosts', error);
      throw new Error('The club feed did not load: ' + (error.message || 'network'));
    }
    return (data || []).map(mapDbClubPost);
  },
  async createClubPost(post) {
    const { data, error } = await sb.from('club_posts').insert(mapJsClubPost(post)).select('*');
    if (error) throw _clubErr(error, 'The club feed isn\'t switched on yet.');
    return data && data[0] ? mapDbClubPost(data[0]) : null;
  },
  // .select() so a delete RLS quietly skipped (0 rows) reads as a failure, not "deleted".
  async deleteClubPost(postId) {
    const { data, error } = await sb.from('club_posts').delete().in('id', [postId]).select('id');
    if (error) throw _clubErr(error);
    if (!data || !data.length) throw new Error('Couldn\'t delete that post');
  },
  // Owner/admin: a fresh join code (the old one stops working).
  async rotateClubCode(clubId) {
    const { data, error } = await sb.rpc('rotate_club_code', { p_club: clubId });
    if (error) throw _clubErr(error, 'This needs the latest club update.');
    return Array.isArray(data) ? data[0] : data;
  },
  // Owner/admin: lifters removed from the club (they can't rejoin until let back).
  async listClubBans(clubId) {
    const { data, error } = await sb.from('club_bans').select('*').in('club_id', [clubId]).order('created_at', { ascending: false });
    if (error) return [];
    return (data || []).map(r => ({ clubId: r.club_id, userId: r.user_id, displayName: r.display_name || 'Lifter', createdAt: r.created_at }));
  },
  async unbanClubMember(clubId, userId) {
    const { data, error } = await sb.from('club_bans').delete().in('club_id', [clubId]).in('user_id', [userId]).select('user_id');
    if (error) throw _clubErr(error);
    if (!data || !data.length) throw new Error('Couldn\'t update that');
  },
  async reportClubPost(post, reporterId, reason) {
    const { error } = await sb.from('club_reports').insert({
      club_id: post.clubId, post_id: post.id, reported_user_id: post.userId,
      reporter_id: reporterId, reason: String(reason || '').slice(0, 500)
    });
    if (error) throw _clubErr(error);
  },
  // Block: their posts drop out of your feed (enforced by the club_posts RLS).
  // Live feed: new posts in this club as they land (club_posts is on the
  // supabase_realtime publication; RLS still decides who receives what, so
  // non-members and blockers get nothing). Returns an unsubscribe fn or null.
  subscribeClubPosts(clubId, onInsert) {
    if (!clubId || typeof onInsert !== 'function') return null;
    try {
      const ch = sb.channel('clubposts:' + clubId + ':' + Math.random().toString(36).slice(2, 8))
        .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'club_posts', filter: 'club_id=eq.' + clubId },
          payload => { try { onInsert(mapDbClubPost(payload.new)); } catch (e) { console.warn('subscribeClubPosts cb', e); } })
        .subscribe();
      return () => { try { sb.removeChannel(ch); } catch (e) {} };
    } catch (e) { console.warn('subscribeClubPosts', e); return null; }
  },
  async blockLifter(blockerId, blockedId) {
    const { error } = await sb.from('club_blocks')
      .upsert({ blocker_id: blockerId, blocked_id: blockedId }, { onConflict: 'blocker_id,blocked_id', ignoreDuplicates: true });
    if (error) throw _clubErr(error);
  },

  // ---------- CLUB TRAINING BUDDIES (migration-boards-tiktok.sql) ----------
  // RLS only returns rows I'm in; writes are RPCs (one buddy each, blocks respected,
  // one nudge per 12 h). Reads fail soft to [] before the migration runs.
  async listMyBuddies() {
    const { data, error } = await sb.from('club_buddies').select('*');
    if (error) return [];
    return (data || []).map(mapDbBuddy);
  },
  async requestBuddy(buddyId) {
    const { data, error } = await sb.rpc('request_club_buddy', { p_buddy: buddyId });
    if (error) throw _clubErr(error, 'Training buddies switch on with the next update.');
    return Array.isArray(data) ? data[0] : data;   // 'pending' | 'active'
  },
  async respondBuddy(id, accept) {
    const { data, error } = await sb.rpc('respond_club_buddy', { p_id: id, p_accept: !!accept });
    if (error) throw _clubErr(error, 'Training buddies switch on with the next update.');
    return Array.isArray(data) ? data[0] : data;   // 'active' | 'declined' | 'taken'
  },
  async endBuddy() {
    const { error } = await sb.rpc('end_club_buddy');
    if (error) throw _clubErr(error, 'Training buddies switch on with the next update.');
  },
  // The buddy's id when a nudge went out; null when I already nudged in the last 12 hours.
  async nudgeBuddy() {
    const { data, error } = await sb.rpc('nudge_club_buddy');
    if (error) throw _clubErr(error, 'Training buddies switch on with the next update.');
    return (Array.isArray(data) ? data[0] : data) || null;
  },

  // ---------- PROGRAMS ----------
  async listProgramsForAthlete(athleteId) {
    // RLS gives athlete access to their own program only (or coach to programs they coach).
    // Use .in() instead of .eq() — .eq() fails on UUID columns with RLS in this project.
    const res = await _readAll('listProgramsForAthlete', (countOpt) => sb.from('programs').select('*', countOpt).in('athlete_id', [athleteId]), { count: false });
    if (res.error && !res.rows.length) { console.warn('listProgramsForAthlete', res.error); return []; }
    return res.rows.map(mapDbProgram);
  },
  async listProgramsForCoach(coachId) {
    // RLS already filters to current coach's programs. No need for explicit filter.
    const res = await _readAll('listProgramsForCoach', (countOpt) => sb.from('programs').select('*', countOpt), { count: false });
    if (res.error && !res.rows.length) { console.warn('listProgramsForCoach', res.error); return []; }
    return res.rows.map(mapDbProgram);
  },
  // Compare-and-swap: the save carries the rev it was edited from. When the row has moved on
  // (another device, the coach, the lifter's set log), the server says powa_rev_conflict; we fetch
  // the new copy, merge both edits (app.js mergeProgramVersions) and save again. Never a silent
  // overwrite. Before the migration (no rev column) it's the old plain save.
  // opts.takeSlot: the coach said Send to moving their lifter's own program to past blocks (REV-S01).
  async upsertProgram(prog, opts) {
    if (!prog || !prog.id) return;
    // WIDE-C05: an invited lifter's program goes to its invite, never to programs (app.js inviteAid).
    if (typeof isInviteAid === 'function' && isInviteAid(prog.athleteId)) return this.saveInviteDraft(prog);
    const sentJson = _progSnap(prog);
    let base = prog._base || this.programBase(prog.id);
    let mine = { id: prog.id, athleteId: prog.athleteId, coachId: prog.coachId, name: prog.name, weeks: prog.weeks, maxes: prog.maxes, rev: prog.rev, setFields: prog.setFields,
      startsOn: prog.startsOn, meetDate: prog.meetDate };
    let merged = false, rev, tries = 0, lastSent = sentJson, slotTried = false, tookSlot = null;
    for (;;) {
      if (++tries > 8) throw new Error('Could not save the program: it kept changing. Try again');
      const row = mapJsProgram(mine);
      // What this attempt sends, as text now: mine.weeks may be the Store's own (still being edited).
      lastSent = _progSnap(mine);
      // Postgres upsert runs INSERT-with-CHECK + UPDATE: athletes can't pass the INSERT policy
      // (coach-only). So: UPDATE first; if no row hit, INSERT.
      const res = await sb.from('programs').update(row).in('id', [prog.id]).select(_noProgramRev ? 'id' : 'id, rev');
      if (res.error && 'maxes' in row && _missingCol(res.error, ['maxes'])) { _noProgramMaxes = true; continue; }   // save without it
      if (res.error && 'set_fields' in row && _missingCol(res.error, ['set_fields'])) { _noSetFields = true; continue; }   // set fields stay on this device
      if (res.error && !_noProgramRev && _missingCol(res.error, ['rev'])) { _noProgramRev = true; continue; }
      if (res.error && !_noProgramDates && _missingCol(res.error, ['starts_on', 'meet_date'])) { _noProgramDates = true; continue; }
      if (res.error && _isRevConflict(res.error) && tries <= 5) {
        const theirs = await this.getProgramRow(prog.id);
        if (!theirs) throw res.error;
        // The block was replaced on another device (a template, an import: no week in common): this copy is never
        // merged into the new one (REV-C10). The caller says so; nothing is queued.
        if (typeof programReplayPlan === 'function' && base && programReplayPlan({ _base: base, weeks: mine.weeks }, theirs).action === 'replaced') {
          const e = new Error('The block was replaced on another device'); e.blockReplaced = true; throw e;
        }
        const m = typeof mergeProgramVersions === 'function' ? mergeProgramVersions(base, mine, theirs) : mine;
        mine = Object.assign({}, mine, { name: m.name, weeks: m.weeks, maxes: m.maxes, rev: theirs.rev }, _mergeProgDates(base, mine, theirs));
        base = { name: theirs.name, weeks: theirs.weeks, maxes: theirs.maxes, startsOn: _isoOrNull(theirs.startsOn), meetDate: _isoOrNull(theirs.meetDate) };
        merged = true;
        continue;
      }
      if (res.error) throw res.error;
      if (res.data && res.data.length) { if (res.data[0].rev != null) rev = Number(res.data[0].rev); break; }
      // No existing row: try INSERT (only the coach can succeed here per RLS)
      const insertRes = await sb.from('programs').insert(row);
      if (insertRes.error && 'maxes' in row && _missingCol(insertRes.error, ['maxes'])) { _noProgramMaxes = true; continue; }
      if (insertRes.error && 'set_fields' in row && _missingCol(insertRes.error, ['set_fields'])) { _noSetFields = true; continue; }
      if (insertRes.error && !_noProgramRev && _missingCol(insertRes.error, ['rev'])) { _noProgramRev = true; continue; }
      if (insertRes.error && !_noProgramDates && _missingCol(insertRes.error, ['starts_on', 'meet_date'])) { _noProgramDates = true; continue; }
      // WALK2-F1: the lifter's one program slot holds a program of their own (a training log, a shelf or bought
      // program, a block kept from an old coach), which their coach can't see. REV-S01 (review 10 Dec): nothing is
      // moved until the coach says Send. Without opts.takeSlot this only asks the server what is there
      // (coach_program_slot: its name, nothing else) and throws e.needsConfirm + e.ownName for the coach's question;
      // with it (the coach said Send), coach_take_program_slot keeps the lifter's program as their own past block
      // (all of it, theirs only) and this insert goes again; tookSlot.blockId is what an Undo gives back. Before
      // migration-review-fixes-2026-12-10 runs (no coach_program_slot) nothing is taken: the save is refused for good,
      // as e.slotTaken (the first take-slot function dropped an unlogged program with no copy). Never queued as "no
      // connection", never said as saved.
      if (insertRes.error && _isSlotTaken(insertRes.error)) {
        const uidNow = await this.getUserId();
        let st = null, rpcErr = null, own = null;
        if (!slotTried && uidNow && mine.coachId === uidNow && mine.athleteId !== uidNow) {
          slotTried = true;
          const q = await sb.rpc('coach_program_slot', { p_athlete: mine.athleteId });
          rpcErr = q.error || null;
          own = rpcErr ? null : ((Array.isArray(q.data) ? q.data[0] : q.data) || {});
          if (own && (own.status === 'free' || own.status === 'mine')) continue;   // it changed meanwhile: insert again
          if (own && own.status === 'lifter_own' && opts && opts.takeSlot) {
            const t = await sb.rpc('coach_take_program_slot', { p_athlete: mine.athleteId });
            rpcErr = t.error || null;
            st = rpcErr ? null : ((Array.isArray(t.data) ? t.data[0] : t.data) || {});
            if (st && (st.status === 'taken' || st.status === 'free')) { tookSlot = { blockId: st.block_id || null, ownName: own.name || '' }; continue; }
          }
        }
        const e = new Error('The lifter already has a program of their own');
        e.slotTaken = true;
        e.notReady = !!(rpcErr && _isNotReady(rpcErr));
        e.needsArchive = !!(st && st.status === 'needs_archive');
        e.needsConfirm = !!(own && own.status === 'lifter_own' && !(opts && opts.takeSlot));
        e.ownName = (own && own.name) || '';
        // REV-C07: the lifter left this coach (the release trigger made the row theirs): not a missing update.
        e.notYourLifter = !!(rpcErr && (String(rpcErr.code || '') === '42501' || /not your lifter/i.test(String(rpcErr.message || ''))));
        throw e;
      }
      if (insertRes.error) throw insertRes.error;
      if (!_noProgramRev) rev = typeof row.rev === 'number' ? row.rev : 0;
      break;
    }
    if (_noSetFields && prog.setFields !== undefined) _sfDefLocal(prog.id, _cleanSfDef(prog.setFields));
    // The base is what reached the server, not the live object (edits typed meanwhile aren't on it).
    const written = JSON.parse(lastSent);
    _rememberProgBase(Object.assign({ id: prog.id, startsOn: mine.startsOn, meetDate: mine.meetDate }, written), typeof rev === 'number' ? rev : undefined);
    // The dates a merge settled on (another device's calendar drag) come back with it, so the
    // next save from this copy doesn't carry the old ones again.
    const dates = {};
    if (merged) { if (mine.startsOn !== undefined) dates.startsOn = _isoOrNull(mine.startsOn); if (mine.meetDate !== undefined) dates.meetDate = _isoOrNull(mine.meetDate); }
    if (typeof programWriteLanded === 'function') programWriteLanded(prog, sentJson, written, rev, merged, dates);
    else if (typeof rev === 'number') prog.rev = rev;
    return { rev, merged, tookSlot };
  },
  // WALK2-F1: a save refused because the lifter's one program slot is taken (programs.athlete_id is unique).
  isSlotTaken(e) { return !!(e && (e.slotTaken || _isSlotTaken(e))); },
  // REV-C01: the coach's Undo after taking the slot: their program leaves it and the lifter's own goes back as it was
  // (coach_give_back_program_slot). → { status: 'restored' | 'gone' | 'slot_taken' | 'logged' | 'error' }.
  async giveBackProgramSlot(blockId) {
    if (!blockId) return { status: 'gone' };
    const { data, error } = await sb.rpc('coach_give_back_program_slot', { p_block: blockId });
    if (error) { console.warn('giveBackProgramSlot', error); return { status: 'error', error }; }
    return (Array.isArray(data) ? data[0] : data) || { status: 'error' };
  },
  // REV-S01: the lifter's own programs their coach moved to past blocks, not yet told: [{ id, name, coachName }].
  // Before the migration: [] (nothing was moved that way).
  async movedBlockNotes() {
    const { data, error } = await sb.rpc('lifter_moved_blocks');
    if (error) { if (!_isNotReady(error)) console.warn('movedBlockNotes', error); return []; }
    return (data || []).map(r => ({ id: r.id, name: r.name || 'Program', coachName: r.coach_name || 'Your coach' }));
  },
  async markMovedBlockSeen(id) {
    const { error } = await sb.rpc('lifter_moved_block_seen', { p_block: id });
    if (error) console.warn('markMovedBlockSeen', error);
    return !error;
  },
  async getProgramRow(id) {
    const { data, error } = await sb.from('programs').select('*').in('id', [id]).limit(1);
    if (error) throw error;
    return data && data[0] ? mapDbProgram(data[0]) : null;
  },
  // The version this device last read or wrote (null when unknown, e.g. a cold offline open).
  programBase(id) { try { return _progBase[id] ? Object.assign(JSON.parse(_progBase[id]), _progDatesBase[id] || {}) : null; } catch (e) { return null; } },
  rememberProgramBase(p) { _rememberProgBase(p); },
  // True once a save found no programs.starts_on / meet_date (the calendar migration hasn't run).
  programDatesMissing() { return _noProgramDates; },
  // A set patch landed with the next rev: the remembered copy gets the same patch.
  patchProgramBase(id, path, patch, rev) {
    const b = this.programBase(id);
    if (!b || typeof _findProgramSet !== 'function') return;
    if (typeof rev === 'number' && typeof _progBaseRev[id] === 'number' && rev <= _progBaseRev[id]) return;   // already in it
    const s = _findProgramSet(b, path);
    if (!s) { delete _progBase[id]; delete _progBaseRev[id]; return; }
    applySetPatch(s, patch);
    _progBase[id] = _progSnap(b);
    if (typeof rev === 'number') _progBaseRev[id] = rev;
  },
  // One set logged / un-logged (log_program_set): the new rev, or null when the set isn't there.
  // Throws { notReady } before the migration runs; any other throw = offline (the outbox retries).
  async logProgramSet(programId, path, patch) {
    const { data, error } = await sb.rpc('log_program_set', { p_program_id: programId, p_path: (path || []).map(String), p_patch: patch });
    if (error) {
      if (_isNotReady(error)) { const e = new Error('log_program_set is not there yet'); e.notReady = true; throw e; }
      // 22023: the server refused the patch's shape (a field or a type). Retrying can't help.
      if (error.code === '22023') { const e = new Error(error.message || 'bad set patch'); e.badPatch = true; throw e; }
      throw error;
    }
    const v = Array.isArray(data) ? data[0] : data;
    return v == null ? null : Number(v);
  },
  // The lifter's kg / lb on their profile ('kg' | 'lbs'). Quiet before the migration.
  async setMyUnit(unit) {
    const uid = await this.getUserId();
    if (!uid) return { ok: false };
    const { error } = await sb.from('profiles').update({ unit: unit === 'lbs' || unit === 'lb' ? 'lb' : 'kg' }).in('id', [uid]);
    if (error) return { ok: false, notReady: _isNotReady(error) || !!_missingCol(error, ['unit']), error };
    return { ok: true };
  },
  async deleteProgram(id) {
    if (typeof inviteAidCode === 'function' && inviteAidCode(id)) return this.deleteInviteDraft(inviteAidCode(id));   // WIDE-C05
    const { error } = await sb.from('programs').delete().in('id', [id]);
    if (error) throw error;
  },
  // The lifter's name on their coach's Results cards (migration-results-optout-2026-10-31.sql): off = "A lifter".
  async setNameOnResults(on) {
    const uid = await this.getUserId();
    if (!uid) return { ok: false };
    const { error } = await sb.from('profiles').update({ name_on_results: !!on }).in('id', [uid]);
    if (error) return { ok: false, notReady: _isNotReady(error) || !!_missingCol(error, ['name_on_results']), error };
    return { ok: true };
  },
  // ---------- APPLE HEALTH SHARING (migration-health-2026-10-22.sql) ----------
  // The lifter's choice to share sleep + resting heart rate with their coach.
  async setShareHealth(on) {
    const uid = await this.getUserId();
    if (!uid) return { ok: false };
    const { error } = await sb.from('profiles').update({ share_health_with_coach: !!on }).in('id', [uid]);
    if (error) return { ok: false, notReady: _isNotReady(error) || !!_missingCol(error, ['share_health_with_coach']), error };
    return { ok: true };
  },
  // Nights and resting heart rate, one row a day ({ day, sleepMin, rhr }); only while sharing.
  async saveHealthDaily(rows) {
    const uid = await this.getUserId();
    if (!uid || !rows || !rows.length) return { ok: true };
    const out = rows.map(r => {
      const o = { athlete_id: uid, day: r.day,
        sleep_min: r.sleepMin == null ? null : Math.max(0, Math.min(1440, Math.round(r.sleepMin))),
        rhr_bpm: r.rhr == null ? null : Math.round(Number(r.rhr)) };
      if (r.hrv != null && Number(r.hrv) > 0) o.hrv_ms = Math.round(Math.min(500, Number(r.hrv)) * 10) / 10;
      return o;
    });
    let { error } = await sb.from('health_daily').upsert(out, { onConflict: 'athlete_id,day' });
    // Before migration-readiness-cut-2026-10-22.sql: no HRV column, share sleep + HR as before.
    if (error && _missingCol(error, ['hrv_ms'])) {
      out.forEach(o => delete o.hrv_ms);
      ({ error } = await sb.from('health_daily').upsert(out.filter(o => o.sleep_min != null || o.rhr_bpm != null), { onConflict: 'athlete_id,day' }));
    }
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: true };
  },
  // Food sharing, its own switch (migration-readiness-cut-2026-10-22.sql).
  async setShareNutrition(on) {
    const uid = await this.getUserId();
    if (!uid) return { ok: false };
    const { error } = await sb.from('profiles').update({ share_nutrition_with_coach: !!on }).in('id', [uid]);
    if (error) return { ok: false, notReady: _isNotReady(error) || !!_missingCol(error, ['share_nutrition_with_coach']), error };
    return { ok: true };
  },
  // Days with food logged ({ day, kcal, proteinG }); a day without data is never sent.
  async saveNutritionDaily(rows) {
    const uid = await this.getUserId();
    const out = (rows || []).filter(r => r && r.day && (Number(r.kcal) > 0 || Number(r.proteinG) > 0)).map(r => ({ athlete_id: uid, day: r.day,
      kcal: Number(r.kcal) > 0 ? Math.min(20000, Math.round(Number(r.kcal))) : null,
      protein_g: Number(r.proteinG) > 0 ? Math.min(1000, Math.round(Number(r.proteinG) * 10) / 10) : null }));
    if (!uid || !out.length) return { ok: true };
    const { error } = await sb.from('nutrition_daily').upsert(out, { onConflict: 'athlete_id,day' });
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: true };
  },
  async listNutritionDaily(athleteIds) {
    if (!athleteIds || !athleteIds.length) return [];
    const since = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    const res = await _readAllIn('listNutritionDaily', athleteIds, 100, (c, countOpt) => sb.from('nutrition_daily').select('athlete_id, day, kcal, protein_g', countOpt).in('athlete_id', c).gte('day', since),
      { order: [['day', false]], tiebreak: ['athlete_id'] });
    if (res.error && !res.rows.length) { if (!_isNotReady(res.error)) console.warn('listNutritionDaily', res.error); return []; }
    return res.rows.map(r => ({ athleteId: r.athlete_id, day: r.day, kcal: r.kcal, proteinG: r.protein_g == null ? null : Number(r.protein_g) }));
  },
  // A coach: the shared rows of their roster (RLS hands over only what's shared), last 14 days.
  // 35 days: readiness compares the last days with the lifter's own 28 before them.
  async listHealthDaily(athleteIds) {
    if (!athleteIds || !athleteIds.length) return [];
    const since = new Date(Date.now() - 35 * 86400000).toISOString().slice(0, 10);
    const q = (cols) => _readAllIn('listHealthDaily', athleteIds, 100, (c, countOpt) => sb.from('health_daily').select(cols, countOpt).in('athlete_id', c).gte('day', since),
      { order: [['day', false]], tiebreak: ['athlete_id'] });
    let res = await q('athlete_id, day, sleep_min, rhr_bpm, hrv_ms');
    if (res.error && !res.rows.length && _missingCol(res.error, ['hrv_ms'])) res = await q('athlete_id, day, sleep_min, rhr_bpm');
    if (res.error && !res.rows.length) { if (!_isNotReady(res.error)) console.warn('listHealthDaily', res.error); return _failedList(res.error); }
    return _listOf(res, r => ({ athleteId: r.athlete_id, day: r.day, sleepMin: r.sleep_min, rhr: r.rhr_bpm == null ? null : Number(r.rhr_bpm), hrv: r.hrv_ms == null ? null : Number(r.hrv_ms) }));
  },

  // ---------- PAIN FLAGS (migration-pain-reports-2026-10-22.sql) ----------
  // "Something hurt": the lifter's reports, read by them and their current coach. Reads fail soft
  // to [] before the migration; writes throw { notReady } so the app can say so.
  async listPainReports(athleteIds, sinceIso) {
    if (!athleteIds || !athleteIds.length) return [];
    const since = sinceIso || new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    const res = await _readAllIn('listPainReports', athleteIds, 100, (c, countOpt) => sb.from('pain_reports').select('*', countOpt).in('athlete_id', c).gte('day', since),
      { order: [['created_at', false]], count: false });
    if (res.error && !res.rows.length) { if (!_isNotReady(res.error)) console.warn('listPainReports', res.error); return _failedList(res.error); }
    return _listOf(res, mapDbPainReport);
  },
  // Idempotent by id (an outbox replay of a report that did land is fine).
  async addPainReport(r) {
    const { data, error } = await sb.from('pain_reports').insert(mapJsPainReport(r)).select('*');
    if (error) {
      // Already there (an outbox replay of a report that did land): say so, so no second push goes.
      if (/duplicate|unique|23505/i.test(String(error.message || '') + ' ' + error.code)) return Object.assign({}, r, { duplicate: true });
      if (_isNotReady(error)) { const e = new Error('Pain flags switch on with the next update'); e.notReady = true; throw e; }
      throw error;
    }
    return data && data[0] ? mapDbPainReport(data[0]) : r;
  },
  async deletePainReport(id) {
    const { error } = await sb.from('pain_reports').delete().in('id', [id]);
    if (error) throw error;
  },
  // The coach: resolved (with a note) or open again. The server stamps who resolved it.
  async resolvePainReport(id, resolved, coachNote) {
    const row = { resolved_at: resolved ? new Date().toISOString() : null, coach_note: coachNote ? String(coachNote).slice(0, 1000) : null };
    const { data, error } = await sb.from('pain_reports').update(row).in('id', [id]).select('*');
    if (error) throw error;
    return data && data[0] ? mapDbPainReport(data[0]) : null;
  },
  // Live: a new or resolved report of the roster's (athleteIds), filtered server-side like the live
  // desk's bindings (athlete_id=in.(…), 100 ids a binding) and still RLS-checked. No DELETE listener
  // (a DELETE can't be filtered or RLS-checked, so it would reach every subscriber): instead a new
  // report is looked up again once the lifter's Undo has had its moment, and reported as 'DELETE'
  // ({ id }) if it has gone. onChange(report, eventType). Calling it again (a new roster) replaces
  // the channel. Returns an unsubscribe, or null.
  subscribePainReports(onChange, athleteIds) {
    if (typeof onChange !== 'function') return null;
    const ids = Array.from(new Set((athleteIds || []).filter(id => /^[0-9a-f-]{36}$/i.test(String(id))))).sort();
    if (_pain.ch) { try { sb.removeChannel(_pain.ch); } catch (e) {} }
    _pain.ch = null; _pain.cb = onChange; _pain.ids = ids;
    if (!ids.length) return () => { _painStop(onChange); };   // nobody to hear: an unfiltered channel would hear everyone
    try {
      const ch = sb.channel('pain:' + Math.random().toString(36).slice(2, 8));
      const hear = payload => {
        try {
          if (_pain.ch !== ch || !payload || !payload.new || !payload.new.id) return;
          const r = mapDbPainReport(payload.new);
          onChange(r, payload.eventType);
          if (payload.eventType === 'INSERT') setTimeout(() => _painRecheck(ch, r.id, onChange), _PAIN_UNDO_MS);
        } catch (e) { console.warn('subscribePainReports cb', e); }
      };
      for (let i = 0; i < ids.length; i += _LIVE_IN_MAX) {
        const filter = 'athlete_id=in.(' + ids.slice(i, i + _LIVE_IN_MAX).join(',') + ')';
        ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pain_reports', filter }, hear)
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pain_reports', filter }, hear);
      }
      _pain.ch = ch;
      ch.subscribe();
      return () => { _painStop(onChange); };
    } catch (e) { console.warn('subscribePainReports', e); return null; }
  },
  // The roster the pain channel listens for (liveSubscribe passes the coach's, so a lifter who joins is heard).
  _painRoster(athleteIds) {
    if (!_pain.cb) return;
    const ids = Array.from(new Set((athleteIds || []).filter(id => /^[0-9a-f-]{36}$/i.test(String(id))))).sort();
    if (ids.join(',') !== _pain.ids.join(',')) this.subscribePainReports(_pain.cb, ids);
  },

  // ---------- COACH BRANDING (migration-coach-brand-2026-10-22.sql) ----------
  // An athlete's coach's team name, logo and colour: answered only while that coach is on Pro or
  // Premium (the server decides), else null. Null too before the migration runs.
  async getMyCoachBrand() {
    const { data, error } = await sb.rpc('my_coach_brand');
    if (error) { if (!_isNotReady(error)) console.warn('getMyCoachBrand', error); return null; }
    const r = (data || [])[0];
    return r ? { coachId: r.coach_id, name: r.brand_name || null, logoUrl: r.brand_logo_url || null, color: r.brand_color || null } : null;
  },
  // A coach's own branding: { name, color, logoUrl }; undefined leaves a field, null clears it.
  async saveBrand(userId, fields) {
    const row = {};
    if (fields.name !== undefined) row.brand_name = fields.name ? String(fields.name).trim().slice(0, 40) : null;
    if (fields.color !== undefined) row.brand_color = fields.color || null;
    if (fields.logoUrl !== undefined) row.brand_logo_url = fields.logoUrl || null;
    const { error } = await sb.from('profiles').update(row).in('id', [userId]);
    if (error) return { ok: false, notReady: _isNotReady(error) || !!_missingCol(error, ['brand_name', 'brand_color', 'brand_logo_url']), error };
    return { ok: true };
  },
  // The logo file: avatars/<id>/brand.png (the database accepts only this path for a logo).
  async uploadBrandLogo(blob, userId) {
    const path = userId + '/brand.png';
    const { error } = await sb.storage.from('avatars').upload(path, blob, { upsert: true, cacheControl: '3600', contentType: 'image/png' });
    if (error) throw error;
    const { data } = sb.storage.from('avatars').getPublicUrl(path);
    return data.publicUrl + '?t=' + Date.now();
  },

  // ---------- PAST BLOCKS (migration-blocks-2026-10-22.sql) ----------
  async listProgramBlocks(athleteIds) {
    if (!athleteIds || !athleteIds.length) return [];
    const res = await _readAllIn('listProgramBlocks', athleteIds, 100, (c, countOpt) => sb.from('program_blocks').select(_BLOCK_COLS, countOpt).in('athlete_id', c), { order: [['ended_on', false]], count: false });
    if (res.error && !res.rows.length) { if (!_isNotReady(res.error)) console.warn('listProgramBlocks', res.error); return []; }
    return res.rows.map(mapDbBlock);
  },
  async getProgramBlockWeeks(id) {
    const { data, error } = await sb.from('program_blocks').select('weeks').in('id', [id]).maybeSingle();
    if (error || !data) { if (error) console.warn('getProgramBlockWeeks', error); return null; }
    return _cleanWeekNumbers(data.weeks || []);
  },
  async addProgramBlock(b) {
    const row = { athlete_id: b.athleteId, coach_id: b.coachId || null, name: String(b.name || 'Block').slice(0, 120), weeks: b.weeks || [], maxes: b.maxes || null,
      stats: b.stats || null, started_on: b.startedOn || null, ended_on: b.endedOn || null };
    const { data, error } = await sb.from('program_blocks').insert(row).select(_BLOCK_COLS).single();
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: true, block: Object.assign(mapDbBlock(data), { weeks: b.weeks || [] }) };
  },
  async deleteProgramBlock(id) {
    const { error } = await sb.from('program_blocks').delete().eq('id', id);
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: true };
  },

  // ---------- COACH-PRIVATE NOTES (migration-coach-notes-2026-10-22.sql) ----------
  // Until the migration runs, a coach's notes live on this device (localStorage, per coach) and
  // every answer carries local: true, so the desk can say so. Once the table exists, the next
  // load moves any device notes up and clears them here.
  _cnKey(coachId) { return 'powa-coach-notes-' + coachId; },
  _cnLocal(coachId, list) {
    try {
      if (list === undefined) return JSON.parse(localStorage.getItem(this._cnKey(coachId)) || '[]') || [];
      if (!list.length) localStorage.removeItem(this._cnKey(coachId)); else localStorage.setItem(this._cnKey(coachId), JSON.stringify(list));
    } catch (e) {}
    return list || [];
  },
  _cnNew(n) { return { id: n.id || ('local-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)), coachId: n.coachId, athleteId: n.athleteId, body: String(n.body || '').slice(0, 4000), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), local: true }; },
  async listCoachNotes(coachId) {
    const res = await _readAll('listCoachNotes', (countOpt) => sb.from('coach_notes').select(_COACH_NOTE_COLS, countOpt).eq('coach_id', coachId), { order: [['created_at', false]], count: false });
    const error = res.rows.length ? null : res.error;
    if (error) {
      if (_isNotReady(error)) this._cnReady = false; else console.warn('listCoachNotes', error);
      return this._cnLocal(coachId).map(n => Object.assign(n, { local: true }));
    }
    this._cnReady = true;
    const out = res.rows.map(mapDbCoachNote);
    const loc = this._cnLocal(coachId);
    if (loc.length) {
      const rows = loc.map(n => ({ coach_id: coachId, athlete_id: n.athleteId, body: n.body }));
      const up = await sb.from('coach_notes').insert(rows).select(_COACH_NOTE_COLS);
      if (!up.error) { this._cnLocal(coachId, []); (up.data || []).forEach(r => out.unshift(mapDbCoachNote(r))); }
      else loc.forEach(n => out.unshift(Object.assign(n, { local: true })));
    }
    return out;
  },
  async addCoachNote(n) {
    if (this._cnReady !== false) {
      const { data, error } = await sb.from('coach_notes').insert({ coach_id: n.coachId, athlete_id: n.athleteId, body: String(n.body || '').slice(0, 4000) }).select(_COACH_NOTE_COLS).single();
      if (!error) return { ok: true, note: mapDbCoachNote(data) };
      if (!_isNotReady(error)) return { ok: false, error };
      this._cnReady = false;
    }
    const note = this._cnNew(n);
    this._cnLocal(n.coachId, [note].concat(this._cnLocal(n.coachId)));
    return { ok: true, note, local: true };
  },
  async updateCoachNote(note, body) {
    const text = String(body || '').slice(0, 4000);
    if (!note.local && this._cnReady !== false) {
      const { data, error } = await sb.from('coach_notes').update({ body: text }).eq('id', note.id).select(_COACH_NOTE_COLS).single();
      if (!error) return { ok: true, note: mapDbCoachNote(data) };
      return { ok: false, error };
    }
    const list = this._cnLocal(note.coachId).map(x => x.id === note.id ? Object.assign(x, { body: text, updatedAt: new Date().toISOString() }) : x);
    this._cnLocal(note.coachId, list);
    return { ok: true, note: Object.assign({}, note, { body: text, local: true }), local: true };
  },
  async deleteCoachNote(note) {
    if (!note.local && this._cnReady !== false) {
      const { error } = await sb.from('coach_notes').delete().eq('id', note.id);
      return error ? { ok: false, error } : { ok: true };
    }
    this._cnLocal(note.coachId, this._cnLocal(note.coachId).filter(x => x.id !== note.id));
    return { ok: true, local: true };
  },

  // ---------- COACH SETTINGS (migration-coach-settings-2026-10-28.sql) ----------
  // One row per coach: a small JSON object read and written by key (data.progression = the
  // progression rules; the capacity check keeps its own key). Coach-only (RLS: coach_id = me).
  // Until the migration runs, the object lives on this device (localStorage, per coach) and every
  // answer carries local: true. Once the table exists, the next read moves the device copy up
  // (keys the server already has win) and clears it here. Nothing here throws.
  //   getCoachSettings(coachId?)        → data ({} when none)
  //   saveCoachSettings(patch, coachId?) → { ok, data, local? } | { ok: false, error }
  //     merges the patch's top-level keys into what's saved (a null value removes the key).
  _csKey(coachId) { return 'powa-coach-settings-' + coachId; },
  _csLocal(coachId, obj) {
    try {
      if (obj === undefined) { const o = JSON.parse(localStorage.getItem(this._csKey(coachId)) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; }
      if (!obj || !Object.keys(obj).length) localStorage.removeItem(this._csKey(coachId)); else localStorage.setItem(this._csKey(coachId), JSON.stringify(obj));
    } catch (e) {}
    return obj || {};
  },
  _csMerge(base, patch) {
    // Own keys only, and never one that reaches an object's prototype (the JSON is the coach's, but still).
    const bad = k => k === '__proto__' || k === 'constructor' || k === 'prototype';
    const b = base && typeof base === 'object' && !Array.isArray(base) ? base : {};
    const out = {};
    Object.keys(b).forEach(k => { if (!bad(k)) out[k] = b[k]; });
    Object.keys(patch || {}).forEach(k => { if (bad(k)) return; if (patch[k] === null || patch[k] === undefined) delete out[k]; else out[k] = patch[k]; });
    return out;
  },
  async _csMe(coachId) {
    if (coachId) return coachId;
    try { const s = await sb.auth.getSession(); return (s && s.data && s.data.session && s.data.session.user && s.data.session.user.id) || null; } catch (e) { return null; }
  },
  async getCoachSettings(coachId) {
    const me = await this._csMe(coachId);
    if (!me) return {};
    const { data, error } = await sb.from('coach_settings').select('data').in('coach_id', [me]).maybeSingle();
    if (error) {
      if (_isNotReady(error)) this._csReady = false; else console.warn('getCoachSettings', error);
      return this._csLocal(me);
    }
    this._csReady = true;
    const server = (data && data.data && typeof data.data === 'object' && !Array.isArray(data.data)) ? data.data : {};
    const loc = this._csLocal(me);
    const missing = Object.keys(loc).filter(k => !(k in server));
    if (!missing.length) { if (Object.keys(loc).length) this._csLocal(me, {}); return server; }
    // The device copy goes up once: its keys fill what the server doesn't have yet.
    const merged = this._csMerge(loc, server);
    const up = await sb.from('coach_settings').upsert({ coach_id: me, data: merged }, { onConflict: 'coach_id' }).select('data').maybeSingle();
    if (up.error) { console.warn('coach settings move-up', up.error); return merged; }
    this._csLocal(me, {});
    return (up.data && up.data.data) || merged;
  },
  async saveCoachSettings(patch, coachId) {
    const me = await this._csMe(coachId);
    if (!me) return { ok: false, error: new Error('Not signed in') };
    if (this._csReady !== false) {
      // Merged onto the server's copy (read fresh), so another key saved from elsewhere is kept.
      const cur = await sb.from('coach_settings').select('data').in('coach_id', [me]).maybeSingle();
      if (!cur.error) {
        const base = (cur.data && cur.data.data) || {};
        const next = this._csMerge(base, patch);
        const { data, error } = await sb.from('coach_settings').upsert({ coach_id: me, data: next }, { onConflict: 'coach_id' }).select('data').maybeSingle();
        if (!error) { this._csReady = true; return { ok: true, data: (data && data.data) || next }; }
        if (!_isNotReady(error)) return { ok: false, error };
      } else if (!_isNotReady(cur.error)) return { ok: false, error: cur.error };
      this._csReady = false;
    }
    const next = this._csMerge(this._csLocal(me), patch);
    this._csLocal(me, next);
    return { ok: true, data: next, local: true };
  },

  // ---------- CLIENTS + PAYMENTS (migration-clients-2026-10-27.sql) ----------
  // Coach-only: the package, price and cadence a coach keeps per lifter, and the payments they took
  // elsewhere (bank, card, PayPal, cash). No money moves through the app and the athlete never reads
  // any of it. Until the migration runs, a coach's packages and payments live on this device
  // (localStorage, per coach) and every answer carries local: true, so the page can say so. Once the
  // tables exist, the next load moves the device rows up and clears them here. Nothing here throws.
  //   listClientBilling(coachId)   → [billing]
  //   upsertClientBilling(row)     → { ok, billing, local? } | { ok: false, error }   (one row per coach + lifter)
  //   listClientPayments(coachId)  → [payment] (the last 400 days, newest first)
  //   addClientPayment(row)        → { ok, payment, local? } | { ok: false, error }
  //   deleteClientPayment(id)      → { ok, local? } | { ok: false, error }   (an id, or the payment)
  _clKey(kind, coachId) { return 'powa-client-' + kind + '-' + coachId; },
  _clLocal(kind, coachId, list) {
    try {
      if (list === undefined) return JSON.parse(localStorage.getItem(this._clKey(kind, coachId)) || '[]') || [];
      if (!list.length) localStorage.removeItem(this._clKey(kind, coachId)); else localStorage.setItem(this._clKey(kind, coachId), JSON.stringify(list));
    } catch (e) {}
    return list || [];
  },
  _clLocalId() { return 'local-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); },
  // A row in the device's list, shaped and trimmed exactly as the server would keep it.
  _clLocalBilling(row, old) {
    const now = new Date().toISOString();
    const merged = Object.assign({}, _CLIENT_BILLING_DEFAULTS, old || {});
    Object.keys(row).forEach(k => { if (row[k] !== undefined) merged[k] = row[k]; });
    return Object.assign(mapDbClientBilling(Object.assign({ id: (old && old.id) || this._clLocalId(), created_at: (old && old.createdAt) || now, updated_at: now },
      mapJsClientBilling(merged))), { local: true });
  },
  async listClientBilling(coachId) {
    if (!coachId) return [];
    const res = await _readAll('listClientBilling', (countOpt) => sb.from('client_billing').select(_CLIENT_BILLING_COLS, countOpt).eq('coach_id', coachId), { count: false });
    const error = res.rows.length ? null : res.error;
    if (error) {
      if (_isNotReady(error)) this._cbReady = false; else console.warn('listClientBilling', error);
      return this._clLocal('billing', coachId).map(b => Object.assign(b, { local: true }));
    }
    this._cbReady = true;
    const out = res.rows.map(mapDbClientBilling);
    // Device rows go up, except for a lifter the server already has a package for (that one was
    // saved after the tables arrived, so it's the newer).
    const all = this._clLocal('billing', coachId);
    if (all.length) {
      const loc = all.filter(b => b && b.athleteId && !out.some(x => x.athleteId === b.athleteId));
      const rows = loc.map(b => mapJsClientBilling(Object.assign({}, _CLIENT_BILLING_DEFAULTS, b, { coachId })));
      const up = rows.length ? await sb.from('client_billing').upsert(rows, { onConflict: 'coach_id,athlete_id' }).select(_CLIENT_BILLING_COLS) : { data: [] };
      const keep = [];
      if (up.error) {
        // One lifter who has left fails the whole batch: send them one at a time and keep the misses here.
        for (let i = 0; i < rows.length; i++) {
          const one = await sb.from('client_billing').upsert(rows[i], { onConflict: 'coach_id,athlete_id' }).select(_CLIENT_BILLING_COLS).single();
          if (one.error) keep.push(loc[i]); else out.push(mapDbClientBilling(one.data));
        }
      } else (up.data || []).forEach(r => out.push(mapDbClientBilling(r)));
      this._clLocal('billing', coachId, keep);
      keep.forEach(b => out.push(Object.assign(b, { local: true })));
    }
    return out;
  },
  async upsertClientBilling(row) {
    if (!row || !row.coachId || !row.athleteId) return { ok: false, error: new Error('A package needs a coach and a lifter') };
    if (this._cbReady !== false) {
      const { data, error } = await sb.from('client_billing').upsert(mapJsClientBilling(row), { onConflict: 'coach_id,athlete_id' }).select(_CLIENT_BILLING_COLS).single();
      if (!error) return { ok: true, billing: mapDbClientBilling(data) };
      if (!_isNotReady(error)) return { ok: false, error };
      this._cbReady = false;
    }
    const list = this._clLocal('billing', row.coachId);
    const billing = this._clLocalBilling(row, list.find(b => b.athleteId === row.athleteId));
    this._clLocal('billing', row.coachId, list.filter(b => b.athleteId !== row.athleteId).concat([billing]));
    return { ok: true, billing, local: true };
  },
  async listClientPayments(coachId) {
    if (!coachId) return [];
    const since = (() => { const d = new Date(); d.setDate(d.getDate() - 400); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
    const newestFirst = (list) => list.filter(p => !p.paidOn || p.paidOn >= since)
      .sort((a, b) => String(b.paidOn).localeCompare(String(a.paidOn)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    // Paged (_readAll; the pages that came are kept if a later one fails).
    const res = await _readAll('listClientPayments', (countOpt) => sb.from('client_payments').select(_CLIENT_PAYMENT_COLS, countOpt).eq('coach_id', coachId).gte('paid_on', since),
      { order: [['paid_on', false]], ceiling: 20000, count: false });
    if (res.error && !res.rows.length) {
      if (_isNotReady(res.error)) this._cpReady = false; else console.warn('listClientPayments', res.error);
      return newestFirst(this._clLocal('payments', coachId).filter(Boolean).map(p => Object.assign(p, { local: true })));
    }
    const out = res.rows.map(mapDbClientPayment);
    this._cpReady = true;
    const all = this._clLocal('payments', coachId);
    if (all.length) {
      const loc = all.filter(p => p && p.athleteId && Number(p.amountCents) >= 1);
      const rows = loc.map(p => mapJsClientPayment(Object.assign({}, p, { coachId, paidOn: _isoOrNull(p.paidOn) || since })));
      const up = rows.length ? await sb.from('client_payments').insert(rows).select(_CLIENT_PAYMENT_COLS) : { data: [] };
      const keep = [];
      if (up.error) {
        for (let i = 0; i < rows.length; i++) {
          const one = await sb.from('client_payments').insert(rows[i]).select(_CLIENT_PAYMENT_COLS).single();
          if (one.error) keep.push(loc[i]); else out.push(mapDbClientPayment(one.data));
        }
      } else (up.data || []).forEach(r => out.push(mapDbClientPayment(r)));
      this._clLocal('payments', coachId, keep);
      keep.forEach(p => out.push(Object.assign(p, { local: true })));
    }
    return newestFirst(out);
  },
  async addClientPayment(p) {
    if (!p || !p.coachId || !p.athleteId) return { ok: false, error: new Error('A payment needs a coach and a lifter') };
    const cents = Math.round(Number(p.amountCents) || 0);
    if (!(cents >= 1 && cents <= 100000000)) return { ok: false, error: new Error('Enter an amount above zero') };
    const today = typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10);
    const row = mapJsClientPayment(Object.assign({}, p, { paidOn: _isoOrNull(p.paidOn) || today }));
    if (this._cpReady !== false) {
      const { data, error } = await sb.from('client_payments').insert(row).select(_CLIENT_PAYMENT_COLS).single();
      if (!error) return { ok: true, payment: mapDbClientPayment(data) };
      if (!_isNotReady(error)) return { ok: false, error };
      this._cpReady = false;
    }
    const payment = Object.assign(mapDbClientPayment(Object.assign({ id: this._clLocalId(), created_at: new Date().toISOString() }, row)), { local: true });
    this._clLocal('payments', p.coachId, [payment].concat(this._clLocal('payments', p.coachId)));
    return { ok: true, payment, local: true };
  },
  async deleteClientPayment(idOrPayment) {
    const pay = idOrPayment && typeof idOrPayment === 'object' ? idOrPayment : null;
    const id = pay ? pay.id : idOrPayment;
    if (!id) return { ok: false, error: new Error('No payment to delete') };
    if (!(pay && pay.local) && !/^local-/.test(String(id)) && this._cpReady !== false) {
      const { error } = await sb.from('client_payments').delete().eq('id', id);
      return error ? { ok: false, error } : { ok: true };
    }
    // A device payment: in its coach's list on this device (the signed-in coach's, or whichever holds it).
    const coachId = (pay && pay.coachId) || (window._user && window._user.id), prefix = this._clKey('payments', '');
    const coaches = [];
    if (coachId) coaches.push(coachId);
    else { try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf(prefix) === 0) coaches.push(k.slice(prefix.length)); } } catch (e) {} }
    let hit = false;
    coaches.forEach(c => {
      const list = this._clLocal('payments', c), next = list.filter(x => x && x.id !== id);
      if (next.length !== list.length) { hit = true; this._clLocal('payments', c, next); }
    });
    return hit ? { ok: true, local: true } : { ok: false, local: true, error: new Error('That payment isn\'t on this device') };
  },

  // ---------- GET PAID, beta (migration-pay-links-2026-12-19.sql) ----------
  // The coach's own payment link / "How to pay me" (for everyone, or one lifter), the lifter's due card, "I've paid"
  // and the coach's confirm. POWALIFTA never touches the money. Until the file runs every answer says ready: false and
  // pay-links.js hides the feature. Nothing here throws.
  //   listPayLinks(coachId)            → { ready, links: [{ id, athleteId|null, url, howTo }] }
  //   savePayLink(athleteId, url, how) → { ok, id } | { ok: false, notReady?, error }   (both empty: removed)
  //   listPayClaims(coachId)           → { ready, claims: [{ id, athleteId, dueOn, amountCents, currency, claimedAt }] }
  //   confirmPayClaim(id, method)      → { ok, payment, nextDue, dueDay } | { ok: false, error }
  //   dismissPayClaim(id)              → { ok } | { ok: false, error }
  //   myPaymentDue()                   → { ready, due: { coachName, package, amountCents, currency, nextDue, url, howTo, claimedAt } | null }
  //   claimPayment()                   → { ok, claimedAt } | { ok: false, error }
  async listPayLinks(coachId) {
    if (!coachId) return { ready: false, links: [] };
    const { data, error } = await sb.from('coach_pay_links').select('id, athlete_id, url, how_to').eq('coach_id', coachId);
    if (error) { if (!_isNotReady(error)) console.warn('listPayLinks', error); return { ready: false, links: [] }; }
    return { ready: true, links: (data || []).map(r => ({ id: r.id, athleteId: r.athlete_id || null, url: r.url || null, howTo: r.how_to || null })) };
  },
  async savePayLink(athleteId, url, howTo) {
    const { data, error } = await sb.rpc('coach_save_pay_link', { p_athlete: athleteId || null, p_url: url || null, p_how: howTo || null });
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: true, id: data || null };
  },
  async listPayClaims(coachId) {
    if (!coachId) return { ready: false, claims: [] };
    const { data, error } = await sb.from('client_payment_claims').select('id, athlete_id, due_on, amount_cents, currency, claimed_at').eq('coach_id', coachId).order('claimed_at', { ascending: true }).limit(500);
    if (error) { if (!_isNotReady(error)) console.warn('listPayClaims', error); return { ready: false, claims: [] }; }
    return { ready: true, claims: (data || []).map(r => ({ id: r.id, athleteId: r.athlete_id, dueOn: r.due_on, amountCents: Number(r.amount_cents) || 0, currency: r.currency || 'USD', claimedAt: r.claimed_at })) };
  },
  async confirmPayClaim(id, method) {
    const { data, error } = await sb.rpc('coach_confirm_payment_claim', { p_claim: id, p_method: method || null });
    if (error) return { ok: false, error };
    const r = Array.isArray(data) ? data[0] : data;
    if (!r) return { ok: false, error: new Error('Nothing confirmed') };
    return { ok: true, nextDue: r.next_due || null, dueDay: r.due_day == null ? null : Number(r.due_day),
      payment: { id: r.payment_id, amountCents: Number(r.amount_cents) || 0, currency: r.currency || 'USD', paidOn: r.paid_on, method: method || null, period: null, note: 'Lifter said they paid', createdAt: new Date().toISOString() } };
  },
  async dismissPayClaim(id) {
    const { error } = await sb.from('client_payment_claims').delete().eq('id', id);
    return error ? { ok: false, error } : { ok: true };
  },
  async myPaymentDue() {
    const { data, error } = await sb.rpc('my_payment_due');
    if (error) { if (!_isNotReady(error)) console.warn('myPaymentDue', error); return { ready: false, due: null }; }
    const r = Array.isArray(data) ? data[0] : data;
    return { ready: true, due: r ? { coachName: r.coach_name || 'Your coach', package: r.package || 'Coaching', amountCents: Number(r.amount_cents) || 0,
      currency: r.currency || 'USD', nextDue: r.next_due || null, url: r.pay_url || null, howTo: r.how_to || null, claimedAt: r.claimed_at || null } : null };
  },
  async claimPayment() {
    const { data, error } = await sb.rpc('lifter_claim_payment');
    return error ? { ok: false, error } : { ok: true, claimedAt: data || new Date().toISOString() };
  },

  // ---------- INTAKE (migration-intake-2026-10-27.sql) ----------
  // The questionnaire a lifter fills in on joining a coach: one row per lifter, the answers one
  // object. The lifter reads and writes their own; their current coach reads it; nobody deletes.
  // The server sets coach_id (never sent from here). Until the migration runs, the lifter's answers
  // stay on their device (localStorage, per lifter; local: true) and go up on the next load after
  // it; a coach sees none until then. Nothing here throws.
  //   getMyIntake(athleteId)        → intake | null
  //   saveMyIntake(row)             → { ok, intake, local? } | { ok: false, error, tooLong? }   (an upsert)
  //   listIntakes(coachId, ids?)    → [intake] for the roster (ids), else whatever RLS lets the coach read
  _inKey(athleteId) { return 'powa-intake-' + athleteId; },
  _inLocal(athleteId, row) {
    try {
      if (row === undefined) return JSON.parse(localStorage.getItem(this._inKey(athleteId)) || 'null');
      if (!row) localStorage.removeItem(this._inKey(athleteId)); else localStorage.setItem(this._inKey(athleteId), JSON.stringify(row));
    } catch (e) {}
    return row || null;
  },
  _inPayload(athleteId, row) {
    const out = { athlete_id: athleteId, answers: row.answers && typeof row.answers === 'object' && !Array.isArray(row.answers) ? row.answers : {} };
    if (row.submittedAt !== undefined) out.submitted_at = row.submittedAt || null;   // undefined = leave it as it is
    return out;
  },
  async getMyIntake(athleteId) {
    if (!athleteId) return null;
    const { data, error } = await sb.from('intake').select(_INTAKE_COLS).eq('athlete_id', athleteId).maybeSingle();
    if (error) {
      if (_isNotReady(error)) this._inReady = false; else console.warn('getMyIntake', error);
      const loc = this._inLocal(athleteId);
      return loc ? Object.assign(loc, { local: true }) : null;
    }
    this._inReady = true;
    let out = data ? mapDbIntake(data) : null;
    const loc = this._inLocal(athleteId);
    if (loc && out) this._inLocal(athleteId, null);   // the server's copy was saved after the table arrived: it's the newer
    else if (loc) {
      const up = await sb.from('intake').upsert(this._inPayload(athleteId, loc), { onConflict: 'athlete_id' }).select(_INTAKE_COLS).single();
      if (!up.error) { this._inLocal(athleteId, null); out = mapDbIntake(up.data); }
      else out = Object.assign(loc, { local: true });
    }
    return out;
  },
  async saveMyIntake(row) {
    const athleteId = row && row.athleteId;
    if (!athleteId) return { ok: false, error: new Error('No lifter to save the answers for') };
    const payload = this._inPayload(athleteId, row);
    let bytes = 0;
    try { const j = JSON.stringify(payload.answers); bytes = typeof TextEncoder === 'function' ? new TextEncoder().encode(j).length : j.length; }
    catch (e) { return { ok: false, error: e }; }
    if (bytes > 8192) return { ok: false, tooLong: true, error: new Error('The answers are too long to save. Shorten the longest one.') };
    if (this._inReady !== false) {
      const { data, error } = await sb.from('intake').upsert(payload, { onConflict: 'athlete_id' }).select(_INTAKE_COLS).single();
      if (!error) return { ok: true, intake: mapDbIntake(data) };
      if (!_isNotReady(error)) return { ok: false, error, tooLong: error.code === '23514' || /intake_answers_check/.test(String(error.message || '')) };
      this._inReady = false;
    }
    const old = this._inLocal(athleteId);
    const intake = { athleteId, coachId: row.coachId !== undefined ? (row.coachId || null) : (old ? old.coachId || null : null), answers: payload.answers,
      submittedAt: 'submitted_at' in payload ? payload.submitted_at : (old ? old.submittedAt || null : null), updatedAt: new Date().toISOString(), local: true };
    this._inLocal(athleteId, intake);
    return { ok: true, intake, local: true };
  },
  async listIntakes(coachId, athleteIds) {
    if (!coachId) return [];
    if (Array.isArray(athleteIds) && !athleteIds.length) return [];
    const res = Array.isArray(athleteIds)
      ? await _readAllIn('listIntakes', athleteIds, 100, (c, countOpt) => sb.from('intake').select(_INTAKE_COLS, countOpt).in('athlete_id', c), { tiebreak: ['athlete_id'], count: false })
      : await _readAll('listIntakes', (countOpt) => sb.from('intake').select(_INTAKE_COLS, countOpt).neq('athlete_id', coachId), { tiebreak: ['athlete_id'], count: false });
    if (res.error && !res.rows.length) {
      if (_isNotReady(res.error)) this._inReady = false; else console.warn('listIntakes', res.error);
      return _failedList(res.error);   // a lifter's answers are on their own device until the table exists
    }
    this._inReady = true;
    return _listOf(res, mapDbIntake);
  },

  // ---------- BUSY WEEKS (migration-schedule-requests-2026-10-28.sql) ----------
  // A lifter's days for this week and the plan for them; their coach approves or declines (status only;
  // the program change is the coach's own save). Until the migration runs, the lifter's request stays on
  // their device (localStorage, per lifter; local: true) and goes up on the next load after it; a coach
  // sees none (_srReady false hides the coach's side). Nothing here throws.
  //   sendScheduleRequest(row)            → { ok, request, local? } | { ok: false, error, decided? }   (the lifter's upsert)
  //   getMyScheduleRequest(weekStart)     → request | null   (the lifter's, that week)
  //   listMyScheduleRequests(athleteId)   → [request]        (the lifter's, this week and last; hydrate)
  //   listScheduleRequests(coachId)       → [request]        (the coach's, this week and last; hydrate)
  //   decideScheduleRequest(id, status)   → { ok, request } | { ok: false, notReady?, error }
  _srKey(athleteId) { return 'powa-busy-week-' + athleteId; },
  _srLocal(athleteId, row) {
    try {
      if (row === undefined) return JSON.parse(localStorage.getItem(this._srKey(athleteId)) || 'null');
      if (!row) localStorage.removeItem(this._srKey(athleteId)); else localStorage.setItem(this._srKey(athleteId), JSON.stringify(row));
    } catch (e) {}
    return row || null;
  },
  _srPayload(row) {
    const days = (Array.isArray(row.days) ? row.days : []).map(String).filter((d, i, a) => _SR_DAYS.includes(d) && a.indexOf(d) === i).slice(0, 7);
    let proposal = row.proposal && typeof row.proposal === 'object' && !Array.isArray(row.proposal) ? row.proposal : {};
    try { if (JSON.stringify(proposal).length > 7000) proposal = { v: proposal.v || 1, weekIdx: proposal.weekIdx, assign: proposal.assign || [], merge: proposal.merge || [], move: proposal.move || [] }; } catch (e) { proposal = {}; }
    const note = row.note == null ? null : String(row.note).replace(/\s+/g, ' ').trim().slice(0, 280) || null;
    const out = { athlete_id: row.athleteId, week_start: String(row.weekStart || '').slice(0, 10), days, proposal, note };
    if (row.id) out.id = row.id;
    return out;
  },
  async sendScheduleRequest(row) {
    if (!row || !row.athleteId || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.weekStart || ''))) return { ok: false, error: new Error('No week to send') };
    const payload = this._srPayload(row);
    if (this._srReady !== false) {
      const { data, error } = await sb.from('schedule_requests').upsert(payload, { onConflict: 'athlete_id,week_start' }).select(_SR_COLS).single();
      if (!error) { this._srReady = true; this._srLocal(row.athleteId, null); return { ok: true, request: mapDbScheduleRequest(data) }; }
      if (!_isNotReady(error)) {
        // The row exists and isn't pending any more (decided), or the lifter has no coach: RLS says no.
        return { ok: false, error, decided: /row-level security/i.test(String(error.message || '')) };
      }
      this._srReady = false;
    }
    const request = { id: row.id || null, athleteId: row.athleteId, coachId: row.coachId || null, weekStart: payload.week_start, days: payload.days,
      proposal: payload.proposal, status: 'pending', note: payload.note, createdAt: new Date().toISOString(), decidedAt: null, local: true };
    this._srLocal(row.athleteId, request);
    return { ok: true, request, local: true };
  },
  async listMyScheduleRequests(athleteId) {
    if (!athleteId) return [];
    const since = _srWeekAgo();
    const { data, error } = await sb.from('schedule_requests').select(_SR_COLS).eq('athlete_id', athleteId).gte('week_start', since).order('week_start', { ascending: false }).limit(10);
    const loc = this._srLocal(athleteId);
    if (error) {
      if (_isNotReady(error)) this._srReady = false; else console.warn('listMyScheduleRequests', error);
      return loc && loc.weekStart >= since ? [Object.assign(loc, { local: true })] : [];
    }
    this._srReady = true;
    let out = (data || []).map(mapDbScheduleRequest);
    if (loc) {
      // Sent before the table existed: it goes up now (unless the week has gone, or one is already there).
      if (loc.weekStart >= since && !out.some(r => r.weekStart === loc.weekStart)) {
        const up = await sb.from('schedule_requests').insert(this._srPayload(loc)).select(_SR_COLS).single();
        if (!up.error) out = [mapDbScheduleRequest(up.data)].concat(out);
      }
      this._srLocal(athleteId, null);
    }
    return out;
  },
  async getMyScheduleRequest(weekStart) {
    const me = window._user && window._user.id;
    if (!me || !weekStart) return null;
    const list = await this.listMyScheduleRequests(me);
    return list.find(r => r.weekStart === String(weekStart).slice(0, 10)) || null;
  },
  async listScheduleRequests(coachId) {
    if (!coachId) return [];
    const res = await _readAll('listScheduleRequests', (countOpt) => sb.from('schedule_requests').select(_SR_COLS, countOpt).eq('coach_id', coachId).gte('week_start', _srWeekAgo()),
      { order: [['week_start', false], ['created_at', false]], count: false });
    if (res.error && !res.rows.length) {
      if (_isNotReady(res.error)) this._srReady = false; else console.warn('listScheduleRequests', res.error);
      return _failedList(res.error);
    }
    this._srReady = true;
    return _listOf(res, mapDbScheduleRequest);
  },
  async decideScheduleRequest(id, status) {
    if (!id || !['approved', 'declined'].includes(status)) return { ok: false, error: new Error('Approve or decline') };
    const { data, error } = await sb.from('schedule_requests').update({ status }).eq('id', id).eq('status', 'pending').select(_SR_COLS).maybeSingle();
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    if (!data) return { ok: false, error: new Error('Already decided, or not one of yours') };
    return { ok: true, request: mapDbScheduleRequest(data) };
  },
  // ===== D25 (coach decisions, 13 Dec 2026): Undo after Approve re-opens the lifter's request. The coach's update
  // policy only moves a pending request, so going back goes through reopen_schedule_request (security definer, the
  // lifter's current coach, an answer given in the last hour; migration-coach-decisions-2026-12-13.sql).
  // → { ok, request } | { ok: false, notReady?, error }
  async reopenScheduleRequest(id) {
    if (!id) return { ok: false, error: new Error('No request') };
    const { data, error } = await sb.rpc('reopen_schedule_request', { p_id: id });
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || row.status !== 'pending') return { ok: false, error: new Error('Not re-opened') };
    return { ok: true, request: mapDbScheduleRequest(row) };
    // ===== end D25
  },

  // ---------- APPLICATIONS (migration-coach-applications-2026-10-30.sql, the apply-to-coach edge function) ----------
  // From a coach's public profile, through the apply-to-coach function only (it limits each IP, each email and
  // everyone, and emails the applicant a link; nothing reaches the coach until it's opened); only that coach reads and
  // decides the confirmed ones (night C review B1, M1 to M5).
  //   applicationsOpen(coachId) → true only when the function answers that this coach takes applications (the profile
  //     shows its form only then: never before the function and the migration are both live). 2.5 s at most.
  //   applyToCoach({ coachId, name, email, trainingYears, squat, bench, deadlift, bodyweight (kg), nextMeet, goals, note,
  //     company (the honeypot) }) → { ok } | { ok: false, reason } (the server's words) | { ok: false, notReady } | { ok: false, offline }
  //   confirmApplication(token) → { ok, state: 'confirmed' | 'already', coach } | { ok: false, state: 'unknown' } | { ok: false, offline }
  //   listCoachApplications(coachId) → [application]: every waiting one, whatever its age, and decisions from the last 120 days
  //   decideCoachApplication(id, status ('accepted' | 'declined' | 'new'), inviteCode?) → { ok, application } | { ok: false, notReady, error }
  //   deleteCoachApplication(id) → { ok }
  async applicationsOpen(coachId) {
    if (!coachId) return false;
    try { const r = await _applyFn({ action: 'open', coachId }, 2500); return r.status === 200 && !!(r.body && r.body.open === true); }
    catch (e) { return false; }
  },
  async applyToCoach(a) {
    a = a || {};
    const num = (v) => { const n = Number(v); return v == null || v === '' || !isFinite(n) ? null : n; };
    try {
      const r = await _applyFn({ action: 'apply', coachId: a.coachId || null, name: String(a.name || '').slice(0, 200), email: String(a.email || '').slice(0, 300),
        trainingYears: num(a.trainingYears), squat: num(a.squat), bench: num(a.bench), deadlift: num(a.deadlift), bodyweight: num(a.bodyweight),
        nextMeet: a.nextMeet || null, goals: a.goals ? String(a.goals).slice(0, 600) : null, note: a.note ? String(a.note).slice(0, 2000) : null,
        company: a.company ? String(a.company).slice(0, 200) : '' });
      if (r.status === 200 && r.body && r.body.ok === true) return { ok: true };
      if (r.status === 404 || r.status === 503) return { ok: false, notReady: true };
      if (!r.status) return { ok: false, offline: true };
      // The function's own words (a field too long, today's limit, the email that didn't go). Anything else stays generic.
      const reason = r.body && r.body.message ? String(r.body.message).slice(0, 160) : null;
      return { ok: false, reason };
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  async confirmApplication(token) {
    if (!token) return { ok: false, state: 'unknown' };
    try {
      const r = await _applyFn({ action: 'confirm', token: String(token).slice(0, 100) });
      if (r.status === 200 && r.body) return r.body.ok ? { ok: true, state: r.body.state, coach: r.body.coach || '' } : { ok: false, state: 'unknown' };
      if (!r.status) return { ok: false, offline: true };
      return { ok: false, state: r.status === 429 ? 'busy' : 'failed' };
    } catch (e) { return { ok: false, offline: true }; }
  },
  async listCoachApplications(coachId) {
    if (!coachId) return [];
    const since = new Date(Date.now() - 120 * 86400000).toISOString();
    // Every waiting one whatever its age (the server deletes one nobody answered at 180 days), decisions for 120 days:
    // one window on both sides, so no application can wait where the coach never looks (night C review M3).
    const res = await _readAll('listCoachApplications', (countOpt) => sb.from('coach_applications').select(_APP_COLS, countOpt).eq('coach_id', coachId).or('status.eq.new,decided_at.gte."' + since + '"'),
      { order: [['created_at', false], ['id', true]], count: false });
    if (res.error && !res.rows.length) {
      if (_isNotReady(res.error)) this._appReady = false; else console.warn('listCoachApplications', res.error);
      return [];
    }
    this._appReady = true;
    return res.rows.map(mapDbApplication);
  },
  async decideCoachApplication(id, status, inviteCode) {
    if (!id || !['accepted', 'declined', 'new'].includes(status)) return { ok: false, error: new Error('Accept or decline') };
    const patch = { status };
    if (status === 'accepted') patch.invite_code = inviteCode ? String(inviteCode).slice(0, 12) : null;
    const { data, error } = await sb.from('coach_applications').update(patch).eq('id', id).select(_APP_COLS).maybeSingle();
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    if (!data) return { ok: false, error: new Error('Not one of yours') };
    return { ok: true, application: mapDbApplication(data) };
  },
  async deleteCoachApplication(id) {
    if (!id) return { ok: false };
    const { error } = await sb.from('coach_applications').delete().eq('id', id);
    return error ? { ok: false, notReady: _isNotReady(error), error } : { ok: true };
  },

  // ---------- PROGRAM TEMPLATES ----------
  async listTemplates(coachId) {
    // RLS already filters to current coach's templates
    const res = await _readAll('listTemplates', (countOpt) => sb.from('program_templates').select('*', countOpt), { count: false });
    if (res.error && !res.rows.length) { console.warn('listTemplates', res.error); return []; }
    return res.rows.map(mapDbTemplate);
  },
  async addTemplate(tpl) {
    const { error } = await sb.from('program_templates').insert(mapJsTemplate(tpl));
    if (error) throw error;
  },
  async deleteTemplate(id) {
    const { error } = await sb.from('program_templates').delete().in('id', [id]);
    if (error) throw error;
  },
  // A template renamed or rewritten in place (the self-coached lifter's own, lifter-program.js): name and payload only.
  // RLS tpl_coach_all lets the owner (coach_id = auth.uid()) write their own; nobody else's.
  async updateTemplate(id, patch) {
    const row = {};
    if (patch && typeof patch.name === 'string') row.name = patch.name;
    if (patch && patch.payload !== undefined) row.payload = patch.payload;
    if (!id || !Object.keys(row).length) return;
    // .select: a policy that says no, or a template deleted elsewhere, updates no row and reports no error
    const { data, error } = await sb.from('program_templates').update(row).in('id', [id]).select('id');
    if (error) throw error;
    if (!data || !data.length) throw new Error('That template isn’t there any more');
  },

  // ---------- WORKOUT LOGS ----------
  // Every set, paged (_readAll): the lifter's own oldest first and as logged within a day, the
  // roster's 10 lifters a read (a small sort a page; each lifter's sets in that same order). Use
  // .in() — .eq() fails on UUID columns under RLS in this project.
  async _readLogs(label, ids, size, ceiling) {
    const run = () => _readAllIn(label, ids, size, (c, countOpt) => sb.from('workout_logs').select(_logCols(), countOpt).in('athlete_id', c), { order: _LOG_ORDER_DESC, tiebreak: ['id'], ceiling });
    let res = await run();
    if (res.error && !res.rows.length && !_noLogGear && _missingCol(res.error, ['gear'])) { _noLogGear = true; res = await run(); }
    if (res.error && !res.rows.length) { console.warn(label, res.error); return []; }
    return res.rows.reverse().map(mapDbLog);
  },
  async listLogsForAthlete(athleteId) {
    return this._readLogs('listLogsForAthlete', [athleteId], 1);
  },
  async listLogsForAthletes(athleteIds) {
    if (!athleteIds.length) return [];
    return this._readLogs('listLogsForAthletes', athleteIds, 10);
  },
  async addLog(log) {
    const { error } = await sb.from('workout_logs').insert(mapJsLog(log));
    if (error) throw error;
  },
  async deleteLog(id) {
    const { error } = await sb.from('workout_logs').delete().in('id', [id]);
    if (error) throw error;
  },
  // A set rated or edited after it was logged (20 Nov; WALK2-F2: Edit this set changes the weight and reps too, and
  // only the RPE and the estimate were sent, so the row kept the old reps with the new estimate). Every edited field
  // goes up with the estimates worked out from them; a field the change doesn't carry (an older queued rating) is left
  // as it is. The row must exist: an update that found nothing (the insert still on its way) throws, so the outbox
  // tries again later.
  async updateLog(id, f) {
    const patch = { rpe: f.rpe >= 1 && f.rpe <= 10 ? Math.round(f.rpe * 10) / 10 : 0, e1rm: Number(f.e1rm) || 0, e1rm_comp: Number(f.e1rmComp) || 0 };
    if (f.weight != null && f.weight !== '' && isFinite(Number(f.weight)) && Number(f.weight) >= 0) patch.weight = Number(f.weight);
    if (f.reps != null && f.reps !== '' && isFinite(Number(f.reps)) && Number(f.reps) >= 0) patch.reps = Math.round(Number(f.reps));
    const { data, error } = await sb.from('workout_logs').update(patch).in('id', [id]).select('id');
    if (error) throw error;
    if (!data || !data.length) throw new Error('updateLog: set not on the server yet');
  },

  // ---------- BODYWEIGHT ----------
  async listBwForAthlete(athleteId) {
    const res = await _readAll('listBw', (countOpt) => sb.from('bodyweight').select(_BW_COLS, countOpt).in('athlete_id', [athleteId]), { order: [['date', true]] });
    if (res.error && !res.rows.length) { console.warn('listBw', res.error); return []; }
    return res.rows.map(mapDbBw);
  },
  async listBwForAthletes(athleteIds) {
    if (!athleteIds.length) return [];
    const res = await _readAllIn('listBwForAthletes', athleteIds, 100, (c, countOpt) => sb.from('bodyweight').select(_BW_COLS, countOpt).in('athlete_id', c), { order: [['date', true]] });
    if (res.error && !res.rows.length) { console.warn('listBwForAthletes', res.error); return _failedList(res.error); }
    return _listOf(res, mapDbBw);
  },
  async upsertBw(b) {
    const { error } = await sb.from('bodyweight').upsert(mapJsBw(b), { onConflict: 'athlete_id,date' });
    if (error) throw error;
  },

  // ---------- MEETS (competition results) ----------
  async listMeetsForAthlete(athleteId) {
    const res = await _readAll('listMeets', (countOpt) => sb.from('meets').select('*', countOpt).in('athlete_id', [athleteId]), { order: [['meet_date', false]], count: false });
    if (res.error && !res.rows.length) { console.warn('listMeets', res.error); return []; }
    return res.rows.map(mapDbMeet);
  },
  async listMeetsForAthletes(athleteIds) {
    if (!athleteIds.length) return [];
    const res = await _readAllIn('listMeetsForAthletes', athleteIds, 100, (c, countOpt) => sb.from('meets').select('*', countOpt).in('athlete_id', c), { order: [['meet_date', false]], count: false });
    if (res.error && !res.rows.length) { console.warn('listMeetsForAthletes', res.error); return _failedList(res.error); }
    return _listOf(res, mapDbMeet);
  },
  // Insert (no id) or update (id present) — upsert on the PK. Returns the saved
  // row so the caller picks up the DB-generated id on first save.
  async saveMeet(m) {
    let { data, error } = await sb.from('meets').upsert(mapJsMeet(m)).select('*');
    if (error && !_noMeetPlanCols && _missingCol(error, ['status', 'division', 'weigh_in', 'weigh_in_at'])) {
      _noMeetPlanCols = true;
      ({ data, error } = await sb.from('meets').upsert(mapJsMeet(m)).select('*'));
    }
    if (error) throw error;
    return (data && data.length) ? mapDbMeet(data[0]) : null;
  },
  async deleteMeet(id) {
    const { error } = await sb.from('meets').delete().in('id', [id]);
    if (error) throw error;
  },
  // A coach plans (or moves) a meet for an athlete on their roster: always 'planned', never a
  // result (the server's guard refuses lifts and the weigh-in bodyweight from a coach).
  // → { ok, meet } | { ok: false, notReady } before migration-meet-calendar-2026-10-22.sql.
  async savePlannedMeet(m) {
    const row = mapJsMeet(Object.assign({}, m, { status: 'planned', bodyweight: null }));
    delete row.bodyweight_kg;
    if (_noMeetPlanCols) return { ok: false, notReady: true };
    const q = m.id ? sb.from('meets').update(row).in('id', [m.id]).select('*') : sb.from('meets').insert(row).select('*');
    const { data, error } = await q;
    if (error) {
      const nr = _isNotReady(error) || !!_missingCol(error, ['status', 'division', 'weigh_in', 'weigh_in_at']) || /row-level security/i.test(String(error.message || ''));
      if (nr && _missingCol(error, ['status', 'division', 'weigh_in', 'weigh_in_at'])) _noMeetPlanCols = true;
      return { ok: false, notReady: nr, error };
    }
    if (!data || !data.length) return { ok: false, error: new Error('Meet not found') };
    return { ok: true, meet: mapDbMeet(data[0]) };
  },
  async deletePlannedMeet(id) {
    const { data, error } = await sb.from('meets').delete().in('id', [id]).select('id');
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: !!(data && data.length) };
  },
  // The calendar drag: a block's first Monday and/or its meet date, as one narrow compare-and-swap
  // update (a conflict only means the rev moved: dates never clash with sets, so retry on the new
  // rev). dates: { startsOn?, meetDate? } (null clears). → { ok, rev } | { ok: false, notReady }.
  async setProgramDates(prog, dates) {
    if (!prog || !prog.id || _noProgramDates) return { ok: false, notReady: _noProgramDates };
    const patch = {};
    if (dates && dates.startsOn !== undefined) patch.starts_on = _isoOrNull(dates.startsOn);
    if (dates && dates.meetDate !== undefined) patch.meet_date = _isoOrNull(dates.meetDate);
    if (!Object.keys(patch).length) return { ok: true, rev: prog.rev };
    let rev = prog.rev;
    for (let i = 0; i < 4; i++) {
      const row = Object.assign({}, patch);
      if (!_noProgramRev && typeof rev === 'number') row.rev = rev;
      const { data, error } = await sb.from('programs').update(row).in('id', [prog.id]).select(_noProgramRev ? 'id' : 'id, rev');
      if (error && _missingCol(error, ['starts_on', 'meet_date'])) { _noProgramDates = true; return { ok: false, notReady: true }; }
      if (error && _isRevConflict(error)) { const t = await this.getProgramRow(prog.id); if (!t) return { ok: false, error }; rev = t.rev; continue; }
      if (error) return { ok: false, error };
      if (!data || !data.length) return { ok: false, error: new Error('Program not found') };
      // The program (and this device's base for its dates) now carries the new dates and rev.
      const nrev = data[0].rev != null ? Number(data[0].rev) : undefined;
      if ('starts_on' in patch) prog.startsOn = patch.starts_on;
      if ('meet_date' in patch) prog.meetDate = patch.meet_date;
      // Only when nothing else landed in between (a retry means the weeks may have moved: the
      // next save must still meet that change as a conflict and merge it).
      if (typeof nrev === 'number' && i === 0 && prog.rev === rev) prog.rev = nrev;
      const db = _progDatesBase[prog.id] || (_progDatesBase[prog.id] = { startsOn: null, meetDate: null });
      if ('starts_on' in patch) db.startsOn = patch.starts_on;
      if ('meet_date' in patch) db.meetDate = patch.meet_date;
      return { ok: true, rev: nrev };
    }
    return { ok: false, error: new Error('The program kept changing') };
  },

  // ---------- TEAM PROGRAMS (migration-team-programs-2026-10-22.sql) ----------
  // Until the migration runs, a coach's teams live on this device (localStorage, per coach) with
  // local: true, and a push is one compare-and-swap program save per lifter (upsertProgram merges
  // and keeps logged sets on a conflict). The next load after the migration moves them up.
  _tmKey(coachId) { return 'powa-teams-' + coachId; },
  _tmLocal(coachId, list) {
    try {
      if (list === undefined) return JSON.parse(localStorage.getItem(this._tmKey(coachId)) || '[]') || [];
      if (!list.length) localStorage.removeItem(this._tmKey(coachId)); else localStorage.setItem(this._tmKey(coachId), JSON.stringify(list));
    } catch (e) {}
    return list || [];
  },
  _mapTeam(r, members) {
    return { id: r.id, coachId: r.coach_id, name: r.name || 'Team', programName: r.program_name || '', weeks: Array.isArray(r.weeks) ? r.weeks : [],
      startsOn: r.starts_on || null, meetDate: r.meet_date || null, rev: Number(r.rev) || 0, createdAt: r.created_at, updatedAt: r.updated_at,
      members: (members || []).filter(m => m.group_id === r.id).map(m => ({ athleteId: m.athlete_id, programId: m.program_id || null,
        pushedRev: m.pushed_rev == null ? null : Number(m.pushed_rev), pushedAt: m.pushed_at || null, addedAt: m.added_at })) };
  },
  async listTeams(coachId) {
    const g = await sb.from('program_groups').select('*').eq('coach_id', coachId).order('created_at', { ascending: true });
    if (g.error) {
      if (_isNotReady(g.error)) this._teamsReady = false; else console.warn('listTeams', g.error);
      return this._tmLocal(coachId).map(t => Object.assign(t, { local: true }));
    }
    this._teamsReady = true;
    const ids = (g.data || []).map(r => r.id);
    const mr = ids.length ? await _readAllIn('listTeams members', ids, 100, (c, countOpt) => sb.from('program_group_members').select('*', countOpt).in('group_id', c), { tiebreak: ['group_id', 'athlete_id'], count: false }) : { rows: [] };
    const m = { data: mr.rows };
    const out = (g.data || []).map(r => this._mapTeam(r, m.data || []));
    // Teams kept on this device before the migration: up they go (members who left are skipped).
    const loc = this._tmLocal(coachId);
    if (loc.length) {
      const left = [];
      for (const t of loc) {
        const up = await sb.from('program_groups').insert({ id: t.id, coach_id: coachId, name: t.name, program_name: t.programName || '', weeks: t.weeks || [],
          starts_on: t.startsOn || null, meet_date: t.meetDate || null }).select('*').single();
        if (up.error) { left.push(t); continue; }
        // One by one (as addTeamMembers): a lifter who left meanwhile, or is on another team, is
        // refused alone; everyone else still comes up with the team.
        const got = [];
        for (const x of (t.members || [])) {
          const one = await sb.from('program_group_members').insert({ group_id: t.id, athlete_id: x.athleteId, coach_id: coachId, program_id: x.programId || null }).select('*');
          if (one.error) console.warn('listTeams: member not moved up', x.athleteId, one.error.message);
          else got.push(...(one.data || []));
        }
        out.push(this._mapTeam(up.data, got));
      }
      this._tmLocal(coachId, left);
      left.forEach(t => out.push(Object.assign(t, { local: true })));
    }
    return out;
  },
  // New team (no rev yet) or a master edit (compare-and-swap on rev). → { ok, team } |
  // { ok: false, conflict: true, latest } when someone saved the master meanwhile.
  async saveTeam(team) {
    if (!team || !team.coachId) return { ok: false, error: new Error('No coach') };
    const row = { name: String(team.name || 'Team').slice(0, 80), program_name: String(team.programName || '').slice(0, 120), weeks: team.weeks || [],
      starts_on: _isoOrNull(team.startsOn), meet_date: _isoOrNull(team.meetDate) };
    if (this._teamsReady === false || team.local) {
      const list = this._tmLocal(team.coachId);
      const i = list.findIndex(t => t.id === team.id);
      const saved = Object.assign({}, team, { id: team.id || _dbUuid(), rev: (Number(team.rev) || 0) + (i >= 0 ? 1 : 0), local: true, members: team.members || [] });
      if (i >= 0) list[i] = saved; else list.push(saved);
      this._tmLocal(team.coachId, list);
      return { ok: true, team: saved, local: true };
    }
    const isNew = typeof team.rev !== 'number';
    const q = isNew
      ? sb.from('program_groups').insert(Object.assign({ id: team.id || _dbUuid(), coach_id: team.coachId }, row)).select('*').single()
      : sb.from('program_groups').update(Object.assign({ rev: team.rev }, row)).eq('id', team.id).select('*').single();
    const { data, error } = await q;
    if (error && _isNotReady(error)) { this._teamsReady = false; return this.saveTeam(team); }
    if (error && _isRevConflict(error)) {
      const latest = await sb.from('program_groups').select('*').eq('id', team.id).single();
      return { ok: false, conflict: true, latest: latest.data ? this._mapTeam(latest.data, []) : null, error };
    }
    if (error) return { ok: false, error };
    return { ok: true, team: Object.assign(this._mapTeam(data, []), { members: team.members || [] }) };
  },
  async deleteTeam(team) {
    if (this._teamsReady === false || team.local) { this._tmLocal(team.coachId, this._tmLocal(team.coachId).filter(t => t.id !== team.id)); return { ok: true, local: true }; }
    const { error } = await sb.from('program_groups').delete().eq('id', team.id);
    return error ? { ok: false, error } : { ok: true };
  },
  // Add lifters (their programs stay theirs until the first push). → { ok, added: [ids], refused: [{ athleteId, reason }] }
  async addTeamMembers(team, athleteIds) {
    const ids = Array.from(new Set(athleteIds || [])).filter(Boolean);
    if (this._teamsReady === false || team.local) {
      const list = this._tmLocal(team.coachId);
      const t = list.find(x => x.id === team.id) || Object.assign({}, team, { members: [] });
      const taken = new Set(list.filter(x => x.id !== team.id).flatMap(x => (x.members || []).map(m => m.athleteId)));
      const added = [], refused = [];
      ids.forEach(a => { if (taken.has(a)) refused.push({ athleteId: a, reason: 'other-team' }); else if (!(t.members || []).some(m => m.athleteId === a)) { (t.members = t.members || []).push({ athleteId: a, programId: null }); added.push(a); } });
      if (!list.some(x => x.id === team.id)) list.push(t);
      this._tmLocal(team.coachId, list);
      return { ok: true, added, refused, local: true };
    }
    const added = [], refused = [];
    for (const a of ids) {
      const { error } = await sb.from('program_group_members').insert({ group_id: team.id, athlete_id: a, coach_id: team.coachId });
      if (!error) added.push(a);
      else refused.push({ athleteId: a, reason: /duplicate|unique/i.test(String(error.message)) ? 'other-team' : (/row-level/i.test(String(error.message)) ? 'not-on-roster' : 'error') });
    }
    return { ok: true, added, refused };
  },
  async removeTeamMember(team, athleteId) {
    if (this._teamsReady === false || team.local) {
      const list = this._tmLocal(team.coachId).map(t => t.id === team.id ? Object.assign(t, { members: (t.members || []).filter(m => m.athleteId !== athleteId) }) : t);
      this._tmLocal(team.coachId, list);
      return { ok: true, local: true };
    }
    const { error } = await sb.from('program_group_members').delete().eq('group_id', team.id).eq('athlete_id', athleteId);
    return error ? { ok: false, error } : { ok: true };
  },
  // The push (app.js pushTeamProgram builds the rows with teamPushPlan). rebuild(athleteId, fresh)
  // makes a lifter's row again from their fresh program when theirs moved meanwhile (a 'stale'
  // row): up to 3 rounds. → { results: [{ athlete_id, status, program_id, rev, weeks, retried,
  // loggedDuring }], local }. Throws { conflict: true } when the master moved (save, then push).
  // archive(prog) → { kept }: keeps a program with logged sets as a past block (app.js
  // archiveProgramIfTrained). Only the pre-migration path uses it; the RPC keeps the block itself,
  // in the push's own transaction, and says so with result.archived (the block's id).
  async pushTeamPrograms(team, rows, rebuild, archive) {
    const logged = (weeks) => { let n = 0; (weeks || []).forEach(w => (w.days || []).forEach(d => (d.exercises || []).forEach(e => (e.sets || []).forEach(s => { if (s.completed || s.skipped || s.missed) n++; })))); return n; };
    const toRpc = (r) => ({ athlete_id: r.athleteId, program_id: r.programId || r.newId || (r.newId = _dbUuid()), rev: r.rev, weeks: r.weeks, name: r.name,
      create: r.action === 'create', replace: r.action === 'replace', starts_on: _isoOrNull(r.startsOn), meet_date: _isoOrNull(r.meetDate) });
    if (this._teamsReady === false || team.local) return this._pushTeamLocal(team, rows, archive);
    const results = [];
    let pending = rows.slice();
    const meta = {};
    for (let round = 0; round < 4 && pending.length; round++) {
      const { data, error } = await sb.rpc('push_group_programs', { p_group_id: team.id, p_master_rev: team.rev, p_rows: pending.map(toRpc) });
      if (error) {
        if (_isRevConflict(error)) { const e = new Error('The team program changed: save it, then publish'); e.conflict = true; throw e; }
        if (_isNotReady(error)) { this._teamsReady = false; return this._pushTeamLocal(team, pending, archive); }
        throw error;
      }
      const byId = new Map(pending.map(r => [r.athleteId, r]));
      const next = [];
      for (const x of (Array.isArray(data) ? data : [])) {
        const row = byId.get(x.athlete_id);
        if (x.status === 'stale' && row && typeof rebuild === 'function' && round < 3) {
          const fresh = await this.getProgramRow(x.program_id).catch(() => null);
          if (fresh) {
            const again = rebuild(x.athlete_id, fresh);
            meta[x.athlete_id] = { retried: true, loggedDuring: (meta[x.athlete_id] && meta[x.athlete_id].loggedDuring) || logged(fresh.weeks) > logged(row.weeks) };
            if (again && again.action === 'same') { results.push(Object.assign({ athlete_id: x.athlete_id, status: 'same', program_id: fresh.id, rev: fresh.rev }, meta[x.athlete_id])); continue; }
            if (again) { next.push(again); continue; }
          }
        }
        // WALK2-F1 / REV-S01: a first team program refused because the lifter's one slot holds their own program
        // (their coach can't see it, so the plan said create). A team push never moves it: the coach is told its name
        // (coach_program_slot) and sends from the lifter's own page, where they are asked first.
        if (x.status === 'denied' && row && row.action === 'create' && !(meta[x.athlete_id] && meta[x.athlete_id].slotTried)) {
          meta[x.athlete_id] = Object.assign({}, meta[x.athlete_id], { slotTried: true });
          const q = await sb.rpc('coach_program_slot', { p_athlete: x.athlete_id });
          const own = q.error ? null : ((Array.isArray(q.data) ? q.data[0] : q.data) || {});
          if (own && own.status === 'lifter_own') { results.push(Object.assign({}, x, meta[x.athlete_id], { status: 'lifter_own', own_name: own.name || '' })); continue; }
        }
        const out = Object.assign({}, x, meta[x.athlete_id] || {});
        if ((x.status === 'updated' || x.status === 'created') && row) {
          out.weeks = row.weeks;
          if (x.kept) { const f = await this.getProgramRow(x.program_id).catch(() => null); if (f) out.weeks = f.weeks; }
        }
        results.push(out);
      }
      pending = next;
    }
    return { results, local: false };
  },
  // Before the migration: each lifter's program is saved with the usual compare-and-swap save,
  // after a live-link check (only lifters still on the roster come back from profiles).
  // A replaced program (not on the team yet) is read fresh, its logged sets kept as a past block
  // (archive), then overwritten with one compare-and-swap write, no merge: a set logged after that
  // read makes it 'stale' (nothing written; the block kept is only a copy). No archive, or it
  // fails: 'needs_archive', nothing written.
  async _pushTeamLocal(team, rows, archive) {
    const ids = rows.map(r => r.athleteId);
    const { data } = await sb.from('profiles').select('id, coach_id').in('id', ids);
    const linked = new Set((data || []).filter(p => p.coach_id === team.coachId).map(p => p.id));
    const anyLogged = (weeks) => (weeks || []).some(w => (w.days || []).some(d => (d.exercises || []).some(e => (e.sets || []).some(s => s && (s.completed || s.skipped || s.missed)))));
    const results = [];
    for (const r of rows) {
      if (!linked.has(r.athleteId)) { results.push({ athlete_id: r.athleteId, status: 'departed' }); continue; }
      if (r.action === 'replace' && r.programId) {
        const fresh = await this.getProgramRow(r.programId).catch(() => null);
        if (!fresh) { results.push({ athlete_id: r.athleteId, status: 'not_found', program_id: r.programId }); continue; }
        if (anyLogged(fresh.weeks)) {
          const a = typeof archive === 'function' ? await archive(fresh).catch(() => null) : null;
          if (!a || !a.kept) { results.push({ athlete_id: r.athleteId, status: 'needs_archive', program_id: r.programId }); continue; }
        }
        const row = { name: r.name, weeks: r.weeks, updated_at: new Date().toISOString() };
        if (!_noProgramRev && typeof fresh.rev === 'number') row.rev = fresh.rev;
        if (!_noProgramDates) { row.starts_on = _isoOrNull(r.startsOn); row.meet_date = _isoOrNull(r.meetDate); }
        let w = await sb.from('programs').update(row).in('id', [r.programId]).select(_noProgramRev ? 'id' : 'id, rev');
        if (w.error && 'starts_on' in row && _missingCol(w.error, ['starts_on', 'meet_date'])) {
          _noProgramDates = true; delete row.starts_on; delete row.meet_date;
          w = await sb.from('programs').update(row).in('id', [r.programId]).select(_noProgramRev ? 'id' : 'id, rev');
        }
        if (w.error && _isRevConflict(w.error)) { results.push({ athlete_id: r.athleteId, status: 'stale', program_id: r.programId }); continue; }
        if (w.error || !w.data || !w.data.length) { results.push({ athlete_id: r.athleteId, status: 'denied', program_id: r.programId, error: w.error ? String(w.error.message || w.error) : 'not written' }); continue; }
        const nrev = w.data[0].rev != null ? Number(w.data[0].rev) : undefined;
        _rememberProgBase({ id: r.programId, name: r.name, weeks: r.weeks, maxes: fresh.maxes, startsOn: row.starts_on, meetDate: row.meet_date });
        results.push({ athlete_id: r.athleteId, status: 'updated', program_id: r.programId, rev: nrev, weeks: r.weeks });
        continue;
      }
      const prog = { id: r.programId || _dbUuid(), athleteId: r.athleteId, coachId: team.coachId, name: r.name, weeks: r.weeks, rev: r.rev == null ? undefined : r.rev,
        startsOn: r.startsOn || undefined, meetDate: r.meetDate || undefined };
      try {
        const res = await this.upsertProgram(prog);
        results.push({ athlete_id: r.athleteId, status: r.programId ? 'updated' : 'created', program_id: prog.id, rev: res && res.rev, weeks: prog.weeks, retried: !!(res && res.merged), loggedDuring: !!(res && res.merged) });
      } catch (e) { results.push({ athlete_id: r.athleteId, status: 'denied', error: String(e && e.message || e) }); }
    }
    return { results, local: true };
  },

  // Several new meets in one insert (the OpenPowerlifting import).
  async addMeets(list) {
    if (!list || !list.length) return [];
    const rows = () => list.map(m => { const r = mapJsMeet(m); delete r.id; return r; });
    let { data, error } = await sb.from('meets').insert(rows()).select('*');
    if (error && !_noMeetPlanCols && _missingCol(error, ['status', 'division', 'weigh_in', 'weigh_in_at'])) {
      _noMeetPlanCols = true;
      ({ data, error } = await sb.from('meets').insert(rows()).select('*'));
    }
    if (error) throw error;
    return (data || []).map(mapDbMeet);
  },

  // ---------- SESSION NOTES ----------
  async listNotesForAthlete(athleteId) {
    const res = await _readAll('listNotes', (countOpt) => sb.from('session_notes').select(_NOTE_COLS, countOpt).in('athlete_id', [athleteId]), { order: [['date', true], ['created_at', true]] });
    if (res.error && !res.rows.length) { console.warn('listNotes', res.error); return []; }
    return res.rows.map(mapDbNote);
  },
  async listNotesForAthletes(athleteIds) {
    if (!athleteIds.length) return [];
    const res = await _readAllIn('listNotesForAthletes', athleteIds, 100, (c, countOpt) => sb.from('session_notes').select(_NOTE_COLS, countOpt).in('athlete_id', c), { order: [['date', true], ['created_at', true]] });
    if (res.error && !res.rows.length) { console.warn('listNotesForAthletes', res.error); return _failedList(res.error); }
    return _listOf(res, mapDbNote);
  },
  async addNote(n) {
    const { error } = await sb.from('session_notes').insert(mapJsNote(n));
    if (error) throw error;
  },

  // Upsert coach feedback for a session (athlete_id + date). Creates a row
  // if no athlete note exists yet, otherwise updates the coach_comment columns.
  async upsertCoachComment({ athleteId, date, coachId, comment }) {
    // First, check if a session_notes row already exists for this athlete/date.
    const { data: existing, error: selErr } = await sb.from('session_notes')
      .select('id')
      .eq('athlete_id', athleteId)
      .eq('date', date)
      .limit(1);
    if (selErr) throw selErr;

    if (existing && existing.length) {
      const { error } = await sb.from('session_notes')
        .update({
          coach_comment: comment,
          coach_comment_at: new Date().toISOString(),
          coach_id: coachId
        })
        .in('id', [existing[0].id]);
      if (error) throw error;
      return existing[0].id;
    }
    // Create a fresh row with just the coach feedback.
    const { data: ins, error } = await sb.from('session_notes')
      .insert({
        athlete_id: athleteId,
        date,
        coach_comment: comment,
        coach_comment_at: new Date().toISOString(),
        coach_id: coachId
      })
      .select('id');
    if (error) throw error;
    return ins?.[0]?.id;
  },

  // ---------- CHECK-INS ----------
  async listCheckins(athleteId) {
    const res = await _readAll('listCheckins', (countOpt) => sb.from('checkins').select('*', countOpt).eq('athlete_id', athleteId), { order: [['week_start', false]], count: false });
    if (res.error && !res.rows.length) { console.warn('listCheckins', res.error); return []; }
    return res.rows.map(mapDbCheckin);
  },
  async listCheckinsForAthletes(athleteIds) {
    if (!athleteIds.length) return [];
    const res = await _readAllIn('listCheckinsForAthletes', athleteIds, 100, (c, countOpt) => sb.from('checkins').select('*', countOpt).in('athlete_id', c), { order: [['week_start', false]], count: false });
    if (res.error && !res.rows.length) { console.warn('listCheckinsForAthletes', res.error); return _failedList(res.error); }
    return _listOf(res, mapDbCheckin);
  },
  // Upsert by (athlete_id, week_start) — if a check-in for that week exists, replace it.
  async upsertCheckin(c) {
    const payload = mapJsCheckin(c);
    const { error } = await sb.from('checkins')
      .upsert(payload, { onConflict: 'athlete_id,week_start' });
    if (error) throw error;
  },

  // ---------- CHECK-IN QUESTIONS (migration-checkin-questions-2026-10-22.sql) ----------
  // A coach reads their own questions from the table (RLS). An athlete gets their current coach's
  // active questions meant for them from my_checkin_questions(), which leaves out who else a
  // targeted question went to (migration-security-2026-10-22.sql; before it runs the table
  // policy still serves the athlete, and the RPC 404s). Before the feature's migration everything
  // here returns empty / { ok: false, notReady: true }, so the app simply shows no questions.
  async listCheckinQuestions() {
    const [own, mine] = await Promise.all([
      sb.from('checkin_questions').select('*').order('position', { ascending: true }).order('created_at', { ascending: true }),
      sb.rpc('my_checkin_questions')
    ]);
    if (own.error && !_isNotReady(own.error)) console.warn('listCheckinQuestions', own.error);
    if (mine.error && !_isNotReady(mine.error)) console.warn('my_checkin_questions', mine.error);
    const out = [], seen = new Set();
    [].concat(own.error ? [] : (own.data || []), mine.error ? [] : (mine.data || [])).forEach(r => {
      if (!r || seen.has(r.id)) return;
      seen.add(r.id); out.push(mapDbCheckinQuestion(r));
    });
    return out.sort((a, b) => (a.position - b.position) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  },
  async saveCheckinQuestion(q) {
    const row = mapJsCheckinQuestion(q);
    const { data, error } = q.id && !String(q.id).startsWith('tmp-')
      ? await sb.from('checkin_questions').update(row).eq('id', q.id).select().single()
      : await sb.from('checkin_questions').insert(row).select().single();
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: true, question: mapDbCheckinQuestion(data) };
  },
  async deleteCheckinQuestion(id) {
    const { error } = await sb.from('checkin_questions').delete().eq('id', id);
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: true };
  },
  // Answers since a date (YYYY-MM-DD): a coach gets their roster's, an athlete their own.
  async listCheckinAnswers(sinceIso) {
    const res = await _readAll('listCheckinAnswers', (countOpt) => {
      const q = sb.from('checkin_answers').select(_ANSWER_COLS, countOpt);
      return sinceIso ? q.gte('period', sinceIso) : q;
    }, { order: [['period', false]] });
    if (res.error && !res.rows.length) { if (!_isNotReady(res.error)) console.warn('listCheckinAnswers', res.error); return _failedList(res.error); }
    return _listOf(res, mapDbCheckinAnswer);
  },
  async saveCheckinAnswers(answers) {
    if (!answers || !answers.length) return { ok: true };
    const rows = answers.map(mapJsCheckinAnswer);
    const { error } = await sb.from('checkin_answers').upsert(rows, { onConflict: 'question_id,athlete_id,period' });
    if (error) return { ok: false, notReady: _isNotReady(error), error };
    return { ok: true };
  },

  // ---------- GOALS ----------
  async getGoals(athleteId) {
    const { data, error } = await sb.from('goals').select('*').in('athlete_id', [athleteId]);
    if (error) { console.warn('getGoals', error); return null; }
    return (data && data.length) ? mapDbGoals(data[0]) : null;
  },
  async listGoalsForAthletes(athleteIds) {
    if (!athleteIds.length) return [];
    const res = await _readAllIn('listGoalsForAthletes', athleteIds, 100, (c, countOpt) => sb.from('goals').select('*', countOpt).in('athlete_id', c), { tiebreak: ['athlete_id'], count: false });
    if (res.error && !res.rows.length) { console.warn('listGoalsForAthletes', res.error); return _failedList(res.error); }
    return _listOf(res, mapDbGoals);
  },
  async upsertGoals(g) {
    const row = mapJsGoals(g);
    let { error } = await sb.from('goals').upsert(row, { onConflict: 'athlete_id' });
    // Before migration-readiness-cut-2026-10-22.sql there are no cut columns: save the rest.
    if (error && (_missingCol(error, GOAL_CUT_COLS) || _isNotReady(error))) {
      GOAL_CUT_COLS.forEach(c => delete row[c]);
      ({ error } = await sb.from('goals').upsert(row, { onConflict: 'athlete_id' }));
      if (!error) return { cutSaved: false };
    }
    if (error) throw error;
    return { cutSaved: true };
  },

  // ---------- REST DAYS ----------
  async listRestForAthlete(athleteId) {
    const res = await _readAll('listRest', (countOpt) => sb.from('rest_days').select('*', countOpt).in('athlete_id', [athleteId]), { order: [['date', true]], count: false });
    if (res.error && !res.rows.length) { console.warn('listRest', res.error); return []; }
    return res.rows.map(mapDbRest);
  },
  async upsertRest(r) {
    const { error } = await sb.from('rest_days').upsert(mapJsRest(r), { onConflict: 'athlete_id,date' });
    if (error) throw error;
  },
  async deleteRest(athleteId, date) {
    const { error } = await sb.from('rest_days').delete().in('athlete_id', [athleteId]).eq('date', date);
    if (error) throw error;
  },

  // ============================================================
  // MARKETPLACE — coach publishes a program for sale, athletes buy
  // ============================================================

  // Coach submits a new marketplace program. Lands in pending_review until admin
  // creates the Lemon Squeezy product and flips status to 'published'.
  async submitMarketplaceProgram(prog) {
    const payload = mapJsMarketplaceProgram(prog);
    if (!payload.id) delete payload.id; // let DB generate it
    let { data, error } = await sb.from('marketplace_programs').insert(payload).select(MP_COLS);
    // If the taxonomy migration hasn't run yet the `category` column is
    // missing — drop it and retry so publishing still works pre-migration.
    if (error && payload.category && /category/i.test(error.message || '')) {
      delete payload.category;
      ({ data, error } = await sb.from('marketplace_programs').insert(payload).select(MP_COLS));
    }
    if (error) throw error;
    return mapDbMarketplaceProgram(data[0]);
  },

  // Update editable fields of one of your own marketplace programs (title, desc, etc.).
  // Status moves between 'pending_review' ↔ 'unpublished' from the coach side;
  // 'published' is admin-only.
  async updateMarketplaceProgram(id, patch) {
    const allowed = {};
    if (patch.title !== undefined)        allowed.title = patch.title;
    if (patch.description !== undefined)  allowed.description = patch.description;
    if (patch.tier !== undefined)         allowed.tier = patch.tier;
    if (patch.category !== undefined)     allowed.category = patch.category;
    if (patch.priceCents !== undefined)   allowed.price_cents = patch.priceCents;
    if (patch.weekCount !== undefined)    allowed.week_count = patch.weekCount;
    if (patch.status !== undefined)       allowed.status = patch.status;
    if (patch.programPayload !== undefined) allowed.program_payload = patch.programPayload;
    allowed.updated_at = new Date().toISOString();
    let { error } = await sb.from('marketplace_programs').update(allowed).eq('id', id);
    // Retry without category if the column doesn't exist yet (pre-migration).
    if (error && allowed.category !== undefined && /category/i.test(error.message || '')) {
      delete allowed.category;
      ({ error } = await sb.from('marketplace_programs').update(allowed).eq('id', id));
    }
    if (error) throw error;
  },

  async deleteMarketplaceProgram(id) {
    const { error } = await sb.from('marketplace_programs').delete().eq('id', id);
    if (error) throw error;
  },

  // Public: list all published marketplace programs (anyone — signed in or not)
  async listPublishedPrograms({ tier, search } = {}) {
    const { data, error } = await _mpSelect((cols) => {
      let q = sb.from('marketplace_programs').select(cols).eq('status', 'published').order('sold_count', { ascending: false });
      if (tier) q = q.eq('tier', tier);
      if (search) {
        // Match title OR description so search isn't title-only. Sanitize the term
        // for PostgREST's .or() grammar (commas/parens are separators there).
        const term = String(search).replace(/[,()]/g, ' ').trim();
        if (term) q = q.or('title.ilike.%' + term + '%,description.ilike.%' + term + '%');
      }
      return q;
    });
    if (error) { console.warn('listPublishedPrograms', error); return []; }
    return (data || []).map(mapDbMarketplaceProgram);
  },

  // Coach: list every marketplace program I've published (any status)
  async listMyPublishedPrograms(coachId) {
    const res = await _readAll('listMyPublishedPrograms', (countOpt) => sb.from('marketplace_programs').select(MP_COLS, countOpt).eq('coach_id', coachId), { order: [['created_at', false]], count: false });
    if (res.error && !res.rows.length) { console.warn('listMyPublishedPrograms', res.error); return []; }
    return res.rows.map(mapDbMarketplaceProgram);
  },

  // Single program fetch for the buy page
  async getMarketplaceProgram(id) {
    const { data, error } = await _mpSelect((cols) => sb.from('marketplace_programs').select(cols).eq('id', id).limit(1));
    if (error) throw error;
    return (data && data[0]) ? mapDbMarketplaceProgram(data[0]) : null;
  },

  // Sales — buyer side: list everything I've ever bought
  async listMyPurchases(buyerId) {
    const res = await _salesRead('listMyPurchases', (cols, countOpt) => sb.from('program_sales').select(cols, countOpt).eq('buyer_id', buyerId));
    if (res.error && !res.rows.length) { console.warn('listMyPurchases', res.error); return []; }
    return res.rows.map(mapDbSale);
  },

  // A token for one Buy tap (sql/migration-purchase-safety-2026-12-13.sql, program_checkout_start): made for the
  // signed-in account by the database, it rides the checkout URL so the webhook gives the program to THIS account
  // whatever email is typed at checkout. null before the migration or on any failure: the checkout goes without it
  // (the webhook then matches by email, as before). { token } or { refused: message } when the listing is off sale.
  async programCheckoutStart(marketplaceProgramId) {
    try {
      const { data, error } = await sb.rpc('program_checkout_start', { p_listing: marketplaceProgramId });
      if (error) {
        if (/not on sale/i.test(String(error.message || ''))) return { refused: 'This program isn\'t on sale right now.' };
        if (!_isNotReady(error)) console.warn('programCheckoutStart', error.message);
        return null;
      }
      return typeof data === 'string' && /^[0-9a-f-]{36}$/i.test(data) ? { token: data } : null;
    } catch (e) { return null; }
  },

  // Paid orders held for this account's own confirmed email (a buyer who paid before signing up, or with no account
  // yet): they become this account's sales now. { claimed, programs: [marketplace_program_id...] }; 0 on any failure.
  async claimHeldPurchases() {
    try {
      const { data, error } = await sb.rpc('claim_held_purchases');
      if (error || !data) return { claimed: 0, programs: [] };
      return { claimed: Number(data.claimed) || 0, programs: (data.programs || []).map(p => p.marketplace_program_id).filter(Boolean) };
    } catch (e) { return { claimed: 0, programs: [] }; }
  },

  // Admin: paid orders that could not become a sale (program_sale_holds), open ones first. [] before the migration.
  async adminListHolds() {
    const { data, error } = await sb.from('program_sale_holds')
      .select('id, provider, ls_order_id, apple_transaction_id, marketplace_program_id, buyer_id, checkout_email, amount_cents, reason, detail, test_mode, created_at, resolved_at, resolution')
      .order('created_at', { ascending: false }).limit(200);
    if (error) { if (!_isNotReady(error)) console.warn('adminListHolds', error.message); return []; }
    return data || [];
  },
  async adminHoldDeliver(holdId, email) {
    const { data, error } = await sb.rpc('admin_hold_deliver', { p_hold: holdId, p_email: String(email || '').trim() });
    if (error) throw new Error(error.message || 'Could not deliver it.');
    return data;
  },
  async adminHoldClose(holdId, note) {
    const { error } = await sb.rpc('admin_hold_close', { p_hold: holdId, p_note: note || '' });
    if (error) throw new Error(error.message || 'Could not close it.');
  },

  // A program the lifter owns, ready to start: checks the sale (not refunded), reads the payload through
  // get_marketplace_payload and gives back { name, weeks } with ids on every week, day, exercise and set and the
  // weights blank (the author's choice: reps, RPE, tempo and notes are theirs, the weights are the lifter's).
  // It WRITES NOTHING (TLX-04, the owner 9 Dec: "Installing a bought program should not delete a lifter's current
  // program"): owning is the sale row; starting it is athlete.html's own path (preview, the old block kept as a past
  // block, Undo). A coached lifter can own one too; starting it while coached is not offered there.
  async ownedProgram(marketplaceProgramId) {
    const uid = await this.getUserId();
    if (!uid) throw new Error('Not signed in');

    // Verify the buyer actually purchased this program — and that the sale
    // hasn't been refunded/voided (payout_status='cancelled' is set by the
    // marketplace webhook's order_refunded path). A refunded buyer must not be
    // able to claim/re-claim the program.
    const { data: sales, error: salesErr } = await sb.from('program_sales')
      .select('id')
      .eq('buyer_id', uid)
      .eq('marketplace_program_id', marketplaceProgramId)
      .neq('payout_status', 'cancelled')
      .limit(1);
    if (salesErr) throw salesErr;
    if (!sales || !sales.length) throw new Error('No purchase record found. Did the payment go through?');

    // The listing's title (public while it is on sale). A listing taken off sale later is still the buyer's: its
    // payload comes through get_marketplace_payload (a buyer's right), and the name from the payload.
    const { data: progRows } = await sb.from('marketplace_programs')
      .select('id, title').eq('id', marketplaceProgramId).limit(1);
    const mp = { title: progRows && progRows[0] ? progRows[0].title : null };
    mp.programPayload = await _marketplacePayload(marketplaceProgramId);
    if (!mp.title) mp.title = (mp.programPayload && (mp.programPayload.name || mp.programPayload.title)) || 'Your program';
    if (!mp.programPayload || !mp.programPayload.weeks || !mp.programPayload.weeks.length) {
      throw new Error('Purchased program is empty (contact support).');
    }

    // Strip weights AND ensure every week/day/exercise/set has a unique ID.
    // Marketplace payloads sometimes arrive without IDs (depends on how the
    // coach's template was serialised) — missing IDs cause the dropdown to
    // collapse all days into one ambiguous option.
    const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random()*16|0, v = c==='x'?r:(r&0x3|0x8); return v.toString(16); });
    const weeks = _cleanWeekNumbers(mp.programPayload.weeks).map(wk => ({
      ...wk,
      id: wk.id || newId(),
      days: (wk.days || []).map(day => ({
        ...day,
        id: day.id || newId(),
        exercises: (day.exercises || []).map(ex => ({
          ...ex,
          id: ex.id || newId(),
          sets: (ex.sets || []).map(s => ({
            ...s,
            id: s.id || newId(),
            weight: 0,
            completed: false,
            completedAt: null
          }))
        }))
      }))
    }));

    // Nothing is deleted or written here: the caller starts it (or keeps it for later).
    const out = { name: mp.title, weeks };
    if (Array.isArray(mp.programPayload.setFields)) out.setFields = mp.programPayload.setFields;
    return out;
  },

  // Sales — coach side: list every sale of my programs (earnings dashboard)
  async listMySales(coachId) {
    const res = await _salesRead('listMySales', (cols, countOpt) => sb.from('program_sales').select(cols, countOpt).eq('coach_id', coachId));
    if (res.error && !res.rows.length) { console.warn('listMySales', res.error); return []; }
    return res.rows.map(mapDbSale).filter(x => !x.testMode);   // REV-S07: a tester's test order is no sale and no earnings
  },

  // ----- Marketplace reviews -------------------------------------------------
  // Public read. Buyers (verified via program_sales by RLS) upsert one review
  // per program. See migration-marketplace-reviews.sql.

  // Public: all reviews for one program, newest first.
  async listProgramReviews(marketplaceProgramId) {
    const { data, error } = await sb.from('program_reviews')
      .select('*')
      .eq('marketplace_program_id', marketplaceProgramId)
      .order('created_at', { ascending: false });
    if (error) { console.warn('listProgramReviews', error); return []; }
    return (data || []).map(mapDbReview);
  },

  // Public: reviews for a set of programs at once (browse-grid rating badges).
  async listReviewsForPrograms(ids) {
    if (!ids || !ids.length) return [];
    const { data, error } = await sb.from('program_reviews')
      .select('*')
      .in('marketplace_program_id', ids);
    if (error) { console.warn('listReviewsForPrograms', error); return []; }
    return (data || []).map(mapDbReview);
  },

  // Public: every review across a coach's catalog (coach-profile social proof).
  async listReviewsForCoach(coachId) {
    const { data, error } = await sb.from('program_reviews')
      .select('*')
      .eq('coach_id', coachId)
      .order('created_at', { ascending: false });
    if (error) { console.warn('listReviewsForCoach', error); return []; }
    return (data || []).map(mapDbReview);
  },

  // Has the signed-in buyer purchased this program? (gates the review form)
  async hasPurchasedProgram(marketplaceProgramId, buyerId) {
    if (!buyerId) return false;
    const { data, error } = await sb.from('program_sales')
      .select('id')
      .eq('marketplace_program_id', marketplaceProgramId)
      .eq('buyer_id', buyerId)
      .limit(1);
    if (error) { console.warn('hasPurchasedProgram', error); return false; }
    return !!(data && data.length);
  },

  // Buyer upserts their review (one per program — onConflict updates in place).
  async upsertProgramReview({ marketplaceProgramId, coachId, buyerId, buyerName, rating, body }) {
    const row = {
      marketplace_program_id: marketplaceProgramId,
      coach_id: coachId,
      buyer_id: buyerId,
      buyer_name: buyerName || null,
      rating: rating,
      body: body || null,
      updated_at: new Date().toISOString()
    };
    const { data, error } = await sb.from('program_reviews')
      .upsert(row, { onConflict: 'marketplace_program_id,buyer_id' })
      .select('*');
    if (error) throw error;
    return data && data[0] ? mapDbReview(data[0]) : null;
  },

  async deleteProgramReview(id) {
    const { error } = await sb.from('program_reviews').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

  // ---- Coach ↔ athlete messaging --------------------------------------
  // Full thread between one coach and one athlete, oldest → newest.
  // opts.strict: a failed read throws (the thread says "Couldn't load messages"), never [] ("No messages yet").
  async listMessages(coachId, athleteId, opts) {
    if (!coachId || !athleteId) return [];
    const { data, error } = await sb.from('messages')
      .select('*')
      .eq('coach_id', coachId)
      .eq('athlete_id', athleteId)
      .order('created_at', { ascending: true });
    if (error) { console.warn('listMessages', error); if (opts && opts.strict) throw Object.assign(new Error('messages read failed'), { readFailed: true }); return []; }
    return (data || []).map(mapDbMessage);
  },

  // Post a message. `senderId` is whichever party is currently signed in.
  async sendMessage({ coachId, athleteId, senderId, body, meta }) {
    const row = {
      coach_id: coachId,
      athlete_id: athleteId,
      sender_id: senderId,
      body: (body || '').trim()
    };
    if (meta && typeof meta === 'object') row.meta = meta;
    let { data, error } = await sb.from('messages').insert(row).select('*');
    // Before migration-reactions.sql there is no `meta` column: send the text alone.
    if (error && row.meta && _isNotReady(error)) {
      delete row.meta;
      ({ data, error } = await sb.from('messages').insert(row).select('*'));
    }
    if (error) throw error;
    _threadSeq++;
    const m = data && data[0] ? mapDbMessage(data[0]) : null;
    if (m && !m.meta && meta) m.meta = meta;
    return m;
  },

  // ---- Voice notes (migration-voice-notes-2026-10-22.sql) ----------------
  // The file goes to the private `voice-notes` bucket at <coach>/<athlete>/<sender>/<id>.<ext>,
  // then the message row points at it. `id` is made on the phone, so a queued note sent twice
  // (an outbox replay) lands once. If the row can't be written the upload is removed again, so
  // a failed send never leaves an orphaned recording behind.
  // Throws an Error with .offline (keep it queued), .notReady (migration not run) or neither.
  voiceNotePath({ coachId, athleteId, senderId, id, mime }) {
    const b = String(mime || '').split(';')[0].trim().toLowerCase();
    const ext = b === 'audio/webm' ? 'webm' : b === 'audio/ogg' ? 'ogg' : b === 'audio/aac' ? 'aac' : 'm4a';
    return coachId + '/' + athleteId + '/' + senderId + '/' + id + '.' + ext;
  },
  _voiceErr(error, fallback) {
    const msg = String((error && (error.message || error.error || error.details)) || fallback || 'voice note failed');
    const e = new Error(msg);
    const status = String((error && (error.statusCode || error.status)) || '');
    e.offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|networkerror|network request|load failed|timed? ?out|aborted/i.test(msg);
    e.notReady = !e.offline && (/bucket not found/i.test(msg) || (status === '404' && /bucket/i.test(msg)) || _isNotReady(error));
    e.status = status; e.code = String((error && error.code) || '');
    // A definite no (policy, link gone, file too big / wrong type): retrying can never work.
    // Anything else (5xx, 429, an expired token, unknown) is worth another go later.
    e.refused = !e.offline && (e.notReady || e.code === '42501' || e.code === '23503' || status === '403' || status === '413' || status === '415'
      || /row-level security|violates|payload too large|too large|mime type|not supported/i.test(msg));
    return e;
  },
  async sendVoiceNote({ id, coachId, athleteId, senderId, blob, mime, dur, peaks }) {
    if (!id || !coachId || !athleteId || !senderId || !blob) throw new Error('bad voice note');
    const type = String(mime || blob.type || 'audio/mp4').split(';')[0].trim().toLowerCase();
    const path = this.voiceNotePath({ coachId, athleteId, senderId, id, mime: type });
    let up;
    try { up = await sb.storage.from('voice-notes').upload(path, blob, { contentType: type, upsert: false, cacheControl: '31536000' }); }
    catch (e) { throw this._voiceErr(e); }
    // Already there: a replay of a note whose upload landed last time. Carry on to the row.
    if (up && up.error && !/already exists|duplicate|409/i.test(String(up.error.message || '') + ' ' + String(up.error.statusCode || ''))) throw this._voiceErr(up.error);
    const d = Math.round(Math.max(0.1, Math.min(120, Number(dur) || 0)) * 10) / 10;
    const meta = { type: 'voice', path, dur: d, peaks: (peaks || []).slice(0, 32).map(v => Math.max(0, Math.min(100, Math.round(Number(v) || 0)))), mime: type };
    const s = Math.round(d);
    const row = { id, coach_id: coachId, athlete_id: athleteId, sender_id: senderId, body: 'Voice note · ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'), meta };
    let res;
    try { res = await sb.from('messages').insert(row).select('*'); }
    catch (e) { res = { error: e }; }
    if (res.error && /duplicate|unique|23505/i.test(String(res.error.message || '') + ' ' + res.error.code)) {
      const again = await sb.from('messages').select('*').eq('id', id).maybeSingle();
      if (again && again.data) { _threadSeq++; return mapDbMessage(again.data); }
    }
    if (res.error) {
      // The row didn't land: take the file back out (best effort; the queue re-uploads on retry).
      try { await sb.storage.from('voice-notes').remove([path]); } catch (e) {}
      throw this._voiceErr(res.error);
    }
    _threadSeq++;
    const m = res.data && res.data[0] ? mapDbMessage(res.data[0]) : null;
    if (m && !m.meta) m.meta = meta;
    return m;
  },
  // The newest voice note `senderId` sent in this thread (Train's "voice note" row), or null.
  async latestVoiceFrom(senderId, coachId, athleteId) {
    if (!senderId || !coachId || !athleteId) return null;
    const { data, error } = await sb.from('messages').select('*')
      .eq('coach_id', coachId).eq('athlete_id', athleteId).eq('sender_id', senderId).eq('meta->>type', 'voice')
      .order('created_at', { ascending: false }).limit(1);
    if (error || !data || !data[0]) return null;   // before the migration there's no meta: nothing to show
    return mapDbMessage(data[0]);
  },
  // A short-lived link to play a note (either person on the thread). Cached until near expiry.
  _voiceUrls: {},
  async voiceNoteUrl(path) {
    if (!path) return null;
    const c = this._voiceUrls[path];
    if (c && c.until > Date.now()) return c.url;
    const { data, error } = await sb.storage.from('voice-notes').createSignedUrl(path, 3600);
    if (error || !data) throw this._voiceErr(error, 'no link');
    const url = data.signedUrl || data.signedURL;
    this._voiceUrls[path] = { url, until: Date.now() + 50 * 60000 };
    return url;
  },
  // Account deletion: remove every recording this person made (the storage policy lets only the
  // sender delete; the delete-account function sweeps the other side of their threads).
  async purgeMyVoiceNotes(uid) {
    return this._removeVoicePaths(await this._myVoicePaths(uid));
  },
  async _myVoicePaths(uid) {
    if (!uid) return [];
    try {
      // Every one of them (paged: a .limit() past 1000 still stopped at 1000, and the rest stayed in storage).
      const res = await _readAll('voice notes to remove', (countOpt) => sb.from('messages').select('id, meta', countOpt).eq('sender_id', uid).eq('meta->>type', 'voice'), { count: false });
      if (res.error && !res.rows.length) return [];
      return res.rows.map(r => r.meta && r.meta.path).filter(p => typeof p === 'string' && p.indexOf(uid + '/') > 0);
    } catch (e) { return []; }
  },
  async _removeVoicePaths(paths) {
    paths = paths || [];
    for (let i = 0; i < paths.length; i += 100) {
      try { await sb.storage.from('voice-notes').remove(paths.slice(i, i + 100)); } catch (e) {}
    }
    return paths.length;
  },

  // ---- Reactions (migration-reactions.sql). One per person per message / post;
  // reaction null = removed. Reads fail soft to [] before the migration runs.
  async listMessageReactions(coachId, athleteId) {
    if (!coachId || !athleteId) return [];
    const { data, error } = await sb.from('message_reactions').select('*').eq('coach_id', coachId).eq('athlete_id', athleteId);
    if (error) { if (_isNotReady(error)) return []; throw error; }
    return (data || []).map(mapDbReaction);
  },
  async setMessageReaction({ messageId, coachId, athleteId, userId, reaction }) {
    const { error } = await sb.from('message_reactions').upsert({
      message_id: messageId, user_id: userId, coach_id: coachId, athlete_id: athleteId, reaction: reaction || null
    }, { onConflict: 'message_id,user_id' });
    // .code rides along: 42501 is the coach-lifter link having ended (row 59), which the thread shows as
    // read-only (app.js msgLinkRefused) instead of these words.
    if (error) { const e = new Error(_isNotReady(error) ? 'Reactions switch on with the next update' : (error.message || 'Could not react')); e.notReady = _isNotReady(error); e.code = error.code || ''; throw e; }
    return true;
  },
  subscribeMessageReactions(filter, onChange) {
    if (!filter || !filter.column || !filter.value || typeof onChange !== 'function') return null;
    try {
      const tag = 'msgreact:' + filter.column + ':' + filter.value + ':' + Math.random().toString(36).slice(2, 8);
      const cb = payload => { try { if (payload.new) onChange(mapDbReaction(payload.new)); } catch (e) { console.warn('subscribeMessageReactions cb', e); } };
      const ch = sb.channel(tag)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions', filter: filter.column + '=eq.' + filter.value }, cb)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'message_reactions', filter: filter.column + '=eq.' + filter.value }, cb)
        .subscribe();
      return () => { try { sb.removeChannel(ch); } catch (e) {} };
    } catch (e) { console.warn('subscribeMessageReactions', e); return null; }
  },
  async listPostReactions(postIds) {
    const ids = (postIds || []).filter(Boolean);
    if (!ids.length) return [];
    const { data, error } = await sb.from('club_post_reactions').select('*').in('post_id', ids.slice(0, 200));
    if (error) { if (_isNotReady(error)) return []; throw error; }
    return (data || []).map(mapDbReaction);
  },
  async setPostReaction({ postId, clubId, userId, reaction }) {
    const { error } = await sb.from('club_post_reactions').upsert({
      post_id: postId, user_id: userId, club_id: clubId, reaction: reaction || null
    }, { onConflict: 'post_id,user_id' });
    if (error) { const e = new Error(_isNotReady(error) ? 'Reactions switch on with the next update' : (error.message || 'Could not react')); e.notReady = _isNotReady(error); throw e; }
    return true;
  },
  subscribePostReactions(clubId, onChange) {
    if (!clubId || typeof onChange !== 'function') return null;
    try {
      const cb = payload => { try { if (payload.new) onChange(mapDbReaction(payload.new)); } catch (e) { console.warn('subscribePostReactions cb', e); } };
      const ch = sb.channel('postreact:' + clubId + ':' + Math.random().toString(36).slice(2, 8))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'club_post_reactions', filter: 'club_id=eq.' + clubId }, cb)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'club_post_reactions', filter: 'club_id=eq.' + clubId }, cb)
        .subscribe();
      return () => { try { sb.removeChannel(ch); } catch (e) {} };
    } catch (e) { console.warn('subscribePostReactions', e); return null; }
  },

  // Stamp read_at on every unread message in this thread that the signed-in
  // user did NOT send (i.e. the ones addressed to them). Clears their badge.
  async markThreadRead(coachId, athleteId, viewerId) {
    if (!coachId || !athleteId || !viewerId) return false;
    _threadSeq++;   // a thread read already on its way left before this: the badge refresh after it reads again
    const { error } = await sb.from('messages')
      .update({ read_at: new Date().toISOString() })
      .eq('coach_id', coachId)
      .eq('athlete_id', athleteId)
      .neq('sender_id', viewerId)
      .is('read_at', null);
    if (error) { console.warn('markThreadRead', error); return false; }
    return true;
  },

  // All messages addressed TO this user that are still unread — used to paint
  // per-athlete (coach side) or single (athlete side) unread badges. Paged, and only
  // the columns a badge needs (no bodies).
  async listUnreadForUser(viewerId) {
    if (!viewerId) return [];
    const res = await _readAll('listUnreadForUser', (countOpt) => sb.from('messages')
      .select('id, coach_id, athlete_id, sender_id, created_at, read_at', countOpt)
      .neq('sender_id', viewerId)
      .is('read_at', null)
      .or('coach_id.eq.' + viewerId + ',athlete_id.eq.' + viewerId), { order: [['created_at', true]] });
    if (res.error && !res.rows.length) { console.warn('listUnreadForUser', res.error); return []; }
    return res.rows.map(mapDbMessage);
  },
  // The coach's newest 500 messages (the thread digest's rows). → { rows (mapped), error }. Callers at
  // the same moment (the badges and the desk at boot) share one read; a later call always reads again,
  // and so does one made after a message was sent or heard live while the shared read was on its way
  // (_threadSeq): that read can't have it.
  _coachThreadRows(coachId) {
    const k = String(coachId);
    const cur = this._threadReads && this._threadReads[k];
    if (cur && cur.seq === _threadSeq) return cur.p;
    const p = (async () => {
      const { data, error } = await sb.from('messages')
        .select('*')
        .eq('coach_id', coachId)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) return { rows: [], error };
      return { rows: (data || []).map(mapDbMessage), error: null };
    })();
    const entry = { p, seq: _threadSeq };
    (this._threadReads || (this._threadReads = {}))[k] = entry;
    const done = () => { if (this._threadReads[k] === entry) delete this._threadReads[k]; };
    p.then(done, done);
    return p;
  },
  // The coach's inbox: the thread digest (listThreadsForCoach's: who wrote last, per lifter) and the
  // unread messages (listUnreadForUser's) for the badges and the desk, which used to take two reads
  // and two repaints a message. One read of the newest 500 gives both when those are all the coach's
  // messages; past 500 the unread are read on their own (two). Read every time, never kept: a digest
  // kept between reads and topped up from Realtime went stale whenever Realtime missed the coach's own
  // reply, and put "Message waiting" back on a lifter they had answered. → { threads (null when the
  // read failed: the desk keeps its own and reads them again shortly), unread }
  async coachInbox(coachId, opts) {
    if (!coachId) return { threads: [], unread: [] };
    const got = await this._coachThreadRows(coachId);
    // Unread = what the lifter wrote: an assistant coach's message (beta, coach-staff.js) is the team's, not the lifter's.
    const lifterOnly = (list) => (list || []).filter(m => m.senderId != null && m.senderId === m.athleteId);
    if (got.error) { console.warn('coachInbox', got.error); return { threads: null, threadsFailed: true, unread: lifterOnly(await this.listUnreadForUser(coachId)) }; }
    if (got.rows.length < 500) {
      const threads = this._threadDigest(got.rows, coachId);
      return { threads, unread: got.rows.filter(m => m.senderId != null && m.senderId !== coachId && m.senderId === m.athleteId && !m.readAt).reverse() };
    }
    // Past 500: the lifters whose last message is older than the newest 500 (one small read each), and the
    // unread read on their own, so every thread's count is whole.
    const [older, unreadAll] = await Promise.all([this._olderThreads(coachId, got.rows, opts && opts.athleteIds), this.listUnreadForUser(coachId)]);
    const unread = lifterOnly(unreadAll);
    const threads = this._threadDigest(got.rows, coachId, older.rows, unread);
    if (older.failed) threads.readFailed = true;
    return older.failed ? { threads, threadsFailed: true, unread } : { threads, unread };
  },
  // The last message of each lifter (opts.athleteIds) who has none among the newest 500: one read of one row
  // each, six at a time. A lifter's older last message can only be overtaken by a newer one, which the 500
  // would then hold, so each answer (none included) is kept for ten minutes. → { rows, failed }
  async _olderThreads(coachId, rows, athleteIds) {
    const out = { rows: [], failed: false };
    if (!Array.isArray(athleteIds) || !athleteIds.length) return out;
    const seen = {};
    (rows || []).forEach(m => { seen[m.athleteId] = true; });
    const memo = this._olderMemo || (this._olderMemo = {}), now = Date.now();
    const todo = [];
    athleteIds.forEach(id => {
      if (!id || seen[id]) return;
      const k = coachId + ':' + id, hit = memo[k];
      if (hit && now - hit.at < 10 * 60e3) { if (hit.row) out.rows.push(hit.row); }
      else todo.push(id);
    });
    for (let i = 0; i < todo.length; i += 6) {
      await Promise.all(todo.slice(i, i + 6).map(async (id) => {
        const { data, error } = await sb.from('messages').select('*')
          .eq('coach_id', coachId).eq('athlete_id', id)
          .order('created_at', { ascending: false }).limit(1);
        if (error) { out.failed = true; console.warn('olderThreads', error); return; }
        const row = data && data[0] ? mapDbMessage(data[0]) : null;
        memo[coachId + ':' + id] = { at: Date.now(), row };
        if (row) out.rows.push(row);
      }));
    }
    out.rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return out;
  },

  // Thread digest for a coach's Messages inbox: the most-recent message per
  // athlete + that athlete's unread count, in ONE query. Pulls the coach's
  // recent messages (newest first, capped) and reduces client-side — no extra
  // round-trip per thread. Returns [{ athleteId, lastBody, lastAt, lastSenderId,
  // unread }], newest thread first.
  // → the digest; null when the read failed (callers keep what they show and say so); a digest with
  // readFailed set when some lifters' older threads couldn't be read (opts.athleteIds, past 500).
  async listThreadsForCoach(coachId, opts) {
    if (!coachId) return [];
    const got = await this._coachThreadRows(coachId);
    if (got.error) { console.warn('listThreadsForCoach', got.error); return null; }
    if (got.rows.length < 500) return this._threadDigest(got.rows, coachId);
    const [older, unread] = await Promise.all([this._olderThreads(coachId, got.rows, opts && opts.athleteIds),
      this.listUnreadForUser(coachId).then(list => list, () => null)]);
    const threads = this._threadDigest(got.rows, coachId, older.rows, unread && unread.length ? unread : null);
    if (older.failed) threads.readFailed = true;
    return threads;
  },
  // older: each missing lifter's last message (_olderThreads, newest first, all older than `messages`); they
  // add threads but not to the four-week tally, which counts only the newest rows. unread (past 500): every
  // unread message, so a thread's count isn't only what the newest 500 hold.
  _threadDigest(messages, coachId, older, unread) {
    const byAthlete = {};
    // The coach's own work in the last four weeks (capacity.js): messages sent and weekly notes, over the
    // weeks these rows cover (500 rows can reach back less than 28 days on a big roster).
    const now = Date.now(), since = now - 28 * 864e5;
    let sent = 0, weekly = 0, oldest = null;
    (messages || []).forEach(m => {
      const at = Date.parse(m.createdAt);
      if (isFinite(at)) {
        if (oldest == null || at < oldest) oldest = at;
        if (m.senderId === coachId && at >= since) {
          if (m.meta && m.meta.weekly) weekly++;
          else if (!m.meta || !m.meta.type || m.meta.type === 'text' || m.meta.type === 'voice') sent++;
        }
      }
      let t = byAthlete[m.athleteId];
      if (!t) {
        // an assistant coach's message (beta) answers for the team: the thread reads as the coach's last word
        t = byAthlete[m.athleteId] = { athleteId: m.athleteId, lastBody: m.body, lastAt: m.createdAt, lastSenderId: m.senderId && m.senderId !== m.athleteId ? coachId : m.senderId, unread: 0 };
      }
      // Rows arrive newest-first, so the first one seen per athlete is the last message.
      if (m.senderId !== coachId && m.senderId === m.athleteId && !m.readAt) t.unread += 1;
      // The coach's last week's note (weekly-note.js), so another device knows it went.
      if (!t.weeklyAt && m.senderId === coachId && m.meta && m.meta.weekly) t.weeklyAt = m.createdAt;
    });
    const weeks = oldest == null ? 4 : Math.max(1, Math.min(4, (now - oldest) / (7 * 864e5)));
    this.threadTally = { weeks: Math.round(weeks * 100) / 100, messages: sent, notes: weekly, at: now };
    (older || []).forEach(m => {
      if (byAthlete[m.athleteId]) return;
      byAthlete[m.athleteId] = { athleteId: m.athleteId, lastBody: m.body, lastAt: m.createdAt, lastSenderId: m.senderId, unread: m.senderId !== coachId && !m.readAt ? 1 : 0 };
      if (m.senderId === coachId && m.meta && m.meta.weekly) byAthlete[m.athleteId].weeklyAt = m.createdAt;
    });
    if (Array.isArray(unread)) {
      const n = {};
      unread.forEach(m => { if (m.coachId === coachId || m.coachId == null) n[m.athleteId] = (n[m.athleteId] || 0) + 1; });
      Object.keys(byAthlete).forEach(k => { byAthlete[k].unread = Math.max(byAthlete[k].unread, n[k] || 0); });
    }
    return Object.values(byAthlete).sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
  },

  // Live message stream via Supabase Realtime. `filter` is { column, value } —
  // e.g. { column:'athlete_id', value } for one thread, or { column:'coach_id',
  // value } to watch a whole roster for badge updates. Fires onInsert(message)
  // for every new row matching the server-side filter; returns an unsubscribe
  // function (or null when unavailable). Requires the `messages` table to be in
  // the supabase_realtime publication — see migration-messages-realtime.sql.
  subscribeMessages(filter, onInsert) {
    if (!filter || !filter.column || !filter.value || typeof onInsert !== 'function') return null;
    try {
      const tag = 'msg:' + filter.column + ':' + filter.value + ':' + Math.random().toString(36).slice(2, 8);
      const ch = sb.channel(tag)
        .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages', filter: filter.column + '=eq.' + filter.value },
          payload => { _threadSeq++; try { onInsert(mapDbMessage(payload.new)); } catch (e) { console.warn('subscribeMessages cb', e); } })
        .subscribe();
      return () => { try { sb.removeChannel(ch); } catch (e) {} };
    } catch (e) { console.warn('subscribeMessages', e); return null; }
  },

  // Live read-receipt stream. Same shape as subscribeMessages but listens for
  // UPDATE (read_at stamped when the other party opens the thread). Fires
  // onUpdate(message) with the full mapped row — possible only because
  // migration-messages-realtime.sql sets REPLICA IDENTITY FULL on `messages`,
  // so UPDATE payloads carry every column, not just the PK. Returns an
  // unsubscribe function (or null when unavailable).
  subscribeMessageReads(filter, onUpdate) {
    if (!filter || !filter.column || !filter.value || typeof onUpdate !== 'function') return null;
    try {
      const tag = 'msgread:' + filter.column + ':' + filter.value + ':' + Math.random().toString(36).slice(2, 8);
      const ch = sb.channel(tag)
        .on('postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'messages', filter: filter.column + '=eq.' + filter.value },
          payload => { try { onUpdate(mapDbMessage(payload.new)); } catch (e) { console.warn('subscribeMessageReads cb', e); } })
        .subscribe();
      return () => { try { sb.removeChannel(ch); } catch (e) {} };
    } catch (e) { console.warn('subscribeMessageReads', e); return null; }
  },

  // ---- Form-check video uploads ---------------------------------------
  // Athlete uploads a video to the private `form-checks` bucket, then records
  // the metadata row. Returns the created form_check (mapped) or throws.
  async uploadFormCheck({ athleteId, coachId, file, lift, note }) {
    if (!athleteId || !coachId || !file) throw new Error('Missing upload fields');
    // Path: <athlete_id>/<timestamp>-<sanitised filename>. Leading folder must
    // be the athlete uid for the storage RLS policy to allow the write.
    const safeName = (file.name || 'clip.mp4').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60);
    const path = athleteId + '/' + Date.now() + '-' + safeName;
    const up = await sb.storage.from('form-checks').upload(path, file, {
      cacheControl: '3600', upsert: false, contentType: file.type || 'video/mp4'
    });
    if (up.error) throw up.error;
    const row = {
      athlete_id: athleteId,
      coach_id: coachId,
      storage_path: path,
      lift: lift || null,
      note: (note || '').trim() || null
    };
    const { data, error } = await sb.from('form_checks').insert(row).select('*');
    if (error) {
      // Roll back the orphaned upload so we don't leak storage on a failed row.
      try { await sb.storage.from('form-checks').remove([path]); } catch (e) {}
      throw error;
    }
    return data && data[0] ? mapDbFormCheck(data[0]) : null;
  },

  // opts.strict: a failed read throws (the list says "Couldn't load", not "No form checks yet").
  async listFormChecksForAthlete(athleteId, opts) {
    if (!athleteId) return [];
    const { data, error } = await sb.from('form_checks')
      .select('*')
      .eq('athlete_id', athleteId)
      .order('created_at', { ascending: false });
    if (error) { console.warn('listFormChecksForAthlete', error); if (opts && opts.strict) throw error; return []; }
    return (data || []).map(mapDbFormCheck);
  },

  async listFormChecksForCoach(coachId) {
    if (!coachId) return [];
    const { data, error } = await sb.from('form_checks')
      .select('*')
      .eq('coach_id', coachId)
      .order('created_at', { ascending: false });
    if (error) { console.warn('listFormChecksForCoach', error); return []; }
    return (data || []).map(mapDbFormCheck);
  },

  // Short-lived signed URL for private playback (default 1 hour).
  async formCheckSignedUrl(storagePath, expiresInSeconds) {
    if (!storagePath) return null;
    const { data, error } = await sb.storage.from('form-checks')
      // At most an hour, whatever a caller asks (review of 19 Dec). This caps the app's own links only: Storage
      // signs whatever expiry a direct API call asks for, and SQL can't change that.
      .createSignedUrl(storagePath, Math.max(60, Math.min(3600, Math.round(Number(expiresInSeconds) || 3600))));
    if (error) { console.warn('formCheckSignedUrl', error); return null; }
    return data ? data.signedUrl : null;
  },

  async replyToFormCheck(id, reply) {
    const { data, error } = await sb.from('form_checks')
      .update({ coach_reply: (reply || '').trim() || null, coach_reply_at: new Date().toISOString() })
      .eq('id', id)
      .select('*');
    if (error) throw error;
    return data && data[0] ? mapDbFormCheck(data[0]) : null;
  },

  async deleteFormCheck(id, storagePath) {
    if (storagePath) { try { await sb.storage.from('form-checks').remove([storagePath]); } catch (e) {} }
    const { error } = await sb.from('form_checks').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

  // Admin: list all pending payouts grouped by coach (for monthly payout run)
  async listPendingPayouts() {
    return (await this.listAllSalesAdmin()).filter(x => x.payoutStatus === 'pending' && !x.testMode);
  },

  // Admin: every marketplace program (any status) — used by admin review queue
  async listAllMarketplaceProgramsAdmin() {
    // With the checkout check (PAY-08) so the approve form re-opens filled; without it before that migration runs.
    let { data, error } = await sb.from('marketplace_programs')
      .select(MP_COLS + ', ls_test_mode, ls_price_cents')
      .order('created_at', { ascending: false });
    // Fall back to the other columns when the two are missing, or unreadable: migration-security-2026-10-20.sql grants
    // SELECT column by column, so a database without their grant answers 42501 "permission denied" (9 Dec audit).
    let check = 'ok';
    if (error) {
      const denied = error.code === '42501' || /permission denied/i.test(String(error.message || ''));
      if (denied || _missingCol(error, ['ls_test_mode', 'ls_price_cents'])) {
        check = denied ? 'denied' : 'missing';
        if (denied) _raWarn('marketplace checkout check unreadable: ' + String(error.message || '').slice(0, 160), null);
        ({ data, error } = await sb.from('marketplace_programs').select(MP_COLS).order('created_at', { ascending: false }));
      }
    }
    if (error) { console.warn('listAllMarketplaceProgramsAdmin', error); const none = []; none.loadError = String(error.message || 'unknown error'); return none; }
    const rows = (data || []).map(mapDbMarketplaceProgram);
    rows.checkoutCheck = check;   // 'ok', or why the checkout check isn't shown ('missing' / 'denied'); admin.html says so
    // Train like: who sells each listing, and the lifter's share (admin_listing_shares; never public). Read apart so
    // the list above works the same with or without migration-train-like-2026-12-10.sql; rows.trainLike says which.
    rows.trainLike = false;
    {
      const tl = await sb.from('marketplace_programs').select('id, seller, featured_lifter_id');
      if (!tl.error) {
        rows.trainLike = true;
        const by = {}; (tl.data || []).forEach(r => { by[r.id] = r; });
        const sh = await sb.rpc('admin_listing_shares');
        const share = {}; ((sh && sh.data) || []).forEach(r => { share[r.id] = r.lifter_share_pct; });
        rows.forEach(r => {
          const t = by[r.id]; if (!t) return;
          r.seller = t.seller === 'platform' ? 'platform' : 'coach';
          r.featuredLifterId = t.featured_lifter_id || null;
          r.lifterSharePct = share[r.id] == null ? null : Number(share[r.id]);
        });
      } else if (!_tlColsMissing(tl.error)) console.warn('listAllMarketplaceProgramsAdmin train like', tl.error);
    }
    // The App Store product of each listing (migration-apple-programs-2026-12-13.sql), read apart for the same reason;
    // rows.appleProducts says whether the column is there (the listing form says to run the file when it isn't).
    rows.appleProducts = false;
    {
      const ap = await sb.from('marketplace_programs').select('id, apple_product_id');
      if (!ap.error) {
        rows.appleProducts = true;
        const by = {}; (ap.data || []).forEach(r => { by[r.id] = r.apple_product_id || null; });
        rows.forEach(r => { r.appleProductId = by[r.id] || null; });
      }
    }
    // The review queue needs the payloads: the RPC hands them to an admin.
    await Promise.all(rows.map(async r => { try { r.programPayload = await _marketplacePayload(r.id); } catch (e) { r.programPayload = null; } }));
    return rows;
  },

  // Admin: every sale (any status) — used for payout dashboard
  // REV-S02: through admin_sales() (every column, admins only); before migration-review-fixes runs, the table as before.
  async listAllSalesAdmin() {
    const r = await sb.rpc('admin_sales');
    if (!r.error) return (r.data || []).map(mapDbSale);
    if (!_isNotReady(r.error)) { console.warn('listAllSalesAdmin', r.error); return []; }
    const { data, error } = await sb.from('program_sales')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) { console.warn('listAllSalesAdmin', error); return []; }
    return (data || []).map(mapDbSale);
  },

  // Admin: reject a marketplace submission
  async adminRejectProgram(id, reason) {
    const { error } = await sb.from('marketplace_programs').update({
      status: 'rejected',
      // Stash reason in description for now (no separate field) — admin can DM the coach
      updated_at: new Date().toISOString()
    }).eq('id', id);
    if (error) throw error;
  },

  // Admin: mark a sale (or batch of sales) as paid out to the coach
  async markPayoutsPaid(saleIds) {
    if (!saleIds || !saleIds.length) return;
    const { error } = await sb.from('program_sales')
      .update({ payout_status: 'paid', paid_at: new Date().toISOString() })
      .in('id', saleIds);
    if (error) throw error;
  },

  // Admin manual delivery: record a sale row when the webhook didn't fire.
  // Admin pastes the buyer's email + LS order ID; we look up the buyer, create the
  // sale row, and the buyer can then hit "Claim my program" on their dashboard.
  // Requires admin RLS on program_sales (already in migration-marketplace.sql).
  async adminDeliverSale({ marketplaceProgramId, buyerEmail, amountCents, lsOrderId }) {
    if (!marketplaceProgramId || !buyerEmail) throw new Error('Program ID and buyer email required');
    const { data: profs, error: profErr } = await sb.from('profiles')
      .select('id').ilike('email', buyerEmail.trim()).limit(1);
    if (profErr) throw profErr;
    if (!profs || !profs.length) throw new Error('No POWALIFTA account with that email. Buyer must sign up first.');
    const buyerId = profs[0].id;

    const { data: progs, error: pErr } = await _mpSelect((cols) => sb.from('marketplace_programs').select(cols).eq('id', marketplaceProgramId).limit(1));
    if (pErr) throw pErr;
    if (!progs || !progs.length) throw new Error('Marketplace program not found.');
    const prog = progs[0];

    const total = Number(amountCents) || prog.price_cents;
    // The webhook's split (ls-marketplace-webhook saleSplit, TLX-02): a coach's listing 80/20; a platform listing pays
    // its featured lifter the listing's share (admin_listing_shares) and no coach. No share, no delivery.
    let split;
    if (prog.seller === 'platform') {
      const sh = await sb.rpc('admin_listing_shares');
      const row = ((sh && sh.data) || []).find(r => r.id === prog.id);
      const pct = row ? Number(row.lifter_share_pct) : NaN;
      if (!row || row.lifter_share_pct == null || !(pct >= 0 && pct <= 100)) throw new Error('Set the lifter\'s share on this listing first.');
      const lifter = Math.round(total * pct / 100);
      split = { fee: total - lifter, coach: 0, lifter };
    } else {
      const fee = Math.round(total * 0.20);
      split = { fee, coach: total - fee, lifter: 0 };
    }
    const eventKey = 'manual-' + (lsOrderId || Date.now()) + '-' + buyerId.slice(0, 8);

    const saleRow = {
      marketplace_program_id: prog.id,
      buyer_id: buyerId,
      coach_id: prog.coach_id,
      amount_cents: total,
      platform_fee_cents: split.fee,
      coach_payout_cents: split.coach,
      payout_status: 'pending',
      ls_order_id: lsOrderId || null,
      ls_event_id: eventKey
    };
    if (prog.seller === 'platform') Object.assign(saleRow, { seller: 'platform', featured_lifter_id: prog.featured_lifter_id, lifter_payout_cents: split.lifter });
    const { data, error } = await sb.from('program_sales').insert(saleRow).select('id');   // REV-S02: no select('*') on sales
    if (error) {
      if (String(error.message || '').includes('duplicate')) {
        throw new Error('A sale already exists for this LS order ID.');
      }
      throw error;
    }
    await sb.from('marketplace_programs').update({
      sold_count: (prog.sold_count || 0) + 1,
      updated_at: new Date().toISOString()
    }).eq('id', prog.id);
    return data?.[0];
  },

  // Admin (in-dashboard): flip a marketplace program to published once the LS product is wired
  // `check` = { testMode, priceCents }: what the admin checked about the checkout (9 Dec audit PAY-08), written to
  // ls_test_mode / ls_price_cents so the listing can sell. Before that migration runs the listing is published
  // without them → { checkSaved: false } (it then isn't sold on powalifta.com, which is the safe side).
  async adminPublishProgram(id, lsProductId, lsVariantId, lsCheckoutUrl, check) {
    const row = {
      status: 'published',
      ls_product_id: lsProductId,
      ls_variant_id: lsVariantId,
      ls_checkout_url: lsCheckoutUrl,
      updated_at: new Date().toISOString()
    };
    if (check) { row.ls_test_mode = !!check.testMode; row.ls_price_cents = check.priceCents == null ? null : Number(check.priceCents); }
    let { error } = await sb.from('marketplace_programs').update(row).eq('id', id);
    if (error && check && _missingCol(error, ['ls_test_mode', 'ls_price_cents'])) {
      delete row.ls_test_mode; delete row.ls_price_cents;
      ({ error } = await sb.from('marketplace_programs').update(row).eq('id', id));
      if (error) throw error;
      return { checkSaved: false };
    }
    if (error) throw error;
    return { checkSaved: !!check };
  },

  // ============================================================
  // TRAIN LIKE — featured lifters and the programs POWALIFTA sells under their name (TLX-03,
  // migration-train-like-2026-12-10.sql). Every read copes with that file not having run: [] / notReady.
  // ============================================================
  // Public: the published lifters (public columns only; the agreement and the share are never granted).
  async listFeaturedLifters() {
    if (_flKnownMissing()) return [];
    const { data, error } = await sb.from('featured_lifters').select(FL_PUBLIC_COLS).eq('is_published', true).order('name');
    if (error) {
      if (!_tlNotReady(error)) console.warn('listFeaturedLifters', error);
      else try { sessionStorage.setItem('powa-fl-missing', String(Date.now())); } catch (e) { /* none */ }
      return [];
    }
    return (data || []).map(mapDbFeaturedLifter);
  },
  // The public URL of a lifter's photo in the lifter-photos bucket (null without one).
  lifterPhotoUrl(path) {
    if (!path) return null;
    try { return sb.storage.from('lifter-photos').getPublicUrl(path).data.publicUrl; } catch (e) { return null; }
  },
  // Admin: every lifter with the private columns (admin_featured_lifters). { rows, notReady, error }
  async adminListFeaturedLifters() {
    const { data, error } = await sb.rpc('admin_featured_lifters');
    if (error) return { rows: [], notReady: _tlNotReady(error), error };
    return { rows: (data || []).map(mapDbFeaturedLifter) };
  },
  // Admin: add (no id) or change a lifter. Asks for nothing back (the private columns aren't readable as a row).
  async adminSaveFeaturedLifter(l) {
    const row = mapJsFeaturedLifter(l);
    if (l.id) {
      const { error } = await sb.from('featured_lifters').update(row).eq('id', l.id);
      if (error) throw error;
      return l.id;
    }
    const id = _tlUuid();
    const { error } = await sb.from('featured_lifters').insert(Object.assign({ id }, row));
    if (error) {
      if (/duplicate|unique/i.test(String(error.message || ''))) throw new Error('Another lifter already uses that web address (slug).');
      throw error;
    }
    return id;
  },
  // Admin: a lifter's photo into the public lifter-photos bucket (2 MB, jpeg / png / webp, as the avatars bucket).
  // A new file name each time so the new picture shows at once. → the storage path to save on the lifter.
  async uploadLifterPhoto(file, lifterId) {
    if (!file) throw new Error('No file given');
    if (!lifterId) throw new Error('Save the lifter first');
    if (file.size > 2 * 1024 * 1024) throw new Error('Image too large (max 2 MB)');
    if (file.type && !/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPEG, PNG or WebP picture');
    const ext = (String(file.name || '').split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = lifterId + '/photo-' + Date.now() + '.' + ext;
    const { error } = await sb.storage.from('lifter-photos').upload(path, file, { upsert: false, cacheControl: '3600', contentType: file.type || undefined });
    if (error) throw error;
    return path;
  },
  // Admin: a new listing POWALIFTA sells under a featured lifter. coach_id is the admin (the table needs one); the
  // shop never shows it and nobody is paid it. The database refuses status 'published' without the lifter's
  // agreement on file, a published lifter and a share. → the new listing's id.
  async adminCreateListing(m) {
    const uid = await this.getUserId();
    if (!uid) throw new Error('Not signed in');
    const id = _tlUuid();
    const row = {
      id, coach_id: uid, title: m.title, description: m.description || null, tier: m.tier || 'block',
      price_cents: Math.round(Number(m.priceCents)), week_count: Number(m.weekCount) || (m.programPayload && m.programPayload.weeks ? m.programPayload.weeks.length : 0),
      status: m.status || 'pending_review', program_payload: m.programPayload,
      seller: 'platform', featured_lifter_id: m.featuredLifterId, lifter_share_pct: m.lifterSharePct == null || m.lifterSharePct === '' ? null : Number(m.lifterSharePct),
      ls_product_id: m.lsProductId || null, ls_variant_id: m.lsVariantId || null, ls_checkout_url: m.lsCheckoutUrl || null,
      updated_at: new Date().toISOString()
    };
    if (m.category) row.category = m.category;
    if (m.appleProductId) row.apple_product_id = m.appleProductId;
    if (m.check) { row.ls_test_mode = !!m.check.testMode; row.ls_price_cents = m.check.priceCents == null ? null : Number(m.check.priceCents); }
    let { error } = await sb.from('marketplace_programs').insert(row);
    if (error && m.check && _missingCol(error, ['ls_test_mode', 'ls_price_cents'])) {
      delete row.ls_test_mode; delete row.ls_price_cents;
      ({ error } = await sb.from('marketplace_programs').insert(row));
    }
    if (error && row.category && _missingCol(error, ['category'])) { delete row.category; ({ error } = await sb.from('marketplace_programs').insert(row)); }
    if (error) throw _appleProductErr(error);
    return id;
  },
  // Admin: change any listing (words, price, program, lifter, share, checkout). Only the fields given are sent.
  async adminUpdateListing(id, p) {
    const row = { updated_at: new Date().toISOString() };
    const map = { title: 'title', description: 'description', tier: 'tier', category: 'category', priceCents: 'price_cents', weekCount: 'week_count',
      status: 'status', programPayload: 'program_payload', featuredLifterId: 'featured_lifter_id', lifterSharePct: 'lifter_share_pct',
      lsProductId: 'ls_product_id', lsVariantId: 'ls_variant_id', lsCheckoutUrl: 'ls_checkout_url', appleProductId: 'apple_product_id' };
    Object.keys(map).forEach(k => { if (p[k] !== undefined) row[map[k]] = p[k] === '' ? null : p[k]; });
    if (p.check) { row.ls_test_mode = !!p.check.testMode; row.ls_price_cents = p.check.priceCents == null ? null : Number(p.check.priceCents); }
    let { error } = await sb.from('marketplace_programs').update(row).eq('id', id);
    if (error && p.check && _missingCol(error, ['ls_test_mode', 'ls_price_cents'])) {
      delete row.ls_test_mode; delete row.ls_price_cents;
      ({ error } = await sb.from('marketplace_programs').update(row).eq('id', id));
    }
    if (error) throw _appleProductErr(error);
  },

  // ============================================================
  // HYDRATION — populate the in-memory Store from Supabase
  // Called once on login / page load with active session.
  // ============================================================
  async hydrateAll(profile) {
    const empty = {
      coaches: [], athletes: [], invites: [], programs: [], programTemplates: [],
      workoutLogs: [], bodyweight: [], sessionNotes: [], goals: [], restDays: [],
      checkins: [], meets: [], checkinQuestions: [], checkinAnswers: [], programBlocks: [], painReports: [],
      marketplacePrograms: [], mySales: [], myPurchases: [],
      // Clients + payments (coach only, never the athlete's) and the intake (the athlete's own; their coach's roster's).
      clientBilling: [], clientPayments: [], intakes: [], scheduleRequests: [], coachApplications: []
    };
    // Custom check-in answers: the last 10 weeks is plenty for "today", "this week" and averages.
    const _ciSince = (() => { const d = new Date(); d.setDate(d.getDate() - 70); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();

    // The coach directory (public) loads beside everything else, never in front of it.
    const coachesP = this.listCoaches().catch((e) => { console.warn('coach list', e); return []; });

    if (!profile) { empty.coaches = await coachesP; return empty; }

    if (profile.user_type === 'coach') {
      // Coach: the roster, and beside it everything that doesn't need the roster's ids.
      const ownP = Promise.all([this.listInvites(profile.id), this.listProgramsForCoach(profile.id), this.listTemplates(profile.id),
        this.listInviteDrafts().catch(() => ({ ready: false, drafts: [], landed: [] }))]);
      const ath = await this.listAthletesForCoach(profile.id);
      empty.athletes = ath;
      const athleteIds = ath.map(a => a.id);
      const [[invs, programs, tpls, idr], logs, bw, notes, goals, checkins, meets, mp, sales, ciQs, ciAs, blocks, healthDaily, painReports, nutritionDaily, coachNotes, teams, clientBilling, clientPayments, intakes, chal, coachSettings, scheduleRequests, coachApplications] = await Promise.all([
        ownP,
        this.listLogsForAthletes(athleteIds),
        this.listBwForAthletes(athleteIds),
        this.listNotesForAthletes(athleteIds),
        this.listGoalsForAthletes(athleteIds),
        this.listCheckinsForAthletes(athleteIds),
        this.listMeetsForAthletes(athleteIds),
        this.listMyPublishedPrograms(profile.id).catch(() => []),
        this.listMySales(profile.id).catch(() => []),
        this.listCheckinQuestions().catch(() => []),
        this.listCheckinAnswers(_ciSince).catch(() => []),
        this.listProgramBlocks(athleteIds).catch(() => []),
        this.listHealthDaily(athleteIds).catch(() => []),
          this.listPainReports(athleteIds).catch(() => []),
          this.listNutritionDaily(athleteIds).catch(() => []),
          this.listCoachNotes(profile.id).catch(() => []),
          this.listTeams(profile.id).catch(() => []),
          this.listClientBilling(profile.id).catch(() => []),
          this.listClientPayments(profile.id).catch(() => []),
          this.listIntakes(profile.id, athleteIds).catch(() => []),
          // Coach challenges (challenges.js): the coach's own and their boards.
          this._chHydrate({ id: profile.id, userType: 'coach' }).catch(() => ({ challenges: [], entries: [] })),
          // The coach's own settings (progression rules…): an object, {} until anything is saved.
          this.getCoachSettings(profile.id).catch(() => ({})),
          this.listScheduleRequests(profile.id).catch(() => []),
          // Applications from the coach's public profile (night C): Clients' leads.
          this.listCoachApplications(profile.id).catch(() => [])
        ]);
        empty.challenges = chal.challenges;
        empty.challengeEntries = chal.entries;
        empty.coachSettings = coachSettings || {};
        empty.clientBilling = clientBilling;
        empty.clientPayments = clientPayments;
        empty.intakes = intakes;
        empty.scheduleRequests = scheduleRequests;
        empty.coachApplications = coachApplications;
        empty.teams = teams;
        empty.healthDaily = healthDaily;
        empty.nutritionDaily = nutritionDaily;
        empty.painReports = painReports;
        empty.coachNotes = coachNotes;
      empty.checkinQuestions = ciQs;
      empty.checkinAnswers = ciAs;
      empty.programBlocks = blocks;
      empty.invites = invs;
      empty.programs = programs;
      // WIDE-C05: each live invite's program joins the builder's programs (its lifter id 'invite:CODE'), the coach's name
      // for them rides on the invite; a draft whose invite ran out is deleted (it never hands over). What landed since
      // is told once (coach.html tellInvitesLanded).
      if (idr && idr.ready) {
        const live = {};
        empty.inviteNames = {};
        const all = {};
        (invs || []).forEach(i => { if (!i) return; all[i.code] = i; if (!i.used && (typeof inviteHoldsSeat !== 'function' || inviteHoldsSeat(i))) live[i.code] = i; });
        idr.drafts.forEach(d => {
          if (live[d.inviteCode]) { empty.programs.push(d); if (d.pendingName) empty.inviteNames[d.inviteCode] = d.pendingName; }
          // expired unused (or gone): deleted. A used invite whose draft didn't land is left alone (the server's warning).
          else if (!invs.readFailed && !(all[d.inviteCode] && all[d.inviteCode].used)) this.deleteInviteDraft(d.inviteCode).catch(() => {});
        });
        empty.inviteLanded = idr.landed;
      }
      empty.programTemplates = tpls;
      empty.workoutLogs = logs;
      empty.bodyweight = bw;
      empty.sessionNotes = notes;
      empty.goals = goals;
      empty.checkins = checkins;
      empty.meets = meets;
      empty.marketplacePrograms = mp;
      empty.mySales = sales;
      empty.coaches = await coachesP;
    } else {
      // Athlete: own data
      const [progs, logs, bw, notes, goals, rest, checkins, meets, purchases, ciQs, ciAs, blocks, brand, painReports, intake, chal, scheduleRequests] = await Promise.all([
        this.listProgramsForAthlete(profile.id),
        this.listLogsForAthlete(profile.id),
        this.listBwForAthlete(profile.id),
        this.listNotesForAthlete(profile.id),
        this.getGoals(profile.id),
        this.listRestForAthlete(profile.id),
        this.listCheckins(profile.id),
        this.listMeetsForAthlete(profile.id),
        this.listMyPurchases(profile.id).catch(() => []),
        profile.coach_id ? this.listCheckinQuestions().catch(() => []) : Promise.resolve([]),
        profile.coach_id ? this.listCheckinAnswers(_ciSince).catch(() => []) : Promise.resolve([]),
        this.listProgramBlocks([profile.id]).catch(() => []),
        profile.coach_id ? this.getMyCoachBrand().catch(() => null) : Promise.resolve(null),
        this.listPainReports([profile.id]).catch(() => []),
        this.getMyIntake(profile.id).catch(() => null),
        // Coach challenges (challenges.js): the ones this lifter is in, with their boards (none without a coach).
        profile.coach_id ? this._chHydrate({ id: profile.id, userType: 'athlete', coachId: profile.coach_id }).catch(() => ({ challenges: [], entries: [] })) : Promise.resolve({ challenges: [], entries: [] }),
        profile.coach_id ? this.listMyScheduleRequests(profile.id).catch(() => []) : Promise.resolve([])
      ]);
      // The intake questionnaire: their own answers only (never another lifter's, never billing).
      empty.intakes = intake ? [intake] : [];
      empty.challenges = chal.challenges;
      empty.challengeEntries = chal.entries;
      // Busy weeks: their own requests, this week and last.
      empty.scheduleRequests = scheduleRequests;
      empty.coachBrand = brand;
      empty.painReports = painReports;
      empty.programBlocks = blocks;
      empty.checkinQuestions = ciQs;
      empty.checkinAnswers = ciAs;
      empty.myPurchases = purchases;
      empty.programs = progs;
      empty.workoutLogs = logs;
      empty.bodyweight = bw;
      empty.sessionNotes = notes;
      empty.goals = goals ? [goals] : [];
      empty.restDays = rest;
      empty.checkins = checkins;
      empty.meets = meets;
      empty.coaches = await coachesP;

      // Athlete also needs to see their own profile + their coach
      empty.athletes = [mapDbProfileToAthlete(profile)];
      // Coach already in coaches list from listCoaches()
      // D14 (coach decisions): their coach's choice of what a leaving lifter keeps, on the coach they already read
      // (coach.leaverKeepsProgram: true / false; left unset before row 110, so the Leave dialog keeps today's words).
      if (profile.coach_id) {
        const lk = await this.myCoachLeaverKeeps();
        const mine = (empty.coaches || []).find(c => c && c.id === profile.coach_id);
        if (mine && typeof lk === 'boolean') mine.leaverKeepsProgram = lk;
      }
    }

    return empty;
  }
};

window.DB = DB;
window.sb = sb;

// ---------- SWITCH KIT hook (switch-kit.js · sql/migration-history-import-2026-10-22.sql) ----------
// History import and the full export. Before the migration runs, an import answers
// { notReady: true } and nothing is written; the export works either way.
Object.assign(DB, {
  // Every row of `table` the signed-in user may read, 1,000 at a time (one API read is
  // capped). col + ids filter (e.g. athlete_id in the roster); RLS decides the rest.
  // → { rows } | { missing: true } (the table isn't there yet) | { error }
  async skListAll(table, col, ids, order) {
    const PAGE = 1000, rows = [];
    let orders = [order, 'id'].filter(Boolean);
    for (let from = 0; from < 500000; from += PAGE) {
      // REV-S02: program_sales is read column by column (never the lifter's payout or the fee).
      let q = sb.from(table).select(table === 'program_sales' ? SALE_COLS : '*');
      if (col) q = q.in(col, ids || []);
      orders.forEach(o => { q = q.order(o, { ascending: true }); });
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error) {
        if (from === 0 && orders.includes('id') && _missingCol(error, ['id'])) { orders = orders.filter(o => o !== 'id'); from -= PAGE; continue; }
        if (/42P01|PGRST205|does not exist|could not find the table/i.test(String(error.code) + ' ' + String(error.message))) return { missing: true };
        console.warn('skListAll', table, error);
        return { error };
      }
      rows.push(...(data || []));
      if (!data || data.length < PAGE) break;
    }
    return { rows };
  },
  // Imported sets, 250 per request. A set whose import key the athlete already has is
  // skipped by the server (ON CONFLICT DO NOTHING), so a file imported twice adds nothing.
  // → { ok, notReady, insertedIds }
  async skImportLogs(logs, onProgress) {
    const insertedIds = [];
    for (let i = 0; i < logs.length; i += 250) {
      const rows = logs.slice(i, i + 250).map(l => Object.assign(mapJsLog(l), { source: 'import', import_key: l.importKey, imported_by: l.importedBy || null }));
      const { data, error } = await sb.from('workout_logs').upsert(rows, { onConflict: 'athlete_id,import_key', ignoreDuplicates: true }).select('id');
      if (error) {
        const notReady = _isNotReady(error) || !!_missingCol(error, ['source', 'import_key', 'imported_by']) || /42P10|no unique or exclusion constraint/i.test(String(error.code) + ' ' + String(error.message));
        if (!notReady) console.warn('skImportLogs', error);
        return { ok: false, notReady, error, insertedIds };
      }
      (data || []).forEach(r => insertedIds.push(r.id));
      if (onProgress) onProgress(Math.min(logs.length, i + 250));
    }
    return { ok: true, insertedIds };
  },
  // Takes an import back out (Undo, or "Remove the sets this file imported"). Only rows
  // marked as imported; the coach's delete policy also limits it to rows they imported.
  async skRemoveImported(athleteId, ids) {
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await sb.from('workout_logs').delete().in('athlete_id', [athleteId]).eq('source', 'import').in('id', ids.slice(i, i + 200));
      if (error) { console.warn('skRemoveImported', error); return { ok: false, error }; }
    }
    return { ok: true };
  },
  // A past block from a sheet, keyed so the same sheet can't be kept twice. Without the
  // migration's import_key column it falls back to a plain past block.
  async skAddImportedBlock(b) {
    const row = { athlete_id: b.athleteId, coach_id: b.coachId || null, name: String(b.name || 'Block').slice(0, 120), weeks: b.weeks || [], maxes: b.maxes || null,
      stats: b.stats || null, started_on: b.startedOn || null, ended_on: b.endedOn || null, import_key: b.importKey || null };
    const { data, error } = await sb.from('program_blocks').insert(row).select(_BLOCK_COLS).single();
    if (error) {
      if (String(error.code) === '23505') return { ok: false, duplicate: true };
      if (_missingCol(error, ['import_key'])) {
        // No key column yet: refuse a block this athlete already has under the same name
        // with the same sets and sessions (the same sheet kept twice).
        const have = await this.skBlockKeys(b.athleteId);
        const st = b.stats || {};
        if (have.some(x => x.name === row.name && x.stats && x.stats.sets === st.sets && x.stats.sessions === st.sessions)) return { ok: false, duplicate: true };
        return this.addProgramBlock(b);
      }
      return { ok: false, notReady: _isNotReady(error), error };
    }
    return { ok: true, block: Object.assign(mapDbBlock(data), { weeks: b.weeks || [] }) };
  },
  // The athlete's past blocks without their weeks, with import_key once the migration
  // has run (the desk's block list doesn't read it). → [{ id, name, stats, started_on, import_key }]
  async skBlockKeys(athleteId) {
    let cols = 'id, name, stats, started_on, import_key';
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await sb.from('program_blocks').select(cols).eq('athlete_id', athleteId).limit(1000);
      if (!error) return data || [];
      if (attempt === 0 && _missingCol(error, ['import_key'])) { cols = 'id, name, stats, started_on'; continue; }
      if (!_isNotReady(error)) console.warn('skBlockKeys', error);
      return [];
    }
    return [];
  }
});

// ---------- VIDEO REVIEW hook (video-review.js · sql/migration-form-check-annotations-2026-10-22.sql) ----------
// The coach's drawings on a form check: one row per clip (drawings normalised 0–1 with a frame
// time each, judging tags, a short caption, the compare align mark). Until the migration runs,
// a coach's review is kept on their own device (localStorage) and the lifter sees the written
// reply only; { local: true } tells the review tool to say so.
function mapDbFcAnnotation(r) {
  return { id: r.id, formCheckId: r.form_check_id, coachId: r.coach_id, drawings: Array.isArray(r.drawings) ? r.drawings : [],
    tags: r.tags || [], note: r.note || '', alignT: r.align_t == null ? null : Number(r.align_t), updatedAt: r.updated_at };
}
function _fcaLocal(fcId, doc) {
  const k = 'powa-fca-' + fcId;
  try {
    if (doc === undefined) { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : null; }
    localStorage.setItem(k, JSON.stringify(doc)); return doc;
  } catch (e) { return null; }
}
Object.assign(DB, {
  // → { ok, notReady, doc|null }
  async getFormCheckAnnotations(formCheckId) {
    if (!formCheckId) return { ok: false, doc: null };
    const { data, error } = await sb.from('form_check_annotations').select('*').eq('form_check_id', formCheckId).limit(1);
    if (error) {
      const notReady = _isNotReady(error);
      if (!notReady) console.warn('getFormCheckAnnotations', error);
      return { ok: false, notReady, doc: notReady ? _fcaLocal(formCheckId) : null };
    }
    if (data && data[0]) return { ok: true, doc: mapDbFcAnnotation(data[0]) };
    return { ok: true, doc: _fcaLocal(formCheckId) };   // a review made on this device before the table existed
  },
  // doc: { formCheckId, coachId, drawings, tags, note, alignT } → { ok, local?, notReady?, doc?, error? }
  async saveFormCheckAnnotations(doc) {
    const row = { form_check_id: doc.formCheckId, coach_id: doc.coachId, drawings: doc.drawings || [], tags: doc.tags || [],
      note: (doc.note || '').trim() || null, align_t: doc.alignT == null ? null : doc.alignT };
    const { data, error } = await sb.from('form_check_annotations').upsert(row, { onConflict: 'form_check_id' }).select('*');
    if (error) {
      if (_isNotReady(error)) { _fcaLocal(doc.formCheckId, doc); return { ok: false, local: true, notReady: true }; }
      console.warn('saveFormCheckAnnotations', error);
      return { ok: false, error };
    }
    try { localStorage.removeItem('powa-fca-' + doc.formCheckId); } catch (e) {}
    return { ok: true, doc: data && data[0] ? mapDbFcAnnotation(data[0]) : null };
  },
  // Just the compare align mark on another clip (keeps its drawings as they are).
  async saveFormCheckAlign(formCheckId, coachId, alignT) {
    const { error } = await sb.from('form_check_annotations')
      .upsert({ form_check_id: formCheckId, coach_id: coachId, align_t: alignT == null ? null : alignT }, { onConflict: 'form_check_id' });
    if (error && !_isNotReady(error)) console.warn('saveFormCheckAlign', error);
    return { ok: !error };
  }
});

// ---------- MEET DAY hook (meetday.js · sql/migration-meet-day-2026-10-22.sql) ----------
// Attempt plans ride on the planned meet (meets.attempt_plan). The board is three tables; marks go up
// through meet_day_sync (the per-cell rule lives there and in meetday.js localWins) and the results
// through finish_meet_day. Every call answers { ok, notReady } instead of throwing, so the board can stay
// local-first: before the migration runs it lives on the device (meetday.js) and Finish waits.
let _noAttemptPlan = false;
function mapDbMeetDay(r) {
  return { id: r.id, coachId: r.coach_id, name: r.name || 'Meet', date: r.meet_date, federation: r.federation || '', division: r.division || '',
    status: r.status || 'setup', flights: (r.flights && typeof r.flights === 'object') ? r.flights : {}, sec: Number(r.sec_per_attempt) || 60,
    breakSec: r.break_sec == null ? 600 : Number(r.break_sec), finishedAt: r.finished_at || null, createdAt: r.created_at, updatedAt: r.updated_at };
}
function mapDbMdLifter(r) {
  const n = (v) => (v == null ? null : Number(v));
  return { id: r.id, dayId: r.meet_day_id, athleteId: r.athlete_id || null, meetId: r.meet_id || null, name: r.name || '', sex: r.sex || null,
    flight: r.flight || 'A', lot: n(r.lot), bodyweight: n(r.bodyweight_kg), weightClass: r.weight_class || '',
    rack: (r.rack && typeof r.rack === 'object') ? r.rack : {}, live: (r.live && typeof r.live === 'object') ? r.live : null, resultMeetId: r.result_meet_id || null };
}
function mapDbMdAttempt(r) {
  return { id: r.id, lifterId: r.lifter_id || r.lifterId, lift: r.lift, n: Number(r.n), kg: r.kg == null ? null : Number(r.kg), status: r.status || 'planned',
    changes: Number(r.changes) || 0, at: Number(r.client_at != null ? r.client_at : r.at) || 0, srvAt: r.updated_at || r.srvAt || null, by: r.updated_by || r.by || null };
}
function mapJsMdLifter(l, dayId) {
  const kg = Number(l.bodyweight);
  const out = { meet_day_id: dayId || l.dayId, athlete_id: l.athleteId || null, meet_id: l.meetId || null, name: String(l.name || 'Lifter').trim().slice(0, 80),
    sex: l.sex === 'male' || l.sex === 'female' ? l.sex : null, flight: /^[A-Z]$/.test(String(l.flight || '')) ? l.flight : 'A',
    lot: Number(l.lot) >= 1 && Number(l.lot) <= 999 ? Math.round(Number(l.lot)) : null,
    bodyweight_kg: kg >= 20 && kg <= 300 ? Math.round(kg * 100) / 100 : null, weight_class: String(l.weightClass || '').slice(0, 12),
    rack: l.rack && typeof l.rack === 'object' ? l.rack : {} };
  if (l.id && !String(l.id).startsWith('local-')) out.id = l.id;
  return out;
}
Object.assign(DB, {
  _mdMap: { day: mapDbMeetDay, lifter: mapDbMdLifter, attempt: mapDbMdAttempt },
  // The coach's plan for one planned meet. → { ok, meet } | { ok: false, notReady }.
  async saveAttemptPlan(meetId, plan) {
    if (_noAttemptPlan) return { ok: false, notReady: true };
    let data, error;
    try { ({ data, error } = await sb.from('meets').update({ attempt_plan: plan || null }).in('id', [meetId]).select('*')); }
    catch (e) { return { ok: false, offline: true, error: e }; }
    if (error) {
      const nr = _isNotReady(error) || !!_missingCol(error, ['attempt_plan']);
      if (nr) _noAttemptPlan = true;
      return { ok: false, notReady: nr, offline: _isOfflineErr(error), error };
    }
    if (!data || !data.length) return { ok: false, error: new Error('Meet not found') };
    // The guard puts a plan back it doesn't allow (a lifter's own before migration-meet-corrections-2026-12-13.sql,
    // or a coached lifter over their coach's): the row answered is the truth, and "saved" waits for it (13 Dec).
    const sig = (x) => x == null ? 'none' : JSON.stringify(['squat', 'bench', 'deadlift'].map(l => x[l] || null)) + '|' + (x.src || '') + '|' + (x.target || '');
    if (sig(data[0].attempt_plan) !== sig(plan || null)) return { ok: false, refused: true, meet: mapDbMeet(data[0]) };
    return { ok: true, meet: mapDbMeet(data[0]) };
  },
  // A finished meet's called attempt, corrected through the board's Edit results (migration-meet-corrections-2026-12-13.sql).
  // → { ok, attempt, meetId, squat, bench, deadlift, made, taken, notes } | { ok: false, notReady?, offline?, error }.
  async correctMeetAttempt(dayId, lifterId, lift, n, kg, status) {
    try {
      const { data, error } = await sb.rpc('correct_meet_day_attempt', { p_day: dayId, p_lifter: lifterId, p_lift: lift, p_n: n, p_kg: kg, p_status: status });
      if (error) return { ok: false, notReady: _isNotReady(error), offline: _isOfflineErr(error), error };
      return Object.assign({ ok: true }, data || {});
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  async listMeetDays() {
    const { data, error } = await sb.from('meet_days').select('*').order('meet_date', { ascending: false }).limit(60);
    if (error) return { ok: false, notReady: _isNotReady(error), days: [] };
    return { ok: true, days: (data || []).map(mapDbMeetDay) };
  },
  async getMeetDay(id) {
    const [d, l, a] = await Promise.all([
      sb.from('meet_days').select('*').in('id', [id]).limit(1),
      sb.from('meet_day_lifters').select('*').eq('meet_day_id', id),
      sb.from('meet_attempts').select('*').eq('meet_day_id', id)
    ]);
    const err = d.error || l.error || a.error;
    if (err) return { ok: false, notReady: _isNotReady(err), error: err };
    if (!d.data || !d.data.length) return { ok: false, error: new Error('Meet day not found') };
    return { ok: true, day: mapDbMeetDay(d.data[0]), lifters: (l.data || []).map(mapDbMdLifter), attempts: (a.data || []).map(mapDbMdAttempt) };
  },
  // A new board, made on the device (meetday.js startMeetDay): the day and its lifters carry the ids
  // the device made, so a retry after a lost answer is a no-op (on conflict do nothing) and marks made
  // meanwhile are already keyed to these rows. The planned attempts go up through meet_day_sync like
  // any mark (the board's outbox), never here. → { ok } | { ok: false, notReady?, error }
  async createMeetDay(day, lifters) {
    const row = { id: day.id, name: String(day.name || 'Meet').slice(0, 80), meet_date: day.date,
      federation: String(day.federation || '').slice(0, 40), division: String(day.division || '').slice(0, 80), flights: day.flights || {},
      sec_per_attempt: Math.max(30, Math.min(300, Number(day.sec) || 60)) };
    if (day.breakSec != null) row.break_sec = Math.max(0, Math.min(3600, Math.round(Number(day.breakSec) || 0)));
    try {
      const d = await sb.from('meet_days').upsert(row, { onConflict: 'id', ignoreDuplicates: true });
      if (d.error) return { ok: false, notReady: _isNotReady(d.error), error: d.error };
      const rows = (lifters || []).map(l => mapJsMdLifter(l, day.id));
      if (rows.length) {
        const ins = await sb.from('meet_day_lifters').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
        if (ins.error) return { ok: false, notReady: _isNotReady(ins.error), error: ins.error };
      }
      return { ok: true };
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  async updateMeetDay(id, patch) {
    const row = {};
    if (patch.name !== undefined) row.name = String(patch.name || 'Meet').slice(0, 80);
    if (patch.date !== undefined) row.meet_date = patch.date;
    if (patch.federation !== undefined) row.federation = String(patch.federation || '').slice(0, 40);
    if (patch.division !== undefined) row.division = String(patch.division || '').slice(0, 80);
    if (patch.flights !== undefined) row.flights = patch.flights || {};
    if (patch.sec !== undefined) row.sec_per_attempt = Math.max(30, Math.min(300, Number(patch.sec) || 60));
    if (patch.breakSec !== undefined && patch.breakSec != null) row.break_sec = Math.max(0, Math.min(3600, Math.round(Number(patch.breakSec) || 0)));
    try {
      const { data, error } = await sb.from('meet_days').update(row).in('id', [id]).select('*');
      if (error) return { ok: false, notReady: _isNotReady(error), error };
      return { ok: !!(data && data.length), day: data && data[0] ? mapDbMeetDay(data[0]) : null };
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  // A lifter added at the table (a guest from another team), with the id the device made.
  async insertMeetDayLifter(l, dayId) {
    try {
      const { error } = await sb.from('meet_day_lifters').upsert(mapJsMdLifter(l, dayId), { onConflict: 'id', ignoreDuplicates: true });
      if (error) return { ok: false, notReady: _isNotReady(error), error };
      return { ok: true };
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  // Only the fields this laptop changed (meetday.js lifterPatch: name, sex, flight, lot, bodyweight,
  // weightClass, rack keys). Rack keys merge on the server, so two laptops never undo each other.
  async patchMeetDayLifter(id, dayId, patch) {
    const p = {};
    const map = { name: 'name', sex: 'sex', flight: 'flight', lot: 'lot', bodyweight: 'bodyweight_kg', weightClass: 'weight_class' };
    Object.keys(map).forEach(k => { if (patch && patch[k] !== undefined) p[map[k]] = patch[k] == null ? null : patch[k]; });
    if (p.bodyweight_kg != null) { const kg = Number(p.bodyweight_kg); p.bodyweight_kg = kg >= 20 && kg <= 300 ? Math.round(kg * 100) / 100 : null; }
    if (p.lot != null) { const n = Math.round(Number(p.lot)); p.lot = n >= 1 && n <= 999 ? n : null; }
    if (p.weight_class != null) p.weight_class = String(p.weight_class).slice(0, 12);
    if (patch && patch.rack && typeof patch.rack === 'object') {
      p.rack = {}; Object.keys(patch.rack).slice(0, 12).forEach(k => { p.rack[String(k).slice(0, 16)] = String(patch.rack[k] == null ? '' : patch.rack[k]).slice(0, 8); });
    }
    try {
      const { data, error } = await sb.rpc('meet_day_lifter_patch', { p_id: id, p_patch: p });
      if (error) return { ok: false, notReady: _isNotReady(error), error };
      return { ok: !!data, lifter: data ? mapDbMdLifter(data) : null };
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  async deleteMeetDayLifter(id) {
    try {
      const { error } = await sb.from('meet_day_lifters').delete().in('id', [id]);
      return { ok: !error, error };
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  // The outbox. cells: [{ lifterId, lift, n, kg, status, changes, at, base }]; live: [{ id, live }].
  // → { ok, cells: [rows as the server kept them] } | { ok: false, offline?, notReady?, error }.
  async syncMeetDay(dayId, cells, live) {
    try {
      const { data, error } = await sb.rpc('meet_day_sync', { p_day: dayId, p_cells: cells || [], p_live: live || null });
      if (error) return { ok: false, notReady: _isNotReady(error), finished: /finished/i.test(String(error.message || '')), error };
      return { ok: true, cells: ((data && data.cells) || []).map(mapDbMdAttempt), at: data && data.at };
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  async finishMeetDay(dayId) {
    try {
      const { data, error } = await sb.rpc('finish_meet_day', { p_day: dayId });
      if (error) return { ok: false, notReady: _isNotReady(error), error };
      return Object.assign({ ok: true }, data || {});
    } catch (e) { return { ok: false, offline: true, error: e }; }
  },
  // Live marks from another device at the table (RLS decides). onAttempt(row), onLifter(row, gone),
  // onDay(day): a flight start or setting moved, or the meet was finished there. → unsubscribe | null.
  subscribeMeetDay(dayId, onAttempt, onLifter, onDay) {
    try {
      const ch = sb.channel('meetday:' + dayId + ':' + Math.random().toString(36).slice(2, 8))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'meet_attempts', filter: 'meet_day_id=eq.' + dayId },
          p => { try { if (p.new && p.new.id && onAttempt) onAttempt(mapDbMdAttempt(p.new)); } catch (e) { console.warn('meetday attempt', e); } })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'meet_day_lifters', filter: 'meet_day_id=eq.' + dayId },
          p => { try {
            if (p.eventType === 'DELETE' && p.old && p.old.id && onLifter) onLifter(mapDbMdLifter(p.old), true);
            else if (p.new && p.new.id && onLifter) onLifter(mapDbMdLifter(p.new));
          } catch (e) { console.warn('meetday lifter', e); } })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'meet_days', filter: 'id=eq.' + dayId },
          p => { try { if (p.new && p.new.id && onDay) onDay(mapDbMeetDay(p.new)); } catch (e) { console.warn('meetday day', e); } })
        .subscribe();
      return () => { try { sb.removeChannel(ch); } catch (e) {} };
    } catch (e) { console.warn('subscribeMeetDay', e); return null; }
  },
  // The lifter's side: their board rows for days not finished (with the day), and their own attempts.
  // Only this lifter's own rows (a coach's account would otherwise read its lifters' rows through the
  // coach policy), only days not finished (filtered in the query, before any limit), newest day first.
  async myMeetDay() {
    const uid = await this.getUserId().catch(() => null);
    if (!uid) return { ok: true, lifter: null };
    const { data, error } = await sb.from('meet_day_lifters').select('*, meet_days!inner(*)').eq('athlete_id', uid)
      .neq('meet_days.status', 'done').limit(20);
    if (error) return { ok: false, notReady: _isNotReady(error) };
    const rows = (data || []).filter(r => r.meet_days && r.meet_days.status !== 'done')
      .sort((a, b) => String(b.meet_days.meet_date).localeCompare(String(a.meet_days.meet_date)));
    if (!rows.length) return { ok: true, lifter: null };
    const r = rows[0];
    const at = await sb.from('meet_attempts').select('*').eq('lifter_id', r.id);
    return { ok: true, lifter: mapDbMdLifter(r), day: mapDbMeetDay(r.meet_days), attempts: (at.data || []).map(mapDbMdAttempt) };
  },
  subscribeMyMeetDay(lifterId, onChange) {
    try {
      const ch = sb.channel('mymeetday:' + lifterId + ':' + Math.random().toString(36).slice(2, 8))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'meet_day_lifters', filter: 'id=eq.' + lifterId }, p => { if (p.new && onChange) onChange('lifter', mapDbMdLifter(p.new)); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'meet_attempts', filter: 'lifter_id=eq.' + lifterId }, p => { if (p.new && onChange) onChange('attempt', mapDbMdAttempt(p.new)); })
        .subscribe();
      return () => { try { sb.removeChannel(ch); } catch (e) {} };
    } catch (e) { return null; }
  }
});

// ---------- LIVE DESK (sql/migration-live-desk-2026-10-22.sql) ----------
// Per signed-in user: a 'prog' channel (programs: the coach's, or the lifter's own, so a set logged
// lands on the desk and a coach's edit reaches the phone) and, for a coach, a 'roster' channel (the
// roster's logged sets, form checks, weekly check-ins, check-in answers, session notes). Two channels
// so programs stay live even if one of the other tables is ever left out of supabase_realtime
// (Realtime refuses a whole join when one binding's table isn't published).
// Every listener is filtered server-side (coach_id, athlete_id or the roster's ids, 100 per listener)
// and Realtime still checks each row against the subscriber's SELECT policies, so a coach only ever
// receives rows of their current lifters. No DELETE listeners: a DELETE can't be filtered or
// RLS-checked, so it would reach every subscriber of the table.
// Rows go to onRow(kind, row, eventType) mapped like the rest of db.js; a program row too big for
// Realtime (or an update that left `weeks` out) arrives as { id, athleteId, coachId, rev, partial: true }
// and app.js fetches it. onStatus(status, info): status is the programs channel's ('live' | 'retry' |
// 'down' | 'paused' | 'off'); info.joined names a channel that just (re)joined, and app.js then
// reads what it may have missed (rows written before the join, or during a gap).
// The channels go on sign-out, 30 s after the tab is hidden (back when it shows) and on pagehide;
// a dropped channel comes back with backoff (1 s, 2 s, 4 s ... 30 s), then every 60 s.
const _LIVE_IN_MAX = 100;            // Realtime's in-filter takes at most 100 values
const _LIVE_HIDE_MS = 30000;
const _LIVE_MAX_TRIES = 8;
const _LIVE_SLOW_MS = 60000;         // after the backoff runs out
const _live = { spec: null, handlers: null, chans: {}, everUp: {}, hideT: null, paused: false, wired: false, status: 'off' };
function _liveNames(spec) { return spec && spec.role === 'coach' ? ['prog', 'roster'] : ['prog']; }
function _liveSetStatus(st, info) {
  _live.status = st;
  try { if (_live.handlers && _live.handlers.onStatus) _live.handlers.onStatus(st, info || {}); } catch (e) { console.warn('live status cb', e); }
}
function _liveDropOne(name) {
  const c = _live.chans[name];
  if (!c) return;
  clearTimeout(c.retryT); c.retryT = null;
  const ch = c.ch;
  c.ch = null;
  if (ch) { try { sb.removeChannel(ch); } catch (e) {} }
}
function _liveDrop() { Object.keys(_live.chans).forEach(_liveDropOne); }
function _liveEmit(kind, row, ev) {
  try { if (_live.handlers && _live.handlers.onRow) _live.handlers.onRow(kind, row, ev); } catch (e) { console.warn('live row cb', kind, e); }
}
function _liveProgramRow(raw) {
  if (!raw || !raw.id) return null;
  if (!Array.isArray(raw.weeks)) return { id: raw.id, athleteId: raw.athlete_id, coachId: raw.coach_id, rev: raw.rev != null ? Number(raw.rev) : undefined, partial: true };
  return _mapDbProgramRow(raw);
}
function _liveOpen() {
  if (!_live.spec || !_live.spec.uid || _live.paused) return;
  _liveNames(_live.spec).forEach(_liveOpenOne);
}
function _liveOpenOne(name) {
  const spec = _live.spec;
  if (!spec || !spec.uid || _live.paused) return;
  const c = _live.chans[name] || (_live.chans[name] = { ch: null, tries: 0, retryT: null, st: 'off' });
  _liveDropOne(name);
  const tag = 'live:' + spec.role + ':' + name + ':' + spec.uid + ':' + Math.random().toString(36).slice(2, 8);
  let ch;
  try {
    ch = sb.channel(tag);
    const on = (table, events, filter, kind, map) => events.forEach(event => {
      ch.on('postgres_changes', { event, schema: 'public', table, filter }, payload => {
        if (c.ch !== ch || !payload || !payload.new) return;
        const row = map(payload.new);
        if (row) _liveEmit(kind, row, payload.eventType || event);
      });
    });
    const UI = ['INSERT', 'UPDATE'];
    if (name === 'prog') {
      on('programs', UI, (spec.role === 'coach' ? 'coach_id=eq.' : 'athlete_id=eq.') + spec.uid, 'program', _liveProgramRow);
      // A lifter hears their coach's comment on a session as it is written (8 Dec: only a push or the next open
      // told them). Their own rows only; RLS gives them nothing else anyway.
      if (spec.role !== 'coach') on('session_notes', UI, 'athlete_id=eq.' + spec.uid, 'note', mapDbNote);
    } else {
      on('form_checks', UI, 'coach_id=eq.' + spec.uid, 'formcheck', mapDbFormCheck);
      on('checkin_answers', UI, 'coach_id=eq.' + spec.uid, 'answer', mapDbCheckinAnswer);
      const ids = (spec.athleteIds || []).filter(id => /^[0-9a-f-]{36}$/i.test(String(id)));
      for (let i = 0; i < ids.length; i += _LIVE_IN_MAX) {
        const f = 'athlete_id=in.(' + ids.slice(i, i + _LIVE_IN_MAX).join(',') + ')';
        on('workout_logs', ['INSERT'], f, 'log', mapDbLog);
        on('checkins', UI, f, 'checkin', mapDbCheckin);
        on('session_notes', UI, f, 'note', mapDbNote);
      }
    }
    c.ch = ch;
    ch.subscribe((status) => {
      if (c.ch !== ch) return;   // an old channel closing
      if (status === 'SUBSCRIBED') {
        const resumed = !!_live.everUp[name];
        _live.everUp[name] = true; c.tries = 0; c.st = 'live';
        if (name === 'prog') _live.status = 'live';
        _liveSetStatus(_live.status, { joined: name, resumed });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        _liveRetry(name);
      }
    });
  } catch (e) {
    console.warn('liveSubscribe', name, e);
    if (ch && c.ch !== ch) { try { sb.removeChannel(ch); } catch (e2) {} }
    _liveRetry(name);
  }
}
function _liveRetry(name) {
  _liveDropOne(name);
  const c = _live.chans[name];
  if (!c || !_live.spec || _live.paused) return;
  let wait, st;
  if (c.tries >= _LIVE_MAX_TRIES) { wait = _LIVE_SLOW_MS; st = 'down'; }   // still trying, slowly (and at once on online / show)
  else { wait = Math.min(30000, 1000 * Math.pow(2, c.tries)) + Math.floor(Math.random() * 400); c.tries++; st = 'retry'; }
  c.st = st;
  c.retryT = setTimeout(() => _liveOpenOne(name), wait);
  if (name === 'prog') _liveSetStatus(st, { wait });
}
// Back from hidden / offline: a fresh channel now for any that isn't up (app.js reads what was missed).
function _liveWake() {
  clearTimeout(_live.hideT); _live.hideT = null;
  if (!_live.spec) return;
  const wasPaused = _live.paused;
  _live.paused = false;
  _liveNames(_live.spec).forEach(name => {
    const c = _live.chans[name];
    if (wasPaused || !c || !c.ch || c.st === 'down') { if (c) c.tries = 0; _liveOpenOne(name); }
  });
}
function _livePause() {
  clearTimeout(_live.hideT); _live.hideT = null;
  if (!_live.spec || _live.paused) return;
  _live.paused = true;
  _liveDrop();
  Object.keys(_live.chans).forEach(n => { _live.chans[n].st = 'paused'; });
  _liveSetStatus('paused');
}
function _liveWire() {
  if (_live.wired) return;
  _live.wired = true;
  document.addEventListener('visibilitychange', () => {
    if (!_live.spec) return;
    if (document.visibilityState === 'hidden') { clearTimeout(_live.hideT); _live.hideT = setTimeout(_livePause, _LIVE_HIDE_MS); }
    else _liveWake();
  });
  window.addEventListener('pagehide', () => { if (_live.spec) _livePause(); });
  window.addEventListener('pageshow', (e) => { if (_live.spec && e && e.persisted) _liveWake(); });
  window.addEventListener('online', () => { if (_live.spec && document.visibilityState !== 'hidden') _liveWake(); });
  try { sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') DB.liveUnsubscribe(); }); } catch (e) {}
}
Object.assign(DB, {
  // spec: { role: 'coach' | 'athlete', uid, athleteIds }. handlers: { onRow(kind, row, ev), onStatus(st, info) }.
  // Calling it again replaces the channels (a new roster): never two sets at once. → unsubscribe fn.
  liveSubscribe(spec, handlers) {
    if (!spec || !spec.uid) return () => {};
    _liveWire();
    const same = _live.spec && _live.spec.uid === spec.uid && _live.spec.role === spec.role;
    _liveDrop();
    _live.spec = { role: spec.role === 'coach' ? 'coach' : 'athlete', uid: spec.uid, athleteIds: (spec.athleteIds || []).slice().sort() };
    _live.handlers = handlers || {};
    // The pain channel follows the same roster (a lifter who joins is heard, one who left isn't).
    if (_live.spec.role === 'coach') { try { DB._painRoster(_live.spec.athleteIds); } catch (e) {} }
    if (!same) _live.everUp = {};
    _live.chans = {};
    if (document.visibilityState === 'hidden') { _live.paused = true; return () => DB.liveUnsubscribe(); }
    _live.paused = false;
    _liveOpen();
    return () => DB.liveUnsubscribe();
  },
  liveUnsubscribe() {
    clearTimeout(_live.hideT); _live.hideT = null;
    _liveDrop();
    _live.spec = null; _live.handlers = null; _live.everUp = {}; _live.paused = false; _live.chans = {};
    _live.status = 'off';
  },
  // The programs channel's status ('off' | 'live' | 'retry' | 'down' | 'paused'), each channel's, and
  // the roster the channels were built for.
  liveState() {
    const channels = {};
    Object.keys(_live.chans).forEach(n => { channels[n] = _live.chans[n].st; });
    return { status: _live.status, role: _live.spec && _live.spec.role, athleteIds: _live.spec ? _live.spec.athleteIds.slice() : [],
      open: Object.keys(_live.chans).some(n => !!_live.chans[n].ch), channels };
  },
  // Program rows as the server has them now, NOT made this device's base (app.js merges them first):
  // by { coachId } / { athleteId } (all of them), or { ids } (100 per read; throws when a read fails,
  // so app.js can ask again).
  async liveProgramRows(by) {
    if (by && by.ids) {
      const out = [];
      for (let i = 0; i < by.ids.length; i += 100) {
        const { data, error } = await sb.from('programs').select('*').in('id', by.ids.slice(i, i + 100));
        if (error) { const e = new Error('liveProgramRows: ' + (error.message || 'failed')); e.ids = by.ids.slice(i); e.rows = out; throw e; }
        (data || []).forEach(r => out.push(_mapDbProgramRow(r)));
      }
      return out;
    }
    let q = sb.from('programs').select('*');
    if (by && by.coachId) q = q.in('coach_id', [by.coachId]);
    else if (by && by.athleteId) q = q.in('athlete_id', [by.athleteId]);
    else return [];
    const { data, error } = await q;
    if (error) throw new Error('liveProgramRows: ' + (error.message || 'failed'));
    return (data || []).map(_mapDbProgramRow);
  },
  // Just { id, athleteId, rev } of the same programs (the catch-up reads only what moved), or null
  // before programs.rev exists.
  async liveProgramRevs(by) {
    let q = sb.from('programs').select('id, athlete_id, rev');
    if (by && by.coachId) q = q.in('coach_id', [by.coachId]);
    else if (by && by.athleteId) q = q.in('athlete_id', [by.athleteId]);
    else return [];
    const { data, error } = await q;
    if (error) { if (_missingCol(error, ['rev'])) return null; throw new Error('liveProgramRevs: ' + (error.message || 'failed')); }
    return (data || []).map(r => ({ id: r.id, athleteId: r.athlete_id, rev: r.rev == null ? null : Number(r.rev) }));
  },
  // The roster's sets logged since a day (the catch-up after a gap): newest first, read in pages of
  // 1000 (PostgREST's cap) until a short page, at most 20 000 rows. Throws when a read fails.
  async liveLogsSince(athleteIds, sinceIso) {
    if (!athleteIds || !athleteIds.length) return [];
    const out = [], PAGE = 1000;
    for (let i = 0; i < athleteIds.length; i += 200) {
      const chunk = athleteIds.slice(i, i + 200);
      for (let from = 0; from < 20000; from += PAGE) {
        const { data, error } = await sb.from('workout_logs').select('*').in('athlete_id', chunk).gte('date', sinceIso)
          .order('date', { ascending: false }).order('id', { ascending: true }).range(from, from + PAGE - 1);
        if (error) throw new Error('liveLogsSince: ' + (error.message || 'failed'));
        (data || []).forEach(r => out.push(mapDbLog(r)));
        if (!data || data.length < PAGE) break;
      }
    }
    return out;
  }
});

// ---------- COACH CHALLENGES hook (challenges.js · sql/migration-coach-challenges-2026-10-28.sql) ----------
// A coach's challenges for their own lifters and each one's board (names and values only). Before the
// migration runs a coach's challenges and their boards stay on their device (localStorage, per coach)
// and a lifter sees none; on the first load after it, the ones kept here go up.
function mapDbChallenge(r) {
  return { id: r.id, coachId: r.coach_id, name: r.name || 'Challenge', metric: r.metric, memberIds: Array.isArray(r.member_ids) ? r.member_ids : [],
    startsOn: String(r.starts_on || '').slice(0, 10), endsOn: String(r.ends_on || '').slice(0, 10), prize: r.prize || '', createdAt: r.created_at || null, endedAt: r.ended_at || null };
}
function mapDbChallengeEntry(r) {
  return { challengeId: r.challenge_id, athleteId: r.athlete_id, name: r.name || '', value: r.value == null ? null : Number(r.value),
    baseline: r.baseline == null ? null : Number(r.baseline), updatedAt: r.updated_at || null };
}
function mapJsChallengeEntry(e) {
  const v = e.value == null || !isFinite(Number(e.value)) ? null : Math.max(-1000, Math.min(100000, Math.round(Number(e.value) * 10) / 10));
  const b = e.baseline == null || !(Number(e.baseline) > 0) ? null : Math.min(100000, Math.round(Number(e.baseline) * 10) / 10);
  return { challenge_id: e.challengeId, athlete_id: e.athleteId, name: String(e.name || '').trim().slice(0, 60) || null, value: v, baseline: b };
}
Object.assign(DB, {
  _chReady: undefined,
  _chKey(coachId, what) { return 'powa-challenge' + (what === 'entries' ? '-entries-' : 's-') + coachId; },
  _chLocal(coachId, what, list) {
    try {
      if (list === undefined) return JSON.parse(localStorage.getItem(this._chKey(coachId, what)) || '[]') || [];
      if (!list.length) localStorage.removeItem(this._chKey(coachId, what)); else localStorage.setItem(this._chKey(coachId, what), JSON.stringify(list));
    } catch (e) {}
    return list || [];
  },
  // The challenges a user sees: a coach's own (newest first), or a lifter's (they're in it and its coach
  // is theirs). user: { id, userType, coachId } (a profile row's user_type / coach_id read too).
  async listChallenges(user) {
    if (!user || !user.id) return [];
    const type = user.userType || user.user_type, coachId = user.coachId || user.coach_id || null;
    if (type === 'coach') {
      const { data, error } = await sb.from('coach_challenges').select('*').eq('coach_id', user.id).order('starts_on', { ascending: false }).limit(60);
      if (error) {
        if (_isNotReady(error)) this._chReady = false; else console.warn('listChallenges', error);
        return this._chLocal(user.id).map(c => Object.assign(c, { local: true }));
      }
      this._chReady = true;
      const out = (data || []).map(mapDbChallenge);
      // Challenges kept on this device before the migration: up they go, their boards with them.
      const loc = this._chLocal(user.id);
      if (loc.length) {
        const left = [], locEntries = this._chLocal(user.id, 'entries');
        for (const c of loc) {
          const up = await sb.from('coach_challenges').insert({ id: c.id, coach_id: user.id, name: String(c.name || 'Challenge').slice(0, 60), metric: c.metric,
            member_ids: (c.memberIds || []).slice(0, 200), starts_on: c.startsOn, ends_on: c.endsOn, prize: c.prize ? String(c.prize).slice(0, 80) : null, ended_at: c.endedAt || null }).select('*').single();
          if (up.error) { left.push(c); continue; }
          out.unshift(mapDbChallenge(up.data));
          const rows = locEntries.filter(e => e.challengeId === c.id).map(mapJsChallengeEntry);
          if (rows.length) await sb.from('challenge_entries').upsert(rows, { onConflict: 'challenge_id,athlete_id' });
        }
        this._chLocal(user.id, null, left);
        this._chLocal(user.id, 'entries', locEntries.filter(e => left.some(c => c.id === e.challengeId)));
        left.forEach(c => out.push(Object.assign(c, { local: true })));
      }
      return out;
    }
    // A lifter: only with a coach, only once the migration has run (before it: none, quietly).
    if (!coachId) return [];
    const { data, error } = await sb.from('coach_challenges').select('*').contains('member_ids', [user.id]).eq('coach_id', coachId)
      .order('starts_on', { ascending: false }).limit(20);
    if (error) { if (!_isNotReady(error)) console.warn('listChallenges', error); return []; }
    return (data || []).map(mapDbChallenge);
  },
  // Hydrate: the challenges a user sees and their entries. → { challenges, entries }
  async _chHydrate(user) {
    const challenges = await this.listChallenges(user);
    const entries = challenges.length ? await this.listChallengeEntries(challenges.map(c => c.id), user.userType === 'coach' ? user.id : null, user.id) : [];
    return { challenges, entries };
  },
  // A new challenge (the coach's). → { ok, challenge, local } | { ok: false, error }
  async saveChallenge(ch) {
    if (!ch || !ch.coachId) return { ok: false, error: new Error('No coach') };
    const row = { id: ch.id || _dbUuid(), coach_id: ch.coachId, name: String(ch.name || '').trim().slice(0, 60), metric: ch.metric, member_ids: (ch.memberIds || []).slice(0, 200),
      starts_on: ch.startsOn, ends_on: ch.endsOn, prize: ch.prize ? String(ch.prize).trim().slice(0, 80) || null : null };
    if (this._chReady === false) return this._chSaveLocal(ch, row);
    const { data, error } = await sb.from('coach_challenges').insert(row).select('*').single();
    if (error && _isNotReady(error)) { this._chReady = false; return this._chSaveLocal(ch, row); }
    if (error) return { ok: false, error };
    return { ok: true, challenge: mapDbChallenge(data) };
  },
  _chSaveLocal(ch, row) {
    const list = this._chLocal(ch.coachId);
    const saved = Object.assign(mapDbChallenge(Object.assign({ created_at: new Date().toISOString() }, row)), { local: true });
    list.unshift(saved);
    this._chLocal(ch.coachId, null, list);
    return { ok: true, challenge: saved, local: true };
  },
  // The coach ends a challenge now (the server stamps the time). → { ok, endedAt }
  async endChallenge(ch) {
    const at = new Date().toISOString();
    if (this._chReady === false || ch.local) {
      const list = this._chLocal(ch.coachId).map(c => c.id === ch.id ? Object.assign(c, { endedAt: c.endedAt || at }) : c);
      this._chLocal(ch.coachId, null, list);
      return { ok: true, endedAt: at, local: true };
    }
    const { data, error } = await sb.from('coach_challenges').update({ ended_at: at }).eq('id', ch.id).select('ended_at').single();
    if (error) return { ok: false, error };
    return { ok: true, endedAt: data && data.ended_at ? data.ended_at : at };
  },
  // Every entry of these challenges the user may read. The coach: their rows, baselines and all (RLS).
  // A lifter: the board through challenge_board (names and values only, never a teammate's baseline)
  // with their own rows from the table (their own baseline, so their gain reads from the same one).
  async listChallengeEntries(ids, coachIdForLocal, meId) {
    const list = Array.from(new Set((ids || []).filter(Boolean)));
    if (!list.length) return [];
    if (this._chReady === false && coachIdForLocal) return this._chLocal(coachIdForLocal, 'entries').filter(e => list.indexOf(e.challengeId) >= 0);
    if (!coachIdForLocal) {
      const [board, own] = await Promise.all([
        sb.rpc('challenge_board', { p_challenges: list }),
        meId ? sb.from('challenge_entries').select('*').eq('athlete_id', meId).in('challenge_id', list) : Promise.resolve({ data: [] })
      ]);
      if (board.error) { if (!_isNotReady(board.error)) console.warn('challenge_board', board.error); return []; }
      const mine = {};
      ((own && own.data) || []).forEach(r => { mine[r.challenge_id] = r; });
      return (board.data || []).map(r => mapDbChallengeEntry(Object.assign({}, r, r.athlete_id === meId && mine[r.challenge_id] ? { baseline: mine[r.challenge_id].baseline } : {})));
    }
    const out = [];
    for (let i = 0; i < list.length; i += 100) {
      const res = await _readAll('listChallengeEntries', (countOpt) => sb.from('challenge_entries').select('*', countOpt).in('challenge_id', list.slice(i, i + 100)),
        { tiebreak: ['challenge_id', 'athlete_id'], count: false });
      const error = res.rows.length ? null : res.error;
      if (error) {
        if (_isNotReady(error) && coachIdForLocal) return this._chLocal(coachIdForLocal, 'entries').filter(e => list.indexOf(e.challengeId) >= 0);
        if (!_isNotReady(error)) console.warn('listChallengeEntries', error);
        return out;
      }
      res.rows.forEach(r => out.push(mapDbChallengeEntry(r)));
    }
    // A coach's local challenges (not up yet) keep their boards here.
    if (coachIdForLocal) this._chLocal(coachIdForLocal, 'entries').forEach(e => { if (list.indexOf(e.challengeId) >= 0 && !out.some(x => x.challengeId === e.challengeId && x.athleteId === e.athleteId)) out.push(e); });
    return out;
  },
  // One or more entries (a lifter's own, or the coach's for their members), in one request. The server
  // keeps the first baseline it got. → { ok, local } | { ok: false, notReady } | { ok: false, error }
  async upsertChallengeEntry(entries, opts) {
    const list = (Array.isArray(entries) ? entries : [entries]).filter(e => e && e.challengeId && e.athleteId);
    if (!list.length) return { ok: true };
    const coachId = opts && opts.coachId;
    const local = () => {
      if (!coachId) return { ok: false, notReady: true };
      const have = this._chLocal(coachId, 'entries');
      list.forEach(e => {
        const i = have.findIndex(x => x.challengeId === e.challengeId && x.athleteId === e.athleteId);
        const row = Object.assign({}, e, { baseline: i >= 0 && have[i].baseline != null ? have[i].baseline : (e.baseline == null ? null : e.baseline), updatedAt: new Date().toISOString() });
        if (i >= 0) have[i] = row; else have.push(row);
      });
      this._chLocal(coachId, 'entries', have);
      return { ok: true, local: true };
    };
    if (this._chReady === false || (opts && opts.local)) return local();
    const { error } = await sb.from('challenge_entries').upsert(list.map(mapJsChallengeEntry), { onConflict: 'challenge_id,athlete_id' });
    if (error && _isNotReady(error)) { this._chReady = false; return local(); }
    if (error) { console.warn('upsertChallengeEntry', error); return { ok: false, error }; }
    return { ok: true };
  }
});

// ---------- IMPORTS hook (import-ui.js · import-core.js: bring your coaching in) ----------
// Two writes the import intake needs that the app had no bulk path for. Reads, history sets and
// past blocks go through the switch kit's DB methods above (skListAll, skImportLogs, skAddImportedBlock).
Object.assign(DB, {
  // Invites from a client list, 100 a request: the coach's own rows (RLS invites_owner). The plan's
  // seats are counted before this is called: the server counts lifters on the roster, the app also
  // counts invites not used yet, and only the app can stop a coach going past the plan with codes.
  // → { ok: true, saved: [codes] } | { ok: false, saved: [codes written before the error], error }
  async imAddInvites(invites) {
    const saved = [];
    for (let i = 0; i < invites.length; i += 100) {
      const rows = invites.slice(i, i + 100).map(mapJsInvite);
      const { error } = await sb.from('invites').insert(rows);
      if (error) { console.warn('imAddInvites', error); return { ok: false, saved, error }; }
      rows.forEach(r => saved.push(r.code));
    }
    // The funnel (track.js): as addInvite, once per account.
    try { const cid = invites[0] && invites[0].coachId; if (saved.length && cid && window.powaTrackOnce) powaTrackOnce('Lifter invited', 'user:' + cid, { role: 'coach' }); } catch (e) {}
    return { ok: true, saved };
  },
  // A lifter's own weigh-ins from their file, 500 a request, one a day (their own rows: RLS).
  // → { ok: true, saved: n } | { ok: false, saved, error }
  async imUpsertBodyweights(rows) {
    let saved = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const part = rows.slice(i, i + 500).map(mapJsBw);
      const { error } = await sb.from('bodyweight').upsert(part, { onConflict: 'athlete_id,date' });
      if (error) { console.warn('imUpsertBodyweights', error); return { ok: false, saved, error }; }
      saved += part.length;
    }
    return { ok: true, saved };
  }
});
