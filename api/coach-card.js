// A coach page's link preview (14 Dec 2026). The page itself (coach-profile.html at /@handle) is drawn in the browser,
// and link unfurlers (iMessage, WhatsApp, Instagram DMs, Facebook, X, Slack, Telegram, Discord, LinkedIn) don't run
// JavaScript, so a shared link would only ever say "Coach on POWALIFTA". vercel.json sends ONLY those unfurlers'
// requests for /@handle here (a `has` user-agent match); people and search engines get the real page.
//   GET /api/coach-card?handle=sam.ellis → a tiny HTML page: the coach's name, short line and photo as Open Graph tags
// Reads coach_page_public() with the public anon key (sql/migration-coach-page-2026-12-14.sql): only a published page's
// public fields. Anything else (unknown, unpublished, the migration not run, Supabase slow) answers the site's own card.
// Every value is HTML-escaped; nothing is stored or logged; answers are cached at Vercel's edge for 10 minutes.
'use strict';

const SUPABASE_URL = 'https://cxnotrikxvzncupswvio.supabase.co';
// The public anon key (the same one the website ships; security is RLS). POWA_SUPABASE_ANON_KEY overrides it.
const ANON = process.env.POWA_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN4bm90cmlreHZ6bmN1cHN3dmlvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3OTgwNDAsImV4cCI6MjA5MzM3NDA0MH0.fLl1sXdHnI8IeKUIKOB9Sh0HVATCdshcLXZs5oKuCuU';
const SITE = 'https://www.powalifta.com';
const HANDLE_RE = /^[a-z0-9_][a-z0-9._]{1,28}[a-z0-9_]$/;
const STORAGE = /^https:\/\/cxnotrikxvzncupswvio\.supabase\.co\/storage\/v1\/object\/public\/[A-Za-z0-9._\/-]{1,200}(\?t=[0-9]{1,16})?$/;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function clip(s, n) { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; }

function card(h, data) {
  const coach = data && data.coach, page = data && data.page;
  const ok = !!(coach && page && page.published && page.handle);
  const url = ok ? SITE + '/@' + page.handle : SITE + '/@' + h;
  const title = ok ? coach.name + ' | Powerlifting coach on POWALIFTA' : 'Coach on POWALIFTA';
  const desc = ok ? clip((page.headline ? page.headline + '. ' : '') + (coach.bio || 'Train with ' + coach.name + ' on POWALIFTA.'), 200)
    : 'Powerlifting coaching on POWALIFTA, the app for coaches and their lifters.';
  const photo = ok && STORAGE.test(String(coach.avatar_url || '')) ? coach.avatar_url : '';
  const img = photo || SITE + '/og-home.jpg';
  const to = '/coach-profile.html?h=' + encodeURIComponent(ok ? page.handle : h);
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    '<title>' + esc(title) + '</title>' +
    '<meta name="description" content="' + esc(desc) + '">' +
    '<link rel="canonical" href="' + esc(url) + '">' +
    '<meta property="og:type" content="profile"><meta property="og:site_name" content="POWALIFTA">' +
    '<meta property="og:url" content="' + esc(url) + '">' +
    '<meta property="og:title" content="' + esc(title) + '">' +
    '<meta property="og:description" content="' + esc(desc) + '">' +
    '<meta property="og:image" content="' + esc(img) + '">' +
    (photo ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">') +
    '<meta name="twitter:card" content="' + (photo ? 'summary' : 'summary_large_image') + '">' +
    '<meta name="twitter:title" content="' + esc(title) + '">' +
    '<meta name="twitter:description" content="' + esc(desc) + '">' +
    '<meta name="twitter:image" content="' + esc(img) + '">' +
    (ok ? '' : '<meta name="robots" content="noindex">') +
    '<meta http-equiv="refresh" content="0;url=' + esc(to) + '">' +
    '</head><body><p><a href="' + esc(to) + '">' + esc(ok ? coach.name : 'Open the page') + '</a></p></body></html>';
}

async function read(h, timeoutMs) {
  if (!/^eyJ/.test(ANON)) return null;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs || 3000);
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/coach_page_public', {
      method: 'POST', signal: ac.signal,
      headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_handle: h, p_coach: null }),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; } finally { clearTimeout(t); }
}

async function handler(req, res) {
  const raw = String((req.query && req.query.handle) || '').toLowerCase().replace(/^@+/, '');
  const h = HANDLE_RE.test(raw) && raw.indexOf('..') < 0 ? raw : '';
  const data = h ? await read(h) : null;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.statusCode = 200;
  res.end(card(h || 'coach', data));
}

module.exports = handler;
module.exports._card = card;   // for test/coach-page.test.mjs
