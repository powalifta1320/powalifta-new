# POWALIFTA — Lemon Squeezy payments runbook

Everything needed to go from "free for everyone" to actually charging coaches, plus how
the marketplace payout split works. Written 2026-07-12. Lemon Squeezy (LS) is **Merchant
of Record** — it collects payment, handles tax/VAT, and remits payouts, so POWALIFTA never
touches card data and never needs a payment processor account.

## The two money flows

| Flow | What it is | LS product type | Webhook | Writes |
|---|---|---|---|---|
| **Coach subscriptions** | Coaches pay monthly for a higher athlete cap (Basic $24.99 / Pro $49.99 / Premium $99.99) | **Subscription** ("POWALIFTA Coach Plan", 3 variants) | `ls-webhook` | `profiles.subscription_tier` + `subscription_status` + `billing_provider` + `subscription_period_end` |
| **Marketplace program sales** | Athletes buy a coach's program one-off | **Single-payment** products (created per listing) | `ls-marketplace-webhook` | `program_sales` row + grants access, 80% `coach_payout_cents` |

Tiers → athlete limits (source of truth `app.js` `TIER_LIMITS`, enforced server-side by
`enforce_athlete_limit()` trigger): **free 3 / basic 10 / pro 25 / premium unlimited**.

## Coach subscription checkout — how it's wired today (2026-10-21)

- **Two billers, one at a time.** iPhone app: Apple in-app subscriptions (StoreKit 2,
  `apple-iap` + `apple-notifications`). Web: Lemon Squeezy hosted checkout (`ls-webhook`).
  `profiles.billing_provider` (`apple` | `ls` | null) says who bills a coach now; each
  function ignores events from the other biller, so nobody is charged twice or downgraded
  by the wrong one.
- `app.js` `LS_CHECKOUT_URLS` holds the three hosted checkout URLs (one per variant of the
  product "POWALIFTA Coach Plan"). **Live mode.** Checked 2026-11-25: all three open live
  checkouts, $24.99 / $49.99 / $99.99 a month.
- `LS_CHECKOUT_LIVE` (app.js, `true`): web checkout is open to every coach on the web.
  Set to `false`, the buttons show only for testers (admins, or a browser that opened any
  page with `?lstest=1`), labelled "(test)". The webhook only honours test-mode events while
  `LS_ALLOW_TEST=1`, and only for buyers listed in `LS_TEST_EMAILS`: delete both secrets.
- `buildCheckoutUrl(tier, user)` appends `checkout[email]` (prefill) + `checkout[custom][user_id]`
  (so the webhook can match the sub back to the coach) + `checkout[name]`.
- `openUpgradeModal()` (web) decides by biller: a new coach gets checkout; a Lemon Squeezy
  subscriber's Upgrade/Switch opens the billing portal (a second checkout would create a
  second subscription); an App Store subscriber is told to change it on their iPhone.
- `openNativePaywall()` (iPhone): StoreKit products; a coach billed on the web sees their
  plan but can't buy a second one in the app. Manage subscription opens Apple's own sheet
  (`AppStore.showManageSubscriptions`, StoreKitPlugin `manageSubscriptions`).
- **Every device at once:** `startPlanWatch()` (app.js, called by coach.html) re-reads the
  plan on a realtime UPDATE of the coach's own `profiles` row (the payments migration adds
  `profiles` to `supabase_realtime`), whenever the app/tab comes back, when the network
  returns, and every 5 minutes while visible. After a web checkout the plan picker waits
  on the page and polls every 4 s until the plan lands, then says "You're on Pro".
- **Apple entitlements:** `syncAppleEntitlements()` sends this device's current App Store
  entitlements (highest first) to `apple-iap` at launch, on resume (at most every 10 min),
  after a purchase whose first sync failed (backoff 20 s → 10 min) and after the manage
  sheet closes. It never clears a plan on its own.
- **Right duration:** every biller stores `subscription_period_end` (Apple `expiresDate`,
  LS `renews_at` / `ends_at`). The plan in force is the stored tier until 3 days after
  that date (`powa_effective_tier()` in SQL, `effectiveTier()` in app.js), so a missed
  expiry event can't leave a plan on forever. Renewals push the date forward: **LS must
  send `subscription_updated`**, and Apple must have the Server Notifications URL set,
  or a paying coach drops to Free 3 days after their first period.

## To START CHARGING — the checklist

### 1. Lemon Squeezy dashboard (outside this repo)
1. **Store** exists at `powalifta.lemonsqueezy.com` (it does — the checkout UUIDs resolve).
2. **Subscription product with 3 variants** named so `resolveTier()` matches — easiest is
   literally `Basic` / `Pro` / `Premium` (it also fuzzy-matches substrings + falls back to
   price $24.99/$49.99/$99.99). Confirm each variant's checkout URL equals the UUID in
   `app.js:LS_CHECKOUT_URLS`; if you recreate variants, **update those three URLs**.
3. **Webhook** → Settings → Webhooks → add endpoint pointing at the deployed function:
   `https://cxnotrikxvzncupswvio.supabase.co/functions/v1/ls-webhook`
   - Signing secret: generate one, paste it as the `LEMON_SQUEEZY_WEBHOOK_SECRET` function
     secret (below). **The same secret must be in both places or every event 401s.**
   - Events to send: `subscription_created`, `subscription_updated`, `subscription_cancelled`,
     `subscription_expired`, `subscription_resumed`, `subscription_unpaused`.
4. **Marketplace** (only if selling programs at launch): each published listing needs its own
   single-payment product; point a second webhook at `.../functions/v1/ls-marketplace-webhook`
   with the **same** signing secret, events `order_created` + `order_refunded`.
   On powalifta.com a listing shows **Buy program** only when the admin has recorded its checkout as
   checked: `marketplace_programs.ls_test_mode = false` and `ls_price_cents` = what the LS checkout
   charges, equal to `price_cents` (`sql/migration-marketplace-checkout-check-2026-12-09.sql`, app.js
   `marketCheckoutState`; 9 Dec 2026 audit PAY-08). A test-mode link, a different price or an unchecked
   listing reads "Not on sale right now". Local copies and staging may try a test checkout (labelled).
5. **Test mode first:** flip the store to Test, use LS test cards, confirm a `subscription_created`
   lands and the coach's `subscription_tier` flips. Then go Live.
6. **Going live:** copy the product to live mode in Lemon Squeezy, paste the three live
   checkout links into `app.js` `LS_CHECKOUT_URLS`, set `LS_CHECKOUT_LIVE = true`, point the
   live-mode webhook at the same URL with the same secret, delete `LS_ALLOW_TEST` and
   `LS_TEST_EMAILS` from the function secrets, and update the two "once it opens" lines in
   `support-kb.js` (coach-plans, upgrade-coach-plan).

### E2E test checklist (run in LS Test mode before going live)
Do this end-to-end at least once — the flow has moving parts across client, LS, webhook, and DB.

1. **Sign up a test coach** in the app; note the account email. Stay on Free (3-athlete limit).
2. **Fill the roster to the limit** (3 athletes via invites) → generating a 4th invite should show the
   "hit your plan limit → upgrade" state (`canAddAthlete` false).
3. **Click upgrade → Pro**, complete LS Test checkout with a test card. Try once with a changed email too: the
   plan must still land on the signed-in account (D9, below).
4. **Watch the webhook fire:** Supabase → Edge Functions → `ls-webhook` logs should show
   `success: true, tier: 'pro'`. The coach's `profiles.subscription_tier` should read `pro`.
5. **Watch the coach dashboard** → the plan picker turns into "You're on Pro" within seconds
   (realtime or the 4 s poll), the limit flips to 25, and a second signed-in device shows Pro
   too without a reload. Generating more invites should now work.
6. **Dunning:** in LS, cancel the test subscription → `subscription_cancelled`/`subscription_status`
   updates → the coach dashboard should show the amber "set to cancel / Resume plan" banner (#35).
7. **Marketplace** (if selling): buy a listing with a test card → `ls-marketplace-webhook` records a
   `program_sales` row, the program appears in the buyer's library, `sold_count` increments.
8. **Refund:** refund the test order in LS → `order_refunded` → `payout_status` flips to `cancelled`,
   `sold_count` decrements. The already-claimed program stays (by design — refund stops billing, not access).
9. **`dryRun`:** `POST {dryRun:true}` to `send-weekly-digest` returns the audience without sending —
   useful to confirm secrets/DB wiring without spamming.

### Checkout email vs account (D9, 13 Dec 2026): the coach plan follows the account id
Lemon Squeezy cannot lock the email box at checkout: its docs (read 13 Dec 2026) list `checkout[email]`
(URL) and `checkout_data.email` (API) as a prefill only, with no read-only option. So since 13 Dec the
**coach-plan** webhook (`ls-webhook`) gives the plan to the account in `custom_data.user_id` (the web app
writes the signed-in coach's id into every checkout link), whatever email was typed. Order: the
subscription already on file, then the account id, then (only for a link without an id) the email.
- A coach who changes the email still gets the plan. The log says "checkout email differs from the
  account email" (no addresses logged). Lemon Squeezy sends its receipt to the typed address.
- An id that matches no account is a 404 (no fallback to the typed email: it may be someone else's).
- What this allows: someone could pay with their own card for another account's plan (a gift). One
  biller still holds: an Apple-billed coach is untouched and a subscription can't push aside one that
  is still paid for. Tested: `node test/payment-webhooks.test.mjs` ("ls-webhook D9").
- The marketplace webhook (`ls-marketplace-webhook`) is unchanged by D9 and still binds by email.
- Fix by hand (an old link without an id): find the LS subscription by the email they paid with, then
  set the plan from admin.html.

### Apple test purchases (TestFlight, App Review) and APPLE_SANDBOX_UIDS (D8, 13 Dec 2026)
A Sandbox purchase is free, so it switches a coach plan on only for the accounts in the `APPLE_SANDBOX_UIDS`
secret (comma-separated POWALIFTA user ids). **Unset or empty = nobody** (since 13 Dec; before, an unset secret let
every account's test purchase switch a real plan on). Owner step: Supabase → Edge Functions → Secrets →
`APPLE_SANDBOX_UIDS` = the App Review demo coach's user id (admin.html → Coaches, or `select id from profiles where
email = '<review account email>'`), plus your own test coach ids if you want them; then redeploy `apple-iap` and
`apple-notifications` (`./deploy.sh functions`). Each Sandbox grant is logged in `apple_sandbox_grants`
(`sql/migration-apple-sandbox-grants-2026-12-13.sql`, STATUS row 109); admin.html → Coaches says
"Sandbox (Apple test, unpaid)" under that coach's plan. Tested: `node test/apple-sandbox-plan.test.mjs`,
`test/apple-sandbox-sql.test.mjs` (PGlite).

### In-app purchases: Apple charged but the plan isn't on (9 Dec 2026 audit PAY-03)
The app never says the plan is on unless apple-iap wrote it. Otherwise the coach reads "Your purchase went
through with Apple, but your plan isn't on yet. We'll keep trying...", the transaction stays on the phone
(localStorage `powa-iap-pending`, up to 35 days) and is sent again at every launch and resume, and the app
records `iap purchased, plan not on: <reason>` in `client_errors` with the server's answer. apple-iap logs
`apple-iap: refused` with the reason (function logs last about a day). Common reasons: `sandbox_not_allowed`
(a TestFlight / App Review purchase by an account not in `APPLE_SANDBOX_UIDS`), `invalid_transaction`
(includes Apple's root certificate not fetched: set `APPLE_ROOT_CA_B64`), `ok_but_free` (the transaction is
older than the last Apple or LS event on the profile).

### Seats and invites
An unused invite holds a seat for 60 days, on the server (`guard_invite_seats`) and on every screen
(app.js `inviteHoldsSeat`); after that it no longer counts and no longer works.

### 2. Deploy the backend
```
supabase login && supabase link --project-ref cxnotrikxvzncupswvio   # one-time
# fill .env from .env.example (at minimum LEMON_SQUEEZY_WEBHOOK_SECRET)
./deploy.sh                # deploys all functions + pushes secrets
```

### 3. Run the SQL (Supabase SQL Editor, idempotent, in the documented order)
The subscription columns + tier-enforcement + privilege guard must exist:
`migration-subscription-columns.sql`, `migration-tier-enforcement.sql`,
`migration-profiles-privilege-guard.sql`, and **new** `migration-admin-plan-comp.sql`
(admin comp policy + athlete-limit race fix — see Security below).

### 4. Secrets (`./deploy.sh secrets`)
| Secret | Gates |
|---|---|
| `LEMON_SQUEEZY_WEBHOOK_SECRET` | **required** — both webhooks reject everything without it |
| `LEMON_SQUEEZY_API_KEY` | optional — `ls-portal` signed billing deep-links; without it, coaches manage billing via the LS email-magic-link portal (works, just an extra click) |
| `LS_ALLOW_TEST` | `1` while checkouts are in test mode; delete at go-live |
| `LS_TEST_EMAILS` | comma-separated buyer emails whose test-mode payments count; delete at go-live |

`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are auto-injected — never set them.

## Yearly plans (built 2026-10-22, switch on when the products exist)

Each coach plan can also be billed once a year at ten months' price ("2 months free"):
Basic $249.99, Pro $499.99, Premium $999.99 a year. The code is in place on both sides and
shows a Monthly | Yearly switch only once the yearly products are real, so nothing breaks
before then.

**Web (Lemon Squeezy).** In the product "POWALIFTA Coach Plan" add three variants billed
yearly, named exactly **Basic Yearly**, **Pro Yearly**, **Premium Yearly** (the webhook reads the
plan from the variant name; `resolveTier` also maps a yearly price as ten months). Paste their
checkout links into `LS_CHECKOUT_URLS_YEARLY` in `app.js` (all three, or the switch stays hidden)
and check `TIER_PRICES_YEARLY` matches. Do the same again with the live links at go-live.

**iPhone (App Store Connect).** In the subscription group **Coach Plans**, add three
auto-renewable subscriptions with a 1-year duration:
`com.powalifta.app.coach.basic.yearly`, `com.powalifta.app.coach.pro.yearly`,
`com.powalifta.app.coach.premium.yearly` (prices $249.99 / $499.99 / $999.99, a display name and
description, the review screenshot of the paywall). Give each the **same level** as its monthly
plan (Basic monthly and yearly on one level, and so on) so switching billing waits for the
renewal and changing plan is an upgrade or downgrade as before. The ids are already in
`StoreKitPlugin.swift`, `apple-iap`, `apple-notifications` and `IAP_TIER_META`; deploy the two
functions (`./deploy.sh functions`) so the server knows the new ids, then archive a build.

## Security posture (audited 2026-07-12, Fable)

- **HMAC-SHA-256 signature verified before any DB write**, constant-time (double-HMAC, no
  length side-channel), fails closed when secret/signature absent. ✅
- **Replay / out-of-order guard** (added this pass): `ls-webhook` persists LS's monotonic
  `updated_at` into `subscription_updated_at` and refuses an event older than the last one
  stored — so a captured signed body can't be replayed to re-upgrade an expired sub or
  downgrade a paying one.
- **Target-user binding** (this pass; changed 13 Dec 2026 by D9 for coach plans, see "Checkout email
  vs account" above: the plan now follows `custom_data.user_id`, since the checkout email can't be locked).
- **No internal-error leakage**: DB error text / env hints / echoed email+variant are logged,
  never returned to the caller.
- **Marketplace webhook** already had idempotency (`ls_order_id` + `ls_event_id` UNIQUE) +
  refund handling (`order_refunded` → `payout_status='cancelled'`).

## Admin: comp a coach onto any plan (free for now)

- Admin dashboard → coaches table → the **plan `<select>`** writes `subscription_tier`.
- This was **silently failing** until `migration-admin-plan-comp.sql`: there was no RLS policy
  admitting an admin to another user's `profiles` row, so PostgREST updated 0 rows and returned
  no error (the toast lied). The migration adds `profiles_admin_update` (`USING is_admin()`; since
  `migration-rls-perf-2026-10-28.sql` it is the `is_admin()` arm of the merged `profiles_update`),
  and the client now `.select()`s the row back and throws if 0 rows came back — so a missing
  policy surfaces as a real error instead of a fake success.
- The privilege-guard trigger still blocks normal users from self-setting their tier, so this
  admin path is not a self-escalation hole.

## Payout split (marketplace)

- Price is stored in **USD cents**; coach keeps **80%** (`coach_payout_cents`), platform take 20%.
- `program_sales.payout_status`: `pending` → `paid` (you mark paid when you remit) / `cancelled`
  (refund via `order_refunded`). LS as MoR pays POWALIFTA; POWALIFTA remits coach payouts
  out-of-band (no automated split — that's a manual/coach-earnings-dashboard workflow).

## Train like (programs POWALIFTA sells under a featured lifter, 10 Dec 2026, TLX-01..08)

- **What it is.** The owner sells programs written by well-known lifters and coaches through POWALIFTA's own
  Lemon Squeezy checkout and pays each lifter their share by hand. A listing has `seller = 'platform'`, a
  `featured_lifter_id` and `lifter_share_pct` (typed per listing in admin, 0 to 100, no default). Its `coach_id` is
  the admin who made it (the column is NOT NULL); the shop never shows it and nobody is paid it.
- **Split.** A coach's listing: coach 80%, POWALIFTA 20% (unchanged). A platform listing: the lifter gets
  `lifter_share_pct` of the pre-tax, post-discount USD amount (`program_sales.lifter_payout_cents`), POWALIFTA the
  rest (`platform_fee_cents`), `coach_payout_cents = 0`. Same `payout_status` flow: pending → paid (Payouts →
  "Owed to <lifter>" → Mark selected as paid, after you sent the money) / cancelled (refund webhook).
  The rule lives twice, kept equal by test/train-like.test.mjs: `saleSplit` in
  supabase/functions/ls-marketplace-webhook/index.ts and `TrainLike.saleSplit` in train-like.js
  (admin's Deliver manually uses the database layer's copy of the same rule).
- **The webhook now refuses** (200 + a `client_errors` line, kind `mkt-refused`, shown in admin → Client errors)
  a paid order for a listing that is not `published`, or whose checkout check fails (row 100's `ls_test_mode` /
  `ls_price_cents`: a live order needs `ls_test_mode = false` and `ls_price_cents = price_cents`), or a platform
  listing with no share. No sale row is made: refund it in Lemon Squeezy or use Deliver manually. Before row 100's
  file runs the two columns are absent and only the status is checked.
- **The agreement.** A lifter is shown on the website (`is_published`) only while `agreement_on_file` is true, and a
  platform listing goes on sale only with a published lifter, the agreement and a share (database constraint and
  trigger). Unpublishing a lifter takes their listings off sale. Record the date and where the signed copy is in
  the lifter's Agreement note (admin only; never readable by the public or by signed-in users).
- **To switch it on:** run `sql/migration-train-like-2026-12-10.sql` (STATUS row 101; it also makes the public
  `lifter-photos` bucket, 2 MB, pictures only, admin-written). If `migration-security-2026-10-20.sql` is ever run
  again after it, its grant block would also grant `lifter_share_pct`: row 101 then says false; run
  `revoke select (lifter_share_pct) on public.marketplace_programs from anon, authenticated;`.
  Then per lifter: admin → Lifters → Add a lifter (photo, agreement tick + date + note, usual share, Show on the
  website). Per program: admin → Marketplace → New listing (lifter, share, program, price), create its Lemon
  Squeezy product at that price, paste product / variant / checkout URL, tick Checkout is live and type its price
  in cents, Status On sale. Deploy `ls-marketplace-webhook` again for the split and the refusals.
- **Owning, not installing.** A sale row that isn't cancelled is ownership. Buying installs nothing and deletes
  nothing: the program lands in My programs, and Start this program replaces the current one through the app's
  own path (a trained program is kept as a past block; Undo). A lifter with a coach can buy and own, is warned
  first, and isn't offered Start while coached.
- **Not built:** Apple in-app purchase of programs (a later step). In the iPhone app My programs lists what is
  owned with no price and no buy path; browsing and buying stay on the website.
