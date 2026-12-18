# Launch polish plan (owner's brief, 17 Dec 2026)

Owner's words, short: the main idea of the UI is fine. Fix every misalignment, overlap and awkward gap on every
screen of the website and app. No unevenness anywhere, and never a demo that shows something different from what a
real coach gets. Then judge it as a professional coach, a coached lifter and a lifter training alone, on every
platform. Think like a powerlifter and a CEO, not a coder. Anything that is less than perfect goes on the list to be
broken down and fixed. Nothing pushed or deployed without his word.

Branch: `feat/rows` in ~/powalifta-merge-wt/rows (from `next` 4b5de36). Preview: http://127.0.0.1:4471 (serve.js).
Pictures at 1000 x 650 first (his window), then 1440 x 900, then iPhone (390 x 844). Dark and light.

## Phase 1: every small thing (layout)
- [ ] Run test/uiscan.mjs (400+ screens) and fix everything it reports.
- [ ] Add 1000 x 650 to the scan (it was built for phone + wide desktop only); fix what that finds.
- [ ] Look at every screen by eye in pictures (the scanner misses awkward gaps, uneven rows, odd alignment):
      coach laptop, coach phone, coached lifter, solo lifter, brand-new coach, every public page, every sheet.
- [ ] Row look (as on Lifters and Teams) for Settings, Club on the laptop and the templates screen.
- [ ] Blinking Start free button on the other public pages; marketplace demo listing that says 8 weeks.

## Phase 2: demo = reality
- [ ] List every place the demo (`?demo=1`) takes a different code path from a signed-in account
      (grep `_demoMode`, `demo=1`, seeded data) and check each one shows the same screen a real coach gets.
- [ ] Walk the same journeys on the local staging copy with a real test coach and lifter (powalifta-qa agent),
      side by side with the demo, and list every difference.
- [ ] Fix each difference (the real path wins; the demo follows it).

## Phase 3: three people use it for a week
Each written up as a short story of what they tried, where they hesitated, what annoyed them, what was missing:
- [ ] A professional coach with 20 lifters (laptop + phone): sign up, invite, write a block, check-ins, meet day, billing.
- [ ] A lifter with a coach (iPhone app + web): join by link, train a session, log, see the coach's comment, meet day.
- [ ] A lifter training alone (iPhone app + web): start, pick or build a program, train, progress, club.
- [ ] One list from all three, ordered by how much it would cost a sale or a coach's trust. Owner decides the order.

## Rules (from CLAUDE.md and the 17 Dec handoff)
No push, deploy or live-database change without the owner's word. Never port 4400 or reset staging. Do not touch
native/ios. Max 3-4 helper agents, headless Playwright only. No invented training numbers, real lifter names,
AI images or competitor names. Plain short English to the owner.

## Progress log
- 17 Dec: plan written. Before pictures of Lifters, Teams, Settings, Club, templates taken.
- 17 Dec: Teams accessories per lifter (commit 66b00be). Audits back: laptop 42 findings, website 24 (scanner 0).
- 18 Dec: three Opus fixers running in their own worktrees, merged into feat/rows when done:
  fix-lifters (Lifters, lifter page, Overview, Messages, numbers that disagree), fix-screens (Programs, Templates,
  Meets, Club, Settings, dialogs, rail, demo leaks), fix-web (public pages). Phone audit still finishing.
- 18 Dec evening: merged lifters, screens, web, phone, onboarding, teams-look, site-decisions; demo links → coach.html?demo=1.
  Phase 2 (demo vs real) and Phase 3 (coach + lifter reviews) done; fixing in p2-coach, p2-lifter, p3-numbers, p3-lifter.
  Owner approved: athlete app redesign (Today, log after session by default, live logging optional, meet mode) in
  athlete-v2; coach look round 2 "sharp but alive" in design-sys. No middle pricing tier. Must finish tonight.
