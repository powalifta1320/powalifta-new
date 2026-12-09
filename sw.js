// POWALIFTA service worker.
//
// Two jobs:
//   1. Offline resilience — a NETWORK-FIRST cache. Online always wins (so a fresh
//      deploy is picked up immediately, never stale), but every successful same-origin
//      GET is mirrored into the cache so the app still opens with no connection.
//   2. Web Push — receives pushes from the `send-push` edge function and opens the
//      right page when the user taps the notification.
//
// Why network-first and not cache-first: the old worker was a pure passthrough
// specifically to avoid serving stale code after a deploy. Network-first preserves
// that guarantee — the cache is only ever read when the network actually fails.

const CACHE = 'powa-v3';   // same name as before: the copies a phone already holds stay put

// What every page needs. Nothing else is fetched up front for a visit to the website.
const CORE = ['/manifest.json', '/favicon.svg', '/icon-192.png', '/icon-512.png'];

// The app shell: enough to boot the dashboards offline. Fetched only for someone who uses a dashboard
// (2026-10-29): when the worker installs from one, and when a dashboard asks for it (app.js posts
// 'powa-precache' after it registers), never because someone read the homepage. The homepage's own
// files are here so its offline fallback (below) reads as a page: its two stylesheets, not its pictures.
// User DATA is never precached (it comes from Supabase, cross-origin, and passes straight through).
const DASH_SHELL = [
  '/',
  '/index.html',
  '/site.css',
  '/home.css',
  '/athlete.html',
  '/coach.html',
  '/desk.js',         // the coach's laptop desk (coach.html, html.desk only)
  '/desk-season.js',  // the desk's season: Teams, the roster calendar, Plan a meet
  '/desk.css',
  '/desk-shell.css',  // the desk's shell: the sidebar that opens under the pointer, the page's window
  '/meetday.js',    // the attempt planner + meet-day board (works offline at the venue)
  '/meetday.css',
  '/challenges.js',  // coach challenges at the top of Club (both dashboards)
  '/challenges.css',
  '/notify.js',      // the allow-notifications card (both dashboards)
  '/notify.css',
  '/app.js',
  '/voice.js',
  '/db.js',
  '/social-auth.js',   // Continue with Apple / Google (index.html's modals + the native sheets)
  '/styles.css',
  '/supabase.js',      // the vendored client: without it a dashboard can't start offline (audit 9 Dec PROD-11)
  '/error-log.js',
  '/native-bridge.js',
];
// Every other script and stylesheet a dashboard loads is read from the dashboard's own HTML when the shell is
// cached (shellAssets), so a new file never has to be added here by hand (PROD-11: the lifter, train and progress
// scripts were missing, and a first offline visit stopped at "Still trying to reach the server").
const DASHBOARDS = ['/athlete.html', '/coach.html'];
const isDashboard = (url) => { try { return /\/(athlete|coach|admin)\.html$/.test(new URL(url).pathname); } catch (e) { return false; } };

// Best-effort: one missing file must not abort the rest. With `onlyMissing`, files already
// cached are left alone (the network-first fetch below keeps those fresh).
async function precacheShell(onlyMissing) {
  const cache = await caches.open(CACHE);
  const add = (list) => Promise.allSettled(list.map(async (url) => {
    if (onlyMissing && await cache.match(url)) return;
    await cache.add(url);
  }));
  await add(DASH_SHELL);
  await add(await shellAssets(cache));
}
// The same-origin scripts and stylesheets the cached dashboards name (src="x.js", href="x.css"; no other sites).
async function shellAssets(cache) {
  const out = new Set();
  for (const page of DASHBOARDS) {
    try {
      const res = await cache.match(page);
      if (!res) continue;
      const html = await res.text();
      const re = /<(?:script|link)\b[^>]*?(?:src|href)="(?!https?:|\/\/|data:)\/?([A-Za-z0-9_.\/-]+\.(?:js|css))"/g;
      let m;
      while ((m = re.exec(html))) out.add('/' + m[1]);
    } catch (e) { /* best effort */ }
  }
  return [...out];
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(CORE.map(url => cache.add(url)));
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some(c => isDashboard(c.url))) await precacheShell(false);
  })());
});

// A dashboard asks for its shell once the worker is ready (the worker may have been installed
// from the homepage, which never fetches it).
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'powa-precache') event.waitUntil(precacheShell(true));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await clients.claim();
    // Drop caches from prior versions so an old shell can't linger.
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
  })());
});

// Network-first for same-origin GETs; cross-origin (Supabase, Plausible, fonts)
// passes straight through and is never cached.
//
// One bar of signal (a gym basement) is the case that matters: a request that neither
// succeeds nor fails would hang the app on a blank page. So a PAGE with a cached copy
// gives the network SLOW_NETWORK_MS, then the copy is served while the fetch carries on
// and refreshes the cache for next time. Scripts and styles always wait for the network
// (or fail over to the cache when it errors), so a page never runs with a stale app.js.
// With nothing cached we wait for the network however long it takes.
const SLOW_NETWORK_MS = 1500;

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(networkFirst(event));
});

// A page opened from the cache after the slow-network wait runs its OLD HTML; its scripts and styles must be the
// same old copies, or old HTML meets new app.js (audit 9 Dec PROD-12). Those pages' client ids, for a few minutes.
const STALE_PAGES = new Map();   // clientId → time served
const STALE_MS = 5 * 60 * 1000;
// A dashboard page under any query (?tab=coach, ?demo=1) is the same HTML: offline, its copy without the query
// stands in (PROD-10: offline, /athlete.html?tab=coach showed the website's homepage).
async function cachedFor(req) {
  const exact = await caches.match(req).catch(() => undefined);
  if (exact || req.mode !== 'navigate') return exact;
  return caches.match(req, { ignoreSearch: true }).catch(() => undefined);
}
const OFFLINE_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0c;color:#f4f4f6;font:16px/1.5 -apple-system,system-ui,sans-serif;text-align:center;padding:16px}' +
  'a{color:#fff;background:#dc2637;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block;margin-top:12px}</style></head>' +
  '<body><div><h1 style="font-size:22px;margin:0 0 8px">You’re offline</h1><p style="margin:0;color:#b8b8c0">This page opens once you’re back online.</p>' +
  '<a href="/athlete.html">Open your training</a></div></body></html>';

async function networkFirst(event) {
  const req = event.request;
  const cached = await cachedFor(req);
  const now = Date.now();
  for (const [id, at] of STALE_PAGES) if (now - at > STALE_MS) STALE_PAGES.delete(id);
  if (cached && req.mode !== 'navigate' && event.clientId && STALE_PAGES.has(event.clientId)) {
    // Keep the old page whole; the network copy still refreshes the cache for the next visit.
    event.waitUntil(fetch(req).then(fresh => (fresh && fresh.ok && fresh.type === 'basic')
      ? caches.open(CACHE).then(c => c.put(req, fresh)) : null).catch(() => {}));
    return cached;
  }
  let stored = Promise.resolve();
  const net = fetch(req).then(fresh => {
    // Mirror good, cacheable responses. Opaque/error responses are left alone.
    if (fresh && fresh.ok && fresh.type === 'basic') {
      const copy = fresh.clone();
      stored = caches.open(CACHE).then(cache => cache.put(req, copy)).catch(() => {});
    }
    return fresh;
  });
  // Keep the worker alive until the fetch AND the cache write settle, even after we've
  // answered from the cache.
  event.waitUntil(net.then(() => stored, () => {}));

  if (cached && req.mode === 'navigate') {
    const slow = new Promise(resolve => setTimeout(() => resolve(null), SLOW_NETWORK_MS));
    try {
      const fresh = await Promise.race([net, slow]);
      if (fresh) return fresh;
    } catch (err) { /* offline: the copy below */ }
    if (event.resultingClientId) STALE_PAGES.set(event.resultingClientId, Date.now());
    return cached;
  }

  try {
    return await net;
  } catch (err) {
    if (cached) return cached;
    // Offline with nothing cached: the homepage only for the homepage itself; any other page says it's offline
    // (PROD-10: /faq.html offline showed the homepage under the FAQ's address).
    if (req.mode === 'navigate') {
      const path = new URL(req.url).pathname;
      if (path === '/' || path === '/index.html') {
        const shell = await caches.match('/index.html') || await caches.match('/');
        if (shell) return shell;
      }
      return new Response(OFFLINE_PAGE, { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return new Response('You are offline.', {
      status: 503,
      statusText: 'Offline',
      headers: { 'Content-Type': 'text/plain' },
    });
  }
}

// ---- Web Push ----------------------------------------------------------------

// A push arrives as JSON: { title, body, url, tag }. We render a notification and
// stash the target URL so the click handler knows where to go.
self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) { payload = {}; }

  const title = payload.title || 'POWALIFTA';
  const options = {
    body: payload.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.tag || 'powa',
    renotify: true,
    vibrate: [120, 60, 120],
    data: { url: payload.url || '/athlete.html' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

// Tapping the notification focuses an existing tab on that URL, or opens a new one.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  // Same-origin paths only, whatever the payload said (a linked coach writes the url).
  let target = '/athlete.html';
  try {
    const u = new URL((event.notification.data && event.notification.data.url) || target, self.location.origin);
    // "/..//evil.com" is same-origin but its path is "//evil.com", which a window would open
    // protocol-relative: never a path that starts with two slashes.
    if (u.origin === self.location.origin && !u.pathname.startsWith('//')) target = u.pathname + u.search;
  } catch (_) { /* keep the default */ }

  event.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      // Already have the app open somewhere — focus it.
      if ('focus' in client) {
        try {
          const u = new URL(client.url);
          if (u.pathname === target || u.pathname + u.search === target) {
            return client.focus();
          }
        } catch (_) { /* ignore */ }
      }
    }
    // Otherwise focus any open window and navigate it, or open fresh.
    if (all.length && 'navigate' in all[0]) {
      try { await all[0].navigate(target); return all[0].focus(); } catch (_) { /* fall through */ }
    }
    if (clients.openWindow) return clients.openWindow(target);
  })());
});
