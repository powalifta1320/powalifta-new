# Funnel tracking (Plausible custom events)

Added 14 Dec 2026. Goal: see where coaches drop off between a visit and a paid plan.

## How it works

- One small file, `track.js`, loaded on every public page that wants events. It gives `powaTrack(name, props)` and `powaTrackOnce(name, marker, props)`.
- It sends a Plausible custom event with the tag the site already has (`script.manual.js` plus the queue stub). No tag change was needed: the call is `plausible('Event name', { props })`.
- It does nothing at all when: Plausible is blocked or missing, inside the iPhone app, the visitor chose "Essential only" on the privacy note, the page is inside an iframe (the test harness), or the site is not `powalifta.com` (localhost, previews, staging).
- Sign-up, program, invite, session and plan events never fire in a demo (`?demo=1`). Only "Demo action" is allowed there.
- No personal data, ever. Props are only these keys: `role`, `kind`, `plan`, `source`, `method`, `action`, `store`, each a short plain word (`coach`, `hero`, `basic`). Anything else is dropped by `track.js` before sending: emails, names, ids, long numbers.
- "Once per account": a milestone sets a flag in this browser's localStorage, `powa-ev:<event>:<hash>`. The hash is a one-way 32-bit hash of the account id (or the email at sign-up). The id or email itself is never stored or sent. A second browser for the same account can count it once more; that is the trade for sending nothing that identifies anyone.

## The events

| Step | Event name | Props | Where it fires | Status |
|---|---|---|---|---|
| 1. Visit | (pageview) | | every page, automatic | live |
| 2. Demo opened | `Demo opened` | `role` coach / lifter / solo, `source` hero / faq / close / footer / lifters / solo / vs-google-sheets / for-coaches | a click on any demo link on the homepage, the Sheets page and the coaches' page (`data-track` on the link) | built |
| 3. A meaningful demo action | `Demo action` | `role`, `action` (e.g. `log-set`, `open-lifter`) | inside the demos | hand-over (below) |
| Price check (side step) | `Pricing used` | `action` roster / fee | the homepage price calculator, the first touch of each part per visit (the fee typed is never sent) | built |
| 4. Sign-up started | `Signup started` | `role` coach / lifter, `kind` solo / coached (lifters), `source` hero / bar / pricing / close / switch / vs-google-sheets / for-coaches / direct | the sign-up sheet opening on the homepage, once per role per visit | built |
| 5. Sign-up completed | `Signup completed` | `role`, `kind`, `method` email / apple / google | email: index.html `doSignup` once the account is created; Apple / Google: hand-over | email built; social hand-over |
| 6. First program created | `Program created` | `role: coach` | the first program a coach saves | hand-over |
| 7. First lifter invited | `Lifter invited` | `role: coach` | the first invite a coach creates | hand-over |
| 8. First session logged | `Session logged` | `role: lifter`, `kind` solo / coached | a lifter's first logged set | hand-over |
| 9. Paid plan | `Paid plan` | `plan` basic / pro / premium, `store: web` | the first time a coach's plan reads as paid on the website | hand-over |

Steps 5 to 9 fire once per account (powaTrackOnce). Plans bought in the iPhone app are not counted by this (the app sends nothing); count those from App Store Connect.

## Setting it up in Plausible (the owner, once)

1. Plausible, the site `powalifta.com`, Site settings, Goals, "Add goal", "Custom event". Add one goal per event name above, typed exactly (capitals and spaces matter): `Demo opened`, `Demo action`, `Pricing used`, `Signup started`, `Signup completed`, `Program created`, `Lifter invited`, `Session logged`, `Paid plan`. An event with no matching goal is not shown.
2. To split a goal by role (for example only coaches), add a goal with a property filter (up to three), or filter the dashboard by the property. Custom properties are a Business plan feature in Plausible; without it the events still count, the split by role does not show.
3. Funnel: Site settings, Funnels, "Add funnel". Name it "Coach funnel" and add the steps in order: Visit `/` (a page step), `Demo opened`, `Signup started`, `Signup completed`, `Program created`, `Lifter invited`, `Session logged`, `Paid plan` (8 steps, Plausible's maximum). Funnels are a Business plan feature too. Plausible counts a funnel within one visitor's day, so the later steps (a session logged days after sign-up) read better as separate goals over a week or a month than as one funnel.
4. Check it works: open the homepage on powalifta.com, open the coach demo, then in Plausible's dashboard look at Goal conversions. The browser's Network tab shows a request to `plausible.io/api/event` for each event.

## Testing

`test/site-trust.browser.mjs` stubs `window.plausible` and checks the calls (names and props), that nothing is sent without Plausible, in a demo, or inside the app, and that the props never carry an email.
