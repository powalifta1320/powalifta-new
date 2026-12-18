# POWALIFTA — context for Claude Code

POWALIFTA is a powerlifting platform: RPE-native programming, automatic e1RM tracking, free for athletes, paid coach tiers past 3 athletes. Tagline: **Built for the barbell.**

Read this before changing anything.

## Project memory lives in the Obsidian vault

`~/Documents/Obsidian Vault/` is the primary memory for everything that isn't "how the code works". Read `Current state.md` first (what's live, what's built, what's next), then only what the task needs:
- `Roadmap.md` (the plan) · `Changelog.md` (dated log) · `App Store 1.2.md` (the current release checklist) · `Fundraising.md` (applications, deck, videos).
- `History/Shipped log - October 2026.md` and `History/Shipped log - before October 2026.md`: every shipped feature in full detail, with its gotchas. Search there before re-deriving how a feature works.
- `Features/` (one note per feature; `Features.base` is the board), `Decisions.md`, `Deploy checklist.md`, `Ideas.md` (the owner's inbox).
- `Code/`: the long code reference that used to sit here: `SQL migrations.md` (apply order + what each file does), `Edge functions.md`, `Go-live runbook.md` (deploy + secrets), `Ask AI internals.md`, `Architecture detail.md` (the full Stack / Architecture / Website / Brand / data-model text) and `Gotchas.md` (the full list).

When work lands, update `Current state.md`, `Roadmap.md` and `Changelog.md` (plus the feature note). **Keep this file under ~25 KB**: it loads into every session and subagent. New detail goes to the vault (`Code/` for how the code works, `History/` for what shipped) with at most a one-line pointer here.

## Stack

- **Hosting:** Vercel (custom domain `powalifta.com`, `www` canonical)
- **Backend:** Supabase (Postgres + Auth + Edge Functions). Project URL is in `db.js`.
- **Payments:** iPhone app: Apple in-app subscriptions for coach plans (StoreKit 2; `apple-iap` + `apple-notifications` edge functions). Web: Lemon Squeezy, live checkouts since 2026-11-25 (`LS_CHECKOUT_LIVE` true). One biller per coach (`profiles.billing_provider`); the plan in force is `effectiveTier()` in app.js = `powa_effective_tier()` in SQL. Runbook: `docs/payments-runbook.md`.
- **Email:** Resend (transactional via edge functions)
- **Analytics:** Plausible (`powalifta.com`, GDPR-compliant)
- **Error tracking:** local `error-log.js` + optional Sentry/Supabase forwarding
- **No build step.** Vanilla JS, plain HTML, hand-written CSS. `sw.js` is network-first: the `powa-v3` cache is read only when the network fails (or after 1.5 s when a copy exists; that page then gets its old scripts too, never a mix), and the dashboards' shell is every file athlete.html and coach.html name, so the app opens offline (test/sw-offline.browser.mjs). It also hosts the Web Push handlers.
- **Push:** Web Push via VAPID. `push_subscriptions` table + `send-push` edge function. Client lives in `app.js` (`PowaPush` module). iOS Web Push only fires for a Home-Screen-installed PWA on iOS 16.4+.

## Architecture

Each top-level page is its own HTML file with inline `<script>` glue at the bottom:

- `index.html` — the website's homepage (a coach's week: Today, Answers, Next week, Meet day, Pricing). The website lives in `<div class="s-home">`; inside the iOS app it shows `#nativeWelcome` + the `native-onboard.js` sheets, and the website is parsed into an inert `<template>`. The log-in / sign-up / forgot modals and the calculator ids (eighth question, `#e1rm`) must stay.
- `athlete.html` — athlete dashboard. Five places: Train (`today` pane, `renderToday`) · Progress · Club · Coach (Program when self-coached) · You (`renderAthleteYou` → app.js `renderYouHub`). Sub-screens (Bodyweight, Library, Marketplace, Full program) carry `data-parent` on their `.sidebar-tab`, hiding them from the bars; `syncPaneBack()` adds the "‹ Parent" link. Also here: `openExerciseDetail`, meet day (`openMeetMode`, the bouncer), Finish session (`setOpen()` is what every next-set finder uses), the rest-end alert, Lift mode (`openLiftMode`). Full map: vault `Code/Architecture detail.md`.
  - TODAY v2 (18 Dec): the bar is Today · Program · Progress · Coach (Guide when solo) · You; Club sits under You. `athlete-today.js` wraps `renderToday` (the session as one table with plates per side, the meet from 8 weeks out, Log the session after training through `toggleSet`, "Log live" shows the old set-by-set screen) and `_applyCoachShape`; `athlete-block.js` (Program: written vs lifted), `athlete-progress.js` (GL, class, PR wall), `athlete-coach.js` (Coach's week, Guide, Club row) wrap their render functions. All load after the glue; CSS `athlete-today.css`.
- `/coach-preview` (`coach-preview/desk/*.html`, kit `coach-preview/kit/r6/`) is the coach demo the website links to (demo data, no Supabase).
- `coach.html` — the coach dashboard, real data. Phone (`coach-app.css`, every rule under `html:not(.desk)`): Home · Lifters · a lifter (`coach-app.js`) · Messages · Programs (`coach-program.js`) · You (`coach-you.js`); Templates, Clients (`clients-ui.js`) and Club are sub-screens. Laptop (`html.desk`): `desk.js`'s rail, dressed as the advertised /coach-preview desk by `desk-shell.css` (9 Dec: a rail opening over the page under the pointer, pin `[`/⌘\ in `powa-desk-side`; each place's room and window, `html[data-place]`; the new coach's Getting started and empty Messages). `coach-lifters.js` `clJobs` orders every list, pain first; desk CSS `desk-lifters.css`, `desk-programs.css`.
- `clubs.js` — the Club tab for both dashboards (`renderClubTab`): Feed (`club_posts`), Board (This week / Most improved / Strongest from one shared stats row, never programs or logs; pure `rankClubMembers` / `clubWeekScore` / `clubImprovePct` unit-tested), Find / Got a code? / Start a club. One club per lifter. `?demo=1` runs on a seeded club, no network.
- `program-shelf.js` — what a solo lifter starts: four FIXED written programs (sets x reps @ RPE; the app only computes the load) and `checkProgram`, which every program handed to anyone must pass (shelf, meet plan, peaking block, the assistant's draft, Build from goal). Limits and how to change them: `docs/program-rules.md`.
- `challenges.js` — coach challenges (the coach's own lifters or a team: most sessions / PRs / gain / as written) at the top of Club, above `#clubArea` in `#challengeArea`, desk and phone; their own board (`challenge_board()` gives names and values only, never a teammate's baseline). Pure `challengeValue` / `rankChallenge` / `challengeText` unit-tested. `sql/migration-coach-challenges-2026-10-28.sql`.
- `coach-profile.html` — public coach profile (`?id=`)
- `marketplace.html` — public program marketplace (filters, search, buy)
- `admin.html` — admin dashboard (users, sales, invites, logs; `is_admin` only)
- `about.html`, `faq.html`, `privacy.html`, `terms.html`, `reset-password.html`, `404.html` — static content. Password reset links land on `reset-password.html` (db.js `routeRecoveryLink` moves a stray recovery hash there).
- `join.html` — the invite-link landing page (`/j/CODE`, see `invites`).
- `leaderboard.html` — public opt-in DOTS leaderboard (`renderLeaderboard`; sex filter, sign-in/up CTA)
- `guides.html` + `guide-rpe|e1rm|dots|peaking.html` — SEO articles (JSON-LD; their math mirrors `app.js`), all in `sitemap.xml`.
- Vercel functions (plain CommonJS, `module.exports = handler`): `api/opl.js` (OpenPowerlifting proxy), `api/sheet.js` (a Google Sheets link), `api/coach-card.js` (link previews of a coach page: only unfurlers' requests for `/@handle`, by user agent in vercel.json).
- A coach's public page `/@handle` (14 Dec): `coach-page*.js`, `coach-profile.html` (`?demo=1`), row 112. Published = reachable by link; Find a coach = `directory_listed`.
- The website and both dashboards share `app.js` (store, modals, sign-up / log-in, RPE math, charts, programming helpers) and `db.js` (Supabase client + mappers).
- **`supabase.js` (repo root) is the VENDORED `@supabase/supabase-js` v2.110.0 UMD build** — never re-add a CDN `<script>` (a hung jsDelivr once froze every page). Any third-party script: vendor it or load it `async`.

### Website (public pages) — `site.css`, `pages.css`, the homepage's `home.css` + `home.js`

Every other public page is `<body class="site">`: `styles.css`, `site.css` (Archivo from `fonts/`, the bar `header.bar#nav` and `footer.foot` pasted into every page; `renderNav` only swaps in a signed-in visitor's Dashboard), then `pages.css` (the homepage's look), never the dashboards. The homepage is `body.home`: `home.css`, `home.js` (page layer, scroll score; GSAP from `vendor/gsap-3.15.0/` after load, never with reduced motion), pictures in `site-img/home/` and `site-img/home-light/` (re-take: `test/site-capture/`, again with `THEME=light`), share card `og-home.jpg` (every public page's). Its head writes the website's files or the app's (`html.native`); the app bundle and `styles.css` load only on intent (Log in, Start free) through `PowaApp`, and `home.css` answers what styles.css would change. One crimson action per screen (#dc2637, white label). The website follows the visitor's `prefers-color-scheme`, never the dashboards' stored `powa-theme` (`_siteTheme`); its light rules are scoped to `html:not(.native)`. `data-needs-programs` hides until `siteProgramsReady()` counts 3+ programs. Full notes: vault `Code/Architecture detail.md`.

## Brand tokens

**Rebranded 2026-10** ("Red, but rationed"; a reference app's organisation, never its look).

- Background: `#0b0b0c`; neutral graphite surfaces (`--bg-1..3`), hairlines `--line/--line-2`
- **Colour with a job:** the crimson (`--crimson`: `#dc2637 → #c41a2c`, white label; `--fire` and `.btn-primary` read it) is the one primary action per screen; true alerts keep `--brand-red`. Each destination owns a hue, set as `body[data-accent]` by `initScreenAccent()` and read as `--acc/--acc-2`: Train/Roster fire, Progress/Program cyan, Club gold, Coach/Messages green, You violet. Lifts: squat `#38c6ff`, bench `#a98bff`, deadlift `#ffbf3c` (`liftColors()`). Avatars: `avatarHue()` → `.av-h0..7` (pass `data-name`). Status: `--ok`, `--warn`.
- **Type: one family, Archivo** (variable `wdth 62–125`, `wght 100–900`, Google Fonts on the dashboards, `fonts/` on public pages) in three role tokens — `--font-display` (wide + heavy: `font-stretch: var(--display-stretch)` 125%, weight 800), `--font-body`, `--font-num` (tabular, `--num-stretch` 112%). Never reference Anton / Plus Jakarta Sans / Space Grotesk; canvas share cards use `800 …px Archivo`.
- ONE display headline per screen (the page title). Section titles (`.ui-label`, `.prog-sec`, `.yg-title`) are 20px bold sentence case, not caps eyebrows. Each screen leads with a lit hero in its accent (`.ui-hero`, `uiRingHero()` ring + headline + three numbers).
- Logo: one sleeve of a loaded bar side-on — a red 25 kg plate + ink plate + collar (`BRAND_MARK` in app.js, `favicon.svg`, app icon 1024 in `native/assets` + `native/ios-overlay`), all-ink `POWALIFTA` wordmark (`.brand-word`).

## Core math

- **e1RM** uses RPE-percentage / Tuchscherer-style formula (`calcE1RM` in `app.js`; rules of 20 Nov, `calcE1RMv1` is the old one, kept only for the change note):
  `e1RM = weight / (1 - adj * 0.0333)`, `adj = (reps - 1) + (10 - RPE)` capped at 10 (at most 1.5 × the bar); RPE below 6 counts as 6; reps past 10 count half (at most 12)
- **Variant multipliers** (`VARIANTS` object in `app.js`, applied by `multiplierFor()`): each main lift has several variants, each with its own multiplier. **Competition is the 1.0 baseline**; harder variants scale e1RM *up* so the chart compares competition-equivalent (e.g. squat Tempo 1.12, bench Incline 1.12, deadlift RDL 1.10). Variant counts: squat 4, bench 5, deadlift 4.
- **Plate calc** is in `athlete.html`. Tap any displayed weight → modal with plate breakdown.

## Critical fixes — do NOT regress

1. **Rest day in coach.html.** Three pieces (find them by name): "Add rest day" button, `isRestDay` heuristic (regex `/\b(rest|off|recovery)\b/i`), `addRestDay()` function; the phone builder (`coach-program.js`) and the desk's (`desk-program.js`) have their own Add rest day and the same regex. Keep these alive in any builder refactor.

2. **Pin re-render in athlete.html.** `pinDayToDate()` and `unpinDay()` both call `populateDaySelect()`, `refreshPinButtons()`, AND `renderToday()`. Without the third the data saves but the session panel doesn't refresh.

3. **Demo mode** (`?demo=1`) sets `window._demoMode = true`. `persistProgram` and other write paths short-circuit on it; the public demo depends on it.

4. **CSP must allow same-origin framing.** `vercel.json`'s `Content-Security-Policy` keeps `frame-ancestors 'self'` and `frame-src 'self' https://*.lemonsqueezy.com` — NOT `'none'`. The test harness nests same-origin iframes (`admin.html` → `tests.html` → `athlete.html?demo=1`); `'none'` (or a `frame-src` without `'self'`) shows "This content is blocked." on the deployed site. `'self'` still blocks cross-origin framing (clickjacking). Only bites on deploy: a local preview sends no CSP. Mirror any change in `docs/vercel-headers-snippet.json`.

5. **Internal files stay off the website.** Vercel publishes everything in git unless `.vercelignore` drops it (until 2026-10-17 this file, the SQL and the edge functions' source were public). `.vercelignore` drops `*.md`, `docs/`, `sql/`, `supabase/`, `native/`, `test/`, tooling state and scripts. A new internal folder or file type goes there too. Never ignore anything a page loads (`tests.html` must stay: admin.html runs it). Check after a deploy with `curl -o /dev/null -w '%{http_code}' https://www.powalifta.com/CLAUDE.md` → 404.

## Roles & data model (Supabase)

- `profiles` — every user. `userType` is `athlete` | `coach` | `admin`. An athlete's `coach_id` links their coach; `null` disconnects. `subscription_tier` is `free` | `basic` | `pro` | `premium` (athlete-limit 3/10/25/unlimited — see `migration-tier-enforcement.sql`); the billing webhooks write it and the `subscription_*` / `ls_*` / `apple_*` columns (vault `Code/Architecture detail.md`). `is_admin` gates the admin dashboard. `migration-profiles-privilege-guard.sql` freezes all three privileged columns against client self-escalation.
- `programs` — week/day/exercise/sets per athlete; `athlete_id` + `coach_id`.
- `templates` — a coach's reusable programs.
- `workout_logs` — every set logged (client-side: `workoutLogs`, mapped in db.js). Drives e1RM. Older notes say "logs": the table is `workout_logs`.
- `bodyweight` — weigh-ins.
- `goals` — SBD and bodyweight targets.
- `marketplace_programs` — public listings (sell only when the admin set `ls_test_mode` false and `ls_price_cents`).
- `program_sales` — marketplace purchase records, with `coach_payout_cents` + `payout_status` (`pending` | `paid` | `cancelled`). `cancelled` = refunded/voided (`order_refunded` webhook). Idempotency keys `ls_order_id` + `ls_event_id` (both UNIQUE).
- `invites` — 6-char codes a coach generates, handed out as links `powalifta.com/j/CODE` (Vercel rewrite → `join.html`, `invite_preview(code)`); the app routes `powalifta://join?code=` to sign-up or to Join coach. An unused invite holds a seat for 60 days (`inviteHoldsSeat`, `powa_invite_days()`).
- `session_notes` + `checkins` — coach feedback, weekly check-ins.
- `client_errors` — filled by `send-client-error`.
- `program_reviews` — marketplace ratings/reviews. Public read; verified-buyer writes (RLS `EXISTS` against `program_sales`). Denormalised `coach_id` + `buyer_name`, so anon viewers don't read `profiles`.
- `messages` — coach↔athlete direct messages. `(coach_id, athlete_id)` is the thread; `sender_id` is who wrote it; `read_at` drives unread badges. Member-only RLS; insert gated on a live coach→athlete link.
- `client_billing` + `client_payments` — the coach's own ledger (package, price, next due; payments taken elsewhere). Coach-only RLS; no money moves in the app.
- `intake` — the lifter's answers to their coach's intake (one JSON object); the lifter writes, their current coach reads.
- `feedback` — the Feedback box (feedback.js): ideas and problem reports; send-feedback inserts, admins read them on admin.html › Feedback.
- `form_checks` — athlete form-check video requests + coach reply. Videos live in the private `form-checks` bucket; `storage_path` points at them.

All tables have RLS. Anon key in `db.js` is intentionally public (Supabase pattern). **Security depends entirely on RLS policies being correct.**

## Edge functions

`supabase/functions/<name>/index.ts`, deployed with `./deploy.sh` (also pushes the `.env` secrets and knows each function's Verify-JWT setting). Billing: `apple-iap`, `apple-notifications`, `ls-webhook`, `ls-marketplace-webhook`, `ls-portal`. Email: `send-welcome`, `send-invite`, `send-program-assigned`, `send-weekly-digest` (cron), `unsubscribe`. Other: `send-push`, `send-client-error`, `ai-chat`, `program-read` (Program from a photo: Gemini reads a picture/PDF into builder cells, stores nothing), `delete-account`, `apply-to-coach` (the coach profile's apply form, no JWT), `send-feedback` (the Feedback box: saves it, emails every admin). Functions acting for a user take the user from the JWT only; webhooks check a signature in constant time. What each does, its env and auth: vault `Code/Edge functions.md`.

## SQL migrations

In `sql/`; the owner runs them in the Supabase SQL Editor. Every file is idempotent. New tables and policies always get their own `migration-*.sql`, tested in PGlite before shipping, and the app must cope until it runs (db.js `_isNotReady` / `_missingCol`). `sql/STATUS-check.sql` (read-only) prints one row per migration, applied true/false: add a row for each new one. Since row 55 policies call `(select auth.uid())` / `(select is_admin())` and are merged per table and command (`profiles_update`...): write new ones the same way and change a merged one by its new name. Row 60 (two-factor) puts a RESTRICTIVE `powa_mfa_aal2` on every table: after adding one, re-run `migration-mfa-aal2-2026-10-28.sql` (docs/two-factor.md). Apply order and what each file does: vault `Code/SQL migrations.md` (append new ones).

## Deploying

The website deploys on every push to `main` (Vercel). The backend go-live (migrations, `./deploy.sh`, which secret gates which feature, dashboard wiring): vault `Code/Go-live runbook.md` and `Deploy checklist.md`.

## AI assistant ("Ask AI")

`ai-chat.js` + `ai-chat.css` on both dashboards. LIVE (signed in) → `DB.aiChat()` → the `ai-chat` edge function (Gemini first, Groq fallback, per-user daily cap in `ai_chat_usage`); MOCK (demo, signed out, any failure) answers locally from Store data. `LIVE_BACKEND` is the master switch. Support mode answers from `support-kb.js` first: give each new user-facing feature an entry there. The coach's roster questions ("who's stalled / in pain / owes me", a lifter's name) are answered locally from `deskRows` by `rosterAsk` in every mode (why/what-to-do still go live); `linkNames` makes each lifter name in a coach reply open the lifter. Details: vault `Code/Ask AI internals.md`.

## Gotchas worth remembering

The full list is in the vault (`Code/Gotchas.md`, `History/`). The ones that bite most:
- `section:not([data-pane])` pads every `<section>`: use a `div` for new in-app containers.
- iOS WebKit drops a tap on content animating up from `opacity: 0`: entrances start at 0.45 or more; the Log set button commits on finger-up (`uiFastTap`). Every sheet swallows clicks for 400 ms after opening (`_sheetSwallowEarlyClicks`).
- `_feltRpe` and `_pbOpen` are declared next to `let user`: the demo boot renders Train synchronously; a later `const` hits the TDZ and blanks the screen on iOS.
- In the app `--red` is ink (renders white): use `--acc` / `--brand-red` by name.
- Apple 3.1.1 in the shell: anything billed outside the App Store wears `.web-only` (hidden under `html.native`), every public page carries the native-detect snippet in its `<head>`, and policy links in sheets use `onclick="return openDoc(this)"` (Safari in the shell). The bundle never carries the Plausible tag (`copy-web.sh` strips it) nor admin.html.
- Program JSON (`programs.weeks`, marketplace payloads) is coach/seller-authored: every render of `reps` / `rpe` / `number` goes through `escHtml` or `Number()`.
- Hover sticks after taps on iOS: every `:hover` rule sits inside `@media (hover: hover)` (LOOK-41).
- A chart built inside a `display:none` tab measures 0 wide: render sub-views when they're shown.
- `mondayOf()` (athlete.html) returns a `'YYYY-MM-DD'` string, not a Date. `toggleUnit()` reloads the page. There is no `ICONS.share`.
- The iPhone app bundles the web app: a web fix reaches the app only through a new build, in the order of `native/NEXT-BUILD.md` (`copy-web.sh`, then after any `cap sync` `bash native/scripts/inject-all.sh`: skipping it silently drops Google sign-in, IAP, widgets, push, the Live Activity). Every widget reads one snapshot (`PowaSnapshot`, built by `syncHomeWidget`); keep `PowaSnapshot.sample` complete. iCloud evicts files under `native/ios`: a Ruby injector at 0% CPU means that; `brctl download native/ios/App/App.xcodeproj` fixes it.
- iOS simulator: screenshots often capture before a tap paints, and the first Live Activity start can freeze WKWebView painting: check on a real device.
- Messaging and form checks have demo paths; a failed real read shows `uiLoadFailed` ("Couldn't load · Try again"), never an empty state (the db.js reads take `{ strict: true }` to throw).
- athlete.html on a phone browser (700 px or less) is `html.native.web-app` for every lifter, signed in or demo (the demo adds `web-demo`): the app's layout, not the iPhone app. Apple-only or purchase code asks `_inRealApp()`, never `.native` alone; the web demo shows no Apple Health data.
- Set fields: `rpeHi`, `rir`, `pct`, `weightHi`, `pctHi` (prescriptions and ranges), `tempo`, `pause`/`pauseAt`, `acc`/`accTxt`/`accKg` (bands or chains), `cx` (the coach's own columns by name, `{ Bar: 'SSB' }`; copy it, never share it), `extra`, `attempt`, `skipped`, `plannedReps` (what happened on the day). Every set copy must carry them: use `rxOf(set)`. Which fields a builder shows is `program.setFields` (`programSetFields`); grid text round-trips through `gridCellText` / `gridParseCell` and `parseSetFields` (its rules: vault `Code/Gotchas.md`; add new forms to the round-trip test in tests.html). Display through `setEffortText` / `setLoadText`; typed loads parse through `parseLoadInput`, pasted programs through `parsePrescription`.
- Coach demo code that runs during the first render must not use a `const`/`let` declared later in coach.html (TDZ): use function declarations and lazily set `var`s.
- `api/opl.js` is plain CommonJS (no package.json). The iPhone app calls `https://www.powalifta.com/api/opl`; the local python server has no `/api`, so browser tests mock it (Playwright: `serviceWorkers: 'block'`, or the service worker re-issues the fetch past the mock). `copy-web.sh` leaves `api/` out of the bundle.
- Apple product ids (`com.powalifta.app.coach.{basic,pro,premium}` and `.yearly`) must match in `StoreKitPlugin.swift`, `apple-iap`, `apple-notifications` and `IAP_TIER_META`.
- Coach branding paints `--fire` under `html body.powa-app.is-branded` (to out-rank the dark theme); the gradient's second stop is `brandTint` in JS, not `color-mix`.
- Demos: `athlete.html?demo=1` (coached lifter), `&solo=1` (training alone), `&brand=1` (coach branding), `coach.html?demo=1` (full roster; Arjun `demo-a1` carries the showcase block, a past block and meets), `coach.html?demo=1&fresh=1` (a brand-new coach), `athlete.html?demo=1&fresh=1` (a lifter just invited: no program, nothing logged; `&solo=1&fresh=1` alone). Never let a first-run screen be an empty black page.
- The app's generic `input[type=…]` and `body.site a` rules out-rank single-class rules: the onboarding pins its own field and link styles under `.ob-sheet` (native-onboard.css end), and the light theme has its own darker text shades for lift, RPE, PR and alert colours (styles.css "Light theme legibility").
- 28 Oct: the coach features' files, and the sign-out, URL-session, Plausible and read-only-thread rules: vault `Code/Gotchas.md` (28 Oct).
- PostgREST stops every read at 1,000 rows, whatever `.limit()` says: a read that can pass that goes through db.js `_readAll` / `_readAllIn` (paged, stable order, a logged ceiling; overlapping pages are joined by the read's key, id or the whole order, which must be among the columns it selects: a test checks every one). A coach's sets are grouped per lifter once per Store version (app.js `_logsOf`, `rosterLogsFor`, per-lifter memos): code that edits a logged set in place outside `Store.update` must call `Store.bump()`.
- Where features live (each one's files and entry points): vault `Code/Feature map.md`. Read it before touching a feature.

## Testing

- `node test/run-all.mjs` runs every suite (`--no-browser`, `--scan`); `node test/run-unit-tests.js` the `tests.html` suite headlessly (the importer group is browser-only); `node test/uiscan.mjs` the layout scanner (400+ screens, dark + light; Supabase and Plausible refused); `test/jobs/` the click counts and alignment measures.
- A suite missing a dependency (playwright-core, PGlite) prints NOT RUN and exits 3, never a pass; `POWA_ALLOW_SKIP=1` allows it. Set-up: test/README.md "What the suites need".
- Browser checks run on the demos above. The iPhone app shows a web change only in a new build (see Gotchas).

## Style conventions

- Inline `<script>` blocks at the bottom of each page are its glue; `app.js` is the shared library.
- No build step (Vercel serves the files raw) and no JS frameworks: pure vanilla.
- Website classes use the `s-*` prefix (pages.css); app motion lives in styles.css / dash-fx.css.
- New tables and policies go in their own `sql/migration-*.sql` file for the owner to run.

## When in doubt

- Editing the homepage: keep the calculator ids, the three modals, `#nativeWelcome`, `#pricing` and `#marketplace-teaser` (the iPhone app hides those two by id for Apple 3.1.1).
- A feature that touches the DB: a migration, and a mapper in `db.js` if needed.
- Adding a new public page: `<body class="site">`, `styles.css`, `site.css`, `pages.css`, the Archivo preload, `error-log.js`, the Plausible tag and the native-detect snippet, plus the bar (`header.bar#nav`, renderNav) and `footer.foot` (copy both from any public page). Use `.s-page-head` + `.s-wrap.s-narrow` + `.s-prose` for a text page.
