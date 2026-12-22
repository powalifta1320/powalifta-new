# POWALIFTA — context for Claude Code

POWALIFTA is a powerlifting platform: RPE-native programming, automatic e1RM tracking, free for athletes, paid coach tiers past 3 athletes. Tagline: **Built for the barbell.**

Read this before changing anything.

## Project memory lives in the Obsidian vault

`~/Documents/Obsidian Vault/` is the primary memory for everything that isn't "how the code works". Read `Current state.md` first (what's live, what's built, what's next), then only what the task needs:
- `Roadmap.md` (the plan) · `Changelog.md` (dated log) · `Fundraising.md` (applications, deck, videos).
- `History/Shipped log - *.md`: every shipped feature in full detail, with its gotchas. Search there before re-deriving how a feature works.
- `Features/` (one note per feature, the December 2026 ones included; `Features.base` is the board), `Decisions.md`, `Deploy checklist.md`, `Ideas.md` (the owner's inbox).
- `Code/`: the long code reference that used to sit here: `SQL migrations.md` (apply order + what each file does), `Edge functions.md`, `Go-live runbook.md` (deploy + secrets), `Ask AI internals.md`, `Architecture detail.md` (the full Stack / Architecture / Website / Brand / data-model text), `Feature map.md` (every feature's files and entry points) and `Gotchas.md` (the full list). The next iPhone build: `native/NEXT-BUILD.md`.

When work lands, update `Current state.md`, `Roadmap.md` and `Changelog.md` (plus the feature note). **Keep this file under ~25 KB**: it loads into every session and subagent. New detail goes to the vault (`Code/` for how the code works, `History/` for what shipped) with at most a one-line pointer here.

## Stack

- **Hosting:** Vercel (custom domain `powalifta.com`, `www` canonical)
- **Backend:** Supabase (Postgres + Auth + Edge Functions). Project URL is in `db.js`.
- **Payments:** iPhone app: Apple in-app subscriptions for coach plans (StoreKit 2; `apple-iap` + `apple-notifications` edge functions). Web: Lemon Squeezy, live checkouts since 2026-11-25 (`LS_CHECKOUT_LIVE` true). One biller per coach (`profiles.billing_provider`); the plan in force is `effectiveTier()` in app.js = `powa_effective_tier()` in SQL. Runbook: `docs/payments-runbook.md`.
- **Email:** Resend (transactional via edge functions)
- **Analytics:** Plausible (`powalifta.com`, GDPR-compliant)
- **Error tracking:** local `error-log.js` + optional Sentry/Supabase forwarding
- **No build step.** Vanilla JS, plain HTML, hand-written CSS. `sw.js` is network-first: the `powa-v3` cache is read only when the network fails (or after 1.5 s when a copy exists), old page with its old scripts, never a mix; the dashboards' shell is every file athlete.html and coach.html name (test/sw-offline.browser.mjs). It also hosts the Web Push handlers.
- **Push:** Web Push via VAPID (`push_subscriptions`, the `send-push` function, `PowaPush` in `app.js`); on iOS only for a Home-Screen PWA (16.4+). The iPhone app uses APNs.

## Architecture

Each top-level page is its own HTML file with inline `<script>` glue at the bottom:

- `index.html` — the website's homepage (a coach's week: Today, Answers, Next week, Meet day, Pricing). Inside the iOS app it shows `#nativeWelcome` + the `native-onboard.js` sheets instead of the website (`.s-home`). The log-in / sign-up / forgot modals and the calculator ids (eighth question, `#e1rm`) must stay.
- `athlete.html` — the lifter's dashboard. Bar: Today (`today` pane) · Program · Progress · Coach (Guide when training alone) · You; Club sits under You. Sub-screens (Bodyweight, Library, Marketplace, Career) carry `data-parent` on their `.sidebar-tab`; `syncPaneBack()` adds the "‹ Parent" link. Also here: `openExerciseDetail`, meet day (`openMeetMode`), Finish session (`setOpen()` is what every next-set finder uses), the rest-end alert, Lift mode (`openLiftMode`).
  - Today v2 (Dec 2026): `athlete-today.js` wraps `renderToday` (the session as one table, plates per side, Log the session after training through `toggleSet`; "Log live" shows the old set-by-set screen) and `_applyCoachShape`; `athlete-block.js` (Program: written vs lifted), `athlete-progress.js` (GL, class, PR wall), `athlete-coach.js` (Coach's week, Guide) wrap their render functions. All load after the glue, `athlete-today.js` last; CSS `athlete-today.css`. A solo lifter on a laptop (960 px+) gets `lifter-program.js` instead.
- `/coach-preview` (kit `coach-preview/kit/r6/`, demo data): the older example desk. Every coach demo link has opened `coach.html?demo=1` since 18 Dec 2026. Don't delete it: the solo lifter's laptop builder frames `coach-preview/desk/programs.html?solo=1`.
- `coach.html` — the coach dashboard, real data. Phone (`coach-app.css`, every rule under `html:not(.desk)`): Home · Lifters · a lifter (`coach-app.js`) · Messages · Programs (`coach-program.js`) · You (`coach-you.js`); Templates, Clients (`clients-ui.js`) and Club are sub-screens. Laptop (`html.desk`): `desk.js`'s rail and frame (`desk-shell.css`), Overview (`coach-lifters.js` `renderToday`: a band of charts the coach picks, then Needs you), Programs (`desk-program.js`: the list, then Block and Week as sheets). `coach-lifters.js` `clJobs` orders every list, pain first.
- Both layouts, Dec 2026: `coach-staff.js` (beta: assistant coaches, hand-overs), `pay-links.js` (beta: Get paid; nothing in the iPhone app), `retention.js` (archive a lifter, 14 days over the plan). Each loads on both dashboards and hides until its SQL row is in.
- `clubs.js` — Club for both dashboards (`renderClubTab`): Feed (`club_posts`), Board (from one shared stats row, never programs or logs), Find / Got a code? / Start a club. One club per lifter. `?demo=1` runs on a seeded club.
- `program-shelf.js` — what a solo lifter starts: four FIXED written programs, and `checkProgram`, which every program handed to anyone must pass. Limits: `docs/program-rules.md`.
- `challenges.js` — coach challenges at the top of Club (`#challengeArea`, above `#clubArea`), with their own board (`challenge_board()` gives names and values only).
- `marketplace.html` — public program marketplace (filters, search, buy)
- `admin.html` — admin dashboard (users, sales, invites, logs; `is_admin` only)
- `about.html`, `faq.html`, `privacy.html`, `terms.html`, `404.html`; password reset links land on `reset-password.html` (db.js `routeRecoveryLink`).
- `join.html` — the invite-link landing page (`/j/CODE`, see `invites`).
- `leaderboard.html` — public opt-in DOTS leaderboard (`renderLeaderboard`)
- `guides.html` + `guide-rpe|e1rm|dots|peaking.html` — SEO articles (their math mirrors `app.js`), all in `sitemap.xml`. `tools*.html` + `tools.js` (free calculators; a test ties the maths to `app.js`), `bring-your-spreadsheet.html` (`sheet-preview*.js`), `vs-google-sheets.html`.
- Vercel functions (plain CommonJS, `module.exports = handler`): `api/opl.js` (OpenPowerlifting proxy), `api/sheet.js` (a Google Sheets link), `api/coach-card.js` (link previews of a coach page: only unfurlers' requests for `/@handle`, by user agent in vercel.json).
- A coach's public page `/@handle`: `coach-page*.js`, `coach-profile.html` (`?id=` is the older profile), row 112. Published = reachable by link; Find a coach = `directory_listed`.
- Buying a program: `purchase-pending.js` (web), `apple-programs.js` (iPhone, no products yet), `open.html` (`/open/*`, the emails' button). Funnel events: `track.js` (`docs/funnel-tracking.md`).
- The website and both dashboards share `app.js` (store, modals, sign-up / log-in, RPE math, charts, programming helpers) and `db.js` (Supabase client + mappers).
- **`supabase.js` (repo root) is the VENDORED `@supabase/supabase-js` v2.110.0 UMD build** — never re-add a CDN `<script>` (a hung jsDelivr once froze every page). Any third-party script: vendor it or load it `async`.

### Website (public pages) — `site.css`, `pages.css`, the homepage's `home.css` + `home.js`

Every other public page is `<body class="site">`: `styles.css`, `site.css` (Archivo from `fonts/`, the bar `header.bar#nav` and `footer.foot` pasted into every page; `site-menu.js` is its menu under 880 px; `renderNav` only swaps in a signed-in visitor's Dashboard), then `pages.css` (the homepage's look), never the dashboards. The homepage is `body.home`: `home.css`, `home.js` (GSAP from `vendor/`, never with reduced motion), pictures in `site-img/home/` and `site-img/home-light/` (re-take: `test/site-capture/`, again with `THEME=light`). Its head writes the website's files or the app's (`html.native`); the app bundle and `styles.css` load only on intent (Log in, Start free) through `PowaApp`, and `home.css` answers what styles.css would change. The website follows the visitor's `prefers-color-scheme`, never the dashboards' stored `powa-theme` (`_siteTheme`); its light rules are scoped to `html:not(.native)`. `data-needs-programs` hides until `siteProgramsReady()` counts 3+ programs. Full notes: vault `Code/Architecture detail.md`.

## Brand tokens

**Red, but rationed.** The logo and name, the crimson action and the lift colours are fixed.

- **Light and dark, both first-class.** The apps follow the device, live, until someone picks in You › Settings › Appearance (`themeMode` / `setThemeMode`; the laptop desk has its own pick). Dark `--bg` `#0b0b0c`, light `#f7f7f9`; neutral surfaces (`--bg-1..3`), hairlines `--line/--line-2`. Check every change in both.
- `refresh.css` ("the mix", Dec 2026: corners, motion, flat crimson) loads **last** on both dashboards; removing its `<link>` rolls it back.
- **Colour with a job:** the crimson (`--crimson`: `#dc2637 → #c41a2c`, white label; `--fire` and `.btn-primary` read it) is the one primary action per screen; true alerts keep `--brand-red`. Each destination owns a hue, set as `body[data-accent]` by `initScreenAccent()` and read as `--acc/--acc-2`: Today/Lifters fire, Progress/Program cyan (a lifter's own Program green), Club gold, Coach/Messages green, You violet; the page light behind a fire screen is neutral, never red. Lifts: squat `#38c6ff`, bench `#a98bff`, deadlift `#ffbf3c` (`liftColors()`). Avatars: `avatarHue()` → `.av-h0..7` (pass `data-name`). Status: `--ok`, `--warn`.
- **Type: one family, Archivo** (Google Fonts on the dashboards, `fonts/` on public pages) in three role tokens — `--font-display` (wide + heavy: `font-stretch: var(--display-stretch)` 125%, weight 800), `--font-body`, `--font-num` (tabular, `--num-stretch` 112%). Canvas share cards use `800 …px Archivo`.
- ONE display headline per screen (the page title). Section titles (`.ui-label`, `.prog-sec`, `.yg-title`) are 20px bold sentence case, not caps eyebrows. New screens are rows on hairlines and plain tables (Today, Lifters, Teams), not a lit hero (`.ui-hero`) or oval chips.
- Logo: one sleeve of a loaded bar side-on — a red 25 kg plate + ink plate + collar (`BRAND_MARK` in app.js, `favicon.svg`, app icon 1024 in `native/assets` + `native/ios-overlay`).

## Core math

- **e1RM** uses RPE-percentage / Tuchscherer-style formula (`calcE1RM` in `app.js`; rules of 20 Nov, `calcE1RMv1` is the old one, kept only for the change note):
  `e1RM = weight / (1 - adj * 0.0333)`, `adj = (reps - 1) + (10 - RPE)` capped at 10 (at most 1.5 × the bar); RPE below 6 counts as 6; reps past 10 count half (at most 12)
- **Variant multipliers** (`VARIANTS` object in `app.js`, applied by `multiplierFor()`): each main lift has several variants, each with its own multiplier. **Competition is the 1.0 baseline**; harder variants scale e1RM *up* so the chart compares competition-equivalent (e.g. squat Tempo 1.12, bench Incline 1.12, deadlift RDL 1.10).
- **Plate calc** is in `athlete.html`. Tap any displayed weight → modal with plate breakdown.

## Critical fixes — do NOT regress

1. **Rest day in coach.html.** Three pieces (find them by name): "Add rest day" button, `isRestDay` heuristic (regex `/\b(rest|off|recovery)\b/i`), `addRestDay()` function; the phone builder (`coach-program.js`) and the desk's (`desk-program.js`) have their own Add rest day and the same regex. Keep these alive in any builder refactor.

2. **Pin re-render in athlete.html.** `pinDayToDate()` and `unpinDay()` both call `populateDaySelect()`, `refreshPinButtons()`, AND `renderToday()`. Without the third the data saves but the session panel doesn't refresh.

3. **Demo mode** (`?demo=1`) sets `window._demoMode = true`. `persistProgram` and other write paths short-circuit on it; the public demo depends on it.

4. **CSP must allow same-origin framing.** `vercel.json`'s `Content-Security-Policy` keeps `frame-ancestors 'self'` and `frame-src 'self' https://*.lemonsqueezy.com` — NOT `'none'`. The test harness and the solo laptop builder frame our own pages; `'none'` (or a `frame-src` without `'self'`) shows "This content is blocked." on the deployed site. A local preview sends no CSP. Mirror any change in `docs/vercel-headers-snippet.json`.

5. **Internal files stay off the website.** Vercel publishes everything in git unless `.vercelignore` drops it. `.vercelignore` drops `*.md`, `docs/`, `sql/`, `supabase/`, `native/`, `test/`, tooling state and scripts. A new internal folder or file type goes there too. Never ignore anything a page loads (`tests.html` must stay: admin.html runs it). After a deploy `https://www.powalifta.com/CLAUDE.md` must answer 404.

## Roles & data model (Supabase)

- `profiles` — every user. `userType` is `athlete` | `coach` | `admin`. An athlete's `coach_id` links their coach; `null` disconnects. `subscription_tier` is `free` | `basic` | `pro` | `premium` (3/10/25/unlimited lifters); the billing webhooks write it and the `subscription_*` / `ls_*` / `apple_*` columns. `is_admin` gates the admin dashboard. `migration-profiles-privilege-guard.sql` freezes all three privileged columns against client self-escalation.
- `programs` — week/day/exercise/sets per athlete; `athlete_id` + `coach_id`.
- `program_templates` — a coach's (or solo lifter's) reusable programs.
- `workout_logs` — every set logged (client-side: `workoutLogs`, mapped in db.js). Drives e1RM.
- `bodyweight`, `goals` — weigh-ins and targets.
- `marketplace_programs` — public listings (sell only when the admin set `ls_test_mode` false and `ls_price_cents`).
- `program_sales` — purchases, with `coach_payout_cents` + `payout_status` (`pending` | `paid` | `cancelled` = refunded or voided). Idempotency keys `ls_order_id`, `ls_event_id`, `apple_transaction_id`.
- `invites` — 6-char codes a coach generates, handed out as links `powalifta.com/j/CODE` (Vercel rewrite → `join.html`, `invite_preview(code)`); the app routes `powalifta://join?code=` to sign-up or to Join coach. An unused invite holds a seat for 60 days (`inviteHoldsSeat`, `powa_invite_days()`).
- `session_notes` + `checkins` — coach feedback, weekly check-ins.
- `client_errors` — filled by `send-client-error`.
- `program_reviews` — marketplace reviews: public read, verified-buyer writes.
- `messages` — `(coach_id, athlete_id)` is the thread, `sender_id` who wrote it, `read_at` drives unread badges. Member-only RLS; insert needs a live coach→athlete link.
- `client_billing` + `client_payments` — the coach's own ledger. Coach-only RLS; no money moves in the app.
- `intake` — the lifter's answers to their coach (one JSON object); the lifter writes, the current coach reads.
- `feedback` — ideas and problem reports; admins read them on admin.html.
- Dec 2026 tables (rows 104 to 116): `invite_programs`, `program_checkouts`, `program_sale_holds`, `apple_sandbox_grants`, `coach_pages`, `coach_page_lifters`, `coach_archives`, `coach_staff`, `coach_handovers`, `coach_pay_links`, `client_payment_claims`: vault `Code/SQL migrations.md`.
- `form_checks` — athlete form-check video requests + coach reply. Videos live in the private `form-checks` bucket; `storage_path` points at them.

All tables have RLS. Anon key in `db.js` is intentionally public (Supabase pattern). **Security depends entirely on RLS policies being correct.**

## Edge functions

`supabase/functions/<name>/index.ts`, deployed with `./deploy.sh` (knows each function's Verify-JWT setting; also pushes the `.env` secrets). Billing: `apple-iap`, `apple-notifications`, `ls-*`. Email: `send-*` (`send-weekly-digest` is the cron, `send-referral-reward` admins only), `unsubscribe`, `apply-to-coach`. Other: `send-push`, `send-client-error`, `ai-chat`, `program-read` (a program from a photo), `delete-account`. Every email uses `_shared/email-layout.js`. Functions acting for a user take the user from the JWT only; webhooks check a signature in constant time. What each does, its env and auth: vault `Code/Edge functions.md`.

## SQL migrations

In `sql/`; run on the live database only on the owner's word. Every file is idempotent. New tables and policies always get their own `migration-*.sql`, tested in PGlite before shipping, and the app must cope until it runs (db.js `_isNotReady` / `_missingCol`). `sql/STATUS-check.sql` (read-only) prints one row per migration, applied true/false: add a row for each new one. Since row 55 policies call `(select auth.uid())` / `(select is_admin())` and are merged per table and command (`profiles_update`...): write new ones the same way and change a merged one by its new name. Row 60 (two-factor) puts a RESTRICTIVE `powa_mfa_aal2` on every table: after adding one, re-run `migration-mfa-aal2-2026-10-28.sql` (docs/two-factor.md). Apply order and what each file does: vault `Code/SQL migrations.md` (append new ones).

## Deploying

The website deploys on every push to `main` (Vercel). The backend go-live (migrations, `./deploy.sh`, which secret gates which feature, dashboard wiring): vault `Code/Go-live runbook.md` and `Deploy checklist.md`.

## AI assistant ("Ask AI")

`ai-chat.js` + `ai-chat.css` on both dashboards. Signed in → `DB.aiChat()` → the `ai-chat` edge function (Gemini, then Groq, a daily cap); demo, signed out or a failure answers locally. `LIVE_BACKEND` is the master switch. Support mode answers from `support-kb.js` first: give each new user-facing feature an entry there. The coach's roster questions are answered locally by `rosterAsk` in every mode. Details: vault `Code/Ask AI internals.md`.

## Gotchas worth remembering

The full list is in the vault (`Code/Gotchas.md`, `History/`). The ones that bite most:
- `section:not([data-pane])` pads every `<section>`: use a `div` for new in-app containers.
- iOS WebKit drops a tap on content animating up from `opacity: 0`: entrances start at 0.45 or more; the Log set button commits on finger-up (`uiFastTap`). Every sheet swallows clicks for 400 ms after opening (`_sheetSwallowEarlyClicks`).
- `_feltRpe` and `_pbOpen` are declared next to `let user`: the demo boot renders Train synchronously; a later `const` hits the TDZ and blanks the screen on iOS.
- Theme: a stored `powa-theme` counts as a pick only with `powa-theme-set` = `1` beside it; a test that sets `powa-theme` alone gets the device's theme.
- In the app `--red` is ink (renders white): use `--acc` / `--brand-red` by name.
- Apple 3.1.1 in the shell: anything billed outside the App Store wears `.web-only` (hidden under `html.native`), every public page carries the native-detect snippet in its `<head>`, and policy links in sheets use `onclick="return openDoc(this)"` (Safari in the shell). The bundle never carries the Plausible tag (`copy-web.sh` strips it) nor admin.html.
- Program JSON (`programs.weeks`, marketplace payloads) is coach/seller-authored: every render of `reps` / `rpe` / `number` goes through `escHtml` or `Number()`.
- Hover sticks after taps on iOS: every `:hover` rule sits inside `@media (hover: hover)` (LOOK-41).
- A chart built inside a `display:none` tab measures 0 wide: render sub-views when they're shown.
- `mondayOf()` (athlete.html) returns a `'YYYY-MM-DD'` string, not a Date. `toggleUnit()` reloads the page. There is no `ICONS.share`.
- The iPhone app bundles the web app: a web fix reaches the app only through a new build, in the order of `native/NEXT-BUILD.md` (`copy-web.sh`, then after any `cap sync` `bash native/scripts/inject-all.sh`: skipping it silently drops Google sign-in, IAP, widgets, push, the Live Activity). Every widget reads one snapshot (`PowaSnapshot`, built by `syncHomeWidget`); keep `PowaSnapshot.sample` complete. A Ruby injector at 0% CPU means iCloud evicted files: `brctl download native/ios/App/App.xcodeproj`.
- Messaging and form checks have demo paths; a failed real read shows `uiLoadFailed` ("Couldn't load · Try again"), never an empty state (the db.js reads take `{ strict: true }` to throw).
- athlete.html on a phone browser (700 px or less) is `html.native.web-app` for every lifter, signed in or demo (the demo adds `web-demo`): the app's layout, not the iPhone app. Apple-only or purchase code asks `_inRealApp()`, never `.native` alone; the web demo shows no Apple Health data.
- Set fields: `rpeHi`, `rir`, `pct`, `weightHi`, `pctHi` (prescriptions and ranges), `tempo`, `pause`/`pauseAt`, `acc`/`accTxt`/`accKg` (bands or chains), `cx` (the coach's own columns by name, `{ Bar: 'SSB' }`; copy it, never share it), `extra`, `attempt`, `skipped`, `plannedReps` (what happened on the day). Every set copy must carry them: use `rxOf(set)`. Which fields a builder shows is `program.setFields` (`programSetFields`); grid text round-trips through `gridCellText` / `gridParseCell` and `parseSetFields` (rules: vault `Code/Gotchas.md`; new forms go in the round-trip test). Display through `setEffortText` / `setLoadText`; typed loads parse through `parseLoadInput`, pasted programs through `parsePrescription`.
- Coach demo code that runs during the first render must not use a `const`/`let` declared later in coach.html (TDZ): use function declarations and lazily set `var`s.
- The iPhone app calls `https://www.powalifta.com/api/opl`; a local server has no `/api`, so browser tests mock it (Playwright: `serviceWorkers: 'block'`, or the service worker re-issues the fetch past the mock). `copy-web.sh` leaves `api/` out of the bundle.
- Apple product ids (`com.powalifta.app.coach.{basic,pro,premium}` and `.yearly`) must match in `StoreKitPlugin.swift`, `apple-iap`, `apple-notifications` and `IAP_TIER_META`.
- Demos: `athlete.html?demo=1` (coached lifter), `&solo=1` (training alone), `&brand=1` (coach branding), `coach.html?demo=1` (full roster; Arjun `demo-a1` carries the showcase block, a past block and meets), `coach.html?demo=1&fresh=1` (a brand-new coach), `athlete.html?demo=1&fresh=1` (a lifter just invited; `&solo=1&fresh=1` alone), `&handover=1` (lifter), `&over=1` (coach over the plan), `coach-profile.html?demo=1`. Never let a first-run screen be an empty black page.
- The app's generic `input[type=…]` and `body.site a` rules out-rank single-class rules: the onboarding pins its own field and link styles under `.ob-sheet` (native-onboard.css end), and the light theme has its own darker text shades for lift, RPE, PR and alert colours (styles.css "Light theme legibility").
- The sign-out, URL-session, Plausible and read-only-thread rules: vault `Code/Gotchas.md` (28 Oct).
- PostgREST stops every read at 1,000 rows, whatever `.limit()` says: a read that can pass that goes through db.js `_readAll` / `_readAllIn` (paged, stable order; the order's columns must be among those selected: a test checks every one). A coach's sets are grouped per lifter once per Store version (app.js `_logsOf`, `rosterLogsFor`, per-lifter memos): code that edits a logged set in place outside `Store.update` must call `Store.bump()`.
- Where features live (each one's files and entry points): vault `Code/Feature map.md`. Read it before touching a feature.

## Testing

- `node test/run-all.mjs` runs every suite (`--no-browser`, `--scan`); `node test/run-unit-tests.js` the `tests.html` suite headlessly (the importer group is browser-only); `node test/uiscan.mjs` the layout scanner (400+ screens, dark + light; Supabase and Plausible refused); `test/jobs/` the click counts and alignment measures.
- A suite missing a dependency (playwright-core, PGlite) prints NOT RUN and exits 3, never a pass; `POWA_ALLOW_SKIP=1` allows it. Set-up: test/README.md "What the suites need".

## Style conventions

- No build step (Vercel serves the files raw) and no JS frameworks: pure vanilla.
- Website classes use the `s-*` prefix (pages.css); app motion lives in styles.css / dash-fx.css.

## When in doubt

- Editing the homepage: keep the calculator ids, the three modals, `#nativeWelcome`, `#pricing` and `#marketplace-teaser` (the iPhone app hides those two by id for Apple 3.1.1).
- Adding a new public page: `<body class="site">`, `styles.css`, `site.css`, `pages.css`, the Archivo preload, `error-log.js`, the Plausible tag and the native-detect snippet, plus the bar (`header.bar#nav`, renderNav) and `footer.foot` (copy both from any public page). Use `.s-page-head` + `.s-wrap.s-narrow` + `.s-prose` for a text page.
