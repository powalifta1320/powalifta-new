# Never tested on a real iPhone (or with real money): the ledger

Every automated check runs in Chromium on a Mac or on the simulator. These items have only ever been checked that
way, or not at all. Tick one only after doing it on a real iPhone with a TestFlight or App Store build (not an Xcode
build: its push token is a sandbox one and its purchases use the test file), and write the date and the build.

Sources: the audit of 9 Dec 2026 (`reports/native.md` "Known-issue ledger", `reports/pay.md` "Unproven"),
`docs/PROJECT-STATUS.md` (the Desktop copy), the vault (`Current state.md`, `Deploy checklist.md`, `Release/Real-phone checklist.md`,
`Features/Lock Screen logging.md`, `Code/Gotchas.md`).

## The app as a whole
- [ ] 1.5 (4), as downloaded from the App Store, opens and works end to end (nobody is known to have tried it).
- [ ] The next build (1.6) from TestFlight, before release (native/NEXT-BUILD.md step 11).

## Accounts
- [ ] Sign in with Apple, a new account and an existing one.
- [ ] Continue with Google (1.6 only): the system sheet opens, comes back into the app, and a Google-only account
      made on the website gets in.
- [ ] Two-factor: the code prompt appears; Cancel signs out of this device only.
- [ ] Sign up with an invite link (`/j/CODE` or `powalifta://join?code=`); an invite code kept through an App Store
      install (known not done).
- [ ] Sign up with a used or mistyped code: the code is kept and explained (1.6).

## Notifications
- [ ] Turn on alerts: iOS asks, and a device row appears in `push_subscriptions` (0 rows in production on 9 Dec).
- [ ] A message from the other account arrives as a push with the app closed.
- [ ] The coach's first-session push and the lifter's coach-reply push arrive (1.6).
- [ ] The morning weigh-in reminder arrives at its time; turning it off stops it.
- [ ] The rest-end alert with the app in the background.

## Train and the Lock Screen
- [ ] Overnight: the app left open past midnight logs the morning's sets on today's date (1.6).
- [ ] Rest timer on the Lock Screen and in the Dynamic Island (iPhone 14 Pro or newer); +30, pause, skip.
- [ ] Log set on the Live Activity (iOS 17+).
- [ ] The first Live Activity start does not freeze the app's painting.
- [ ] The last set of a session starts no rest timer and no Live Activity (1.6).
- [ ] Offline: airplane mode, log a set, airplane mode off: the set syncs, nothing to re-log.

## Coach
- [ ] The coach's phone screens repaint when a lifter's set lands, also after the app was in the background.
- [ ] Meet day on the phone: the board, the lights, no Print cards button.

## Media and sharing
- [ ] Voice note: the microphone prompt with POWALIFTA's text; it records, sends and plays on the other side.
- [ ] Form check: camera prompt, record, convert, upload; the coach plays it, draws (gold), the scrubber drags.
- [ ] Share to Story card from a PR; export opens the share sheet.

## Widgets, Health, the rest
- [ ] Home Screen and Lock Screen widgets show today's numbers; numbers hidden while locked where they should be.
- [ ] Apple Health: the permission sheet lists the right types; a weigh-in and a finished session appear in Health.
- [ ] The rating prompt (1.6) appears at most once in four months, after a PR.
- [ ] Portrait only (1.6): turning the phone keeps the layout upright.
- [ ] OpenPowerlifting import works from the app (powalifta.com answered non-browser requests with a Vercel
      challenge on 9 Dec, NATIVE-08).

## Payments (needs a sandbox Apple ID, App Store Connect or real money)
- [ ] StoreKit returns the products in production (the Paid Apps agreement Active, product status, group "Coach Plans").
- [ ] The yearly products exist and show behind the Monthly | Yearly switch.
- [ ] A TestFlight (sandbox) purchase switches the plan on; whether it does depends on `APPLE_SANDBOX_UIDS`
      (PAY-03); Restore finds it; Manage subscription opens Apple's sheet.
- [ ] App Store Server Notifications V2 reach `apple-notifications` (a test notification answers 200).
- [ ] A renewal keeps a paying coach on their plan past the period end (Apple DID_RENEW; Lemon Squeezy
      `subscription_updated`).
- [ ] A refund removes the plan (Apple REFUND; Lemon Squeezy `order_refunded` / `subscription_expired`).
- [ ] Lemon Squeezy: a live-mode webhook exists with the same secret as `LEMON_SQUEEZY_WEBHOOK_SECRET`; a real web
      purchase reaches the server (none ever has).
- [ ] `LS_ALLOW_TEST` / `LS_TEST_EMAILS` are cleared, and `LEMON_SQUEEZY_API_KEY` is a live key (the manage-plan link).
