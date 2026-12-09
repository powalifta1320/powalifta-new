# Program rules: the shelf and the checker

**Read this first.** Everything below is an AI's reading of mainstream powerlifting practice, written on 9 Dec 2026. It is not a coach's sign-off. A qualified coach should read the limits and the four programs and correct them. Nothing here is copied from a published or named program; the structures are plain and conservative on purpose.

**How to change things.**
- A limit: `program-shelf.js`, the `LIMITS` table at the top of the file (one table, every number the checker uses). The block generator keeps its own copy in the shared library (`GEN_CAPS`, next to `GEN_DAY_PLANS`); a unit test fails until the two match, so change both.
- A program: `program-shelf.js`, the `SHELF` list. Each program is a grid: for every day, each line is an exercise (`EX` keys) and one cell per week, written as `sets x reps @ RPE`, groups joined by ` + ` (a top set, then back-offs). `!` after the RPE marks a meet or test attempt (the only sets allowed above RPE 9). `-` means not done that week. The `kinds` list names each week (`Lighter` and `Taper` are the lighter weeks, `Test` the meet or test week).
- After any change run `node test/run-unit-tests.js`: the group "program shelf (program-shelf.js)" builds every program at every day count, level and set of maxes and runs the checker on each. A change that breaks a limit fails there, with the week and day.

## What the app does and does not calculate

The app does not compose a lifter's program any more. A lifter who trains alone picks one of four written programs. The only number the app works out is the load on the bar: the lifter's recent estimated max (best of the last 8 weeks, `trainingMaxE1RM`; else the maxes they typed before; else it asks) through the RPE chart the app already uses (`load = max x (1 - ((reps - 1) + (10 - RPE)) x 0.0333)`), divided by the variation's multiplier (paused squat 1.07, close-grip bench 1.09, RDL 1.10), rounded to the gym's plates, never under the empty bar, never over the max. Accessories carry an RPE and no load. "I don't know them" leaves a lift's loads blank: work up to the RPE.

## The checker (`checkProgram(program, opts)`)

Every program the app hands anyone goes through it: the shelf, the first meet plan, the peaking block, the assistant's draft and the coach's Build from goal. A program that fails is never offered; the person sees "Couldn't build a sensible program from that. Pick one from the shelf or write your own."

Movement patterns: squat (squat and its variations, front and hack squat, leg press, lunges, split squats), bench (bench and its variations, dumbbell bench, push-ups, dips), hinge (deadlift and its variations, RDL, hip thrust, good mornings, back extensions), ohp (overhead press), row (rows, pull-ups, chin-ups, pulldowns). Anything else (curls, leg curls, calf raises, triceps, face pulls, unknown names) counts toward the session's totals only.

| Limit | Beginner | Intermediate | Advanced |
| --- | --- | --- | --- |
| Sets of one pattern in one session | squat 7, bench 7, hinge 5, ohp 4, row 6 (all levels) | same | same |
| Sets of one pattern in one week | squat 12, bench 12, hinge 6, ohp 6, row 12 | squat 16, bench 20, hinge 8, ohp 8, row 15 | squat 18, bench 22, hinge 10, ohp 9, row 18 |
| All sets in one session | 14 | 18 | 20 |
| Exercises in one session | 5 | 5 | 5 |
| Days a week a lift appears (ceiling) | squat 4, bench 6, deadlift 3 | same | same |

Also checked:
- RPE between 6 and 9 on every set; up to 10 only on a set marked as a test or meet attempt (or in a test or meet week).
- Every RPE agrees with its load by the chart above within 1 RPE (or one plate step, whichever is larger); a load at the empty bar is allowed to be easier than its label. No load over the lifter's max.
- A lighter week (deload or taper) has fewer sets than the week before, each main lift lighter as written and no heavier on the bar, and no set above RPE 8.
- No more than 5 weeks in a row without a lighter week (a test or meet week counts).
- Week to week: a lift's heaviest set climbs at most 7.5% of the max (plus one plate step of rounding), its top RPE at most 1, a pattern's weekly sets at most 4.
- Every session has a squat, bench or deadlift unless its name says accessory, rest, recovery, mobility, conditioning or cardio.

The shelf itself is held to more: squat on 2 to 3 days a week, bench 2 to 4, deadlift 1 to 2 (any variation), RPE 9 at most outside the test week (unit tests).

## The four programs, in plain words

**First 8 weeks** (beginner, 3 days). Squat every session, bench twice, deadlift once, sets of 5. Effort climbs from RPE 6 to 8.5 by half an RPE a week; week 5 is lighter (fewer sets at RPE 6). A row, an overhead press and two pulls are the only extras. The app switches the "reps left" effort scale on for someone with no logged sets.

**Strength base** (beginner or intermediate, 3 or 4 days, 9 weeks). Each main lift once a week as a top set and lighter back-offs (fives in weeks 1 to 3, then fours, triples and a heavy double in week 8), plus a second, lighter exposure (paused squat, close-grip or volume bench, RDL on the 4-day version). Weeks 4 and 9 are lighter.

**Build muscle** (intermediate or advanced, 3 or 4 days, 6 weeks). Straight sets of 8 then 6 at RPE 6.5 to 8, more total work, accessories for 10 to 12. Week 6 is lighter.

**Peak for a meet or test** (intermediate or advanced, 3 or 4 days, 6 weeks). Top triples, then doubles, then a heavy single at RPE 9 in week 4; week 5 is a taper (lighter, fewer sets); week 6 has an openers day and the meet or test day (opener RPE 7, second 8.5, last 9.5).

The meet flows keep their own plans, both now checked: the first meet plan (8 to 16 weeks, with a lighter week closing each phase) and the peaking block to a meet date (2 to 8 weeks, a lighter week 4 in the 7 and 8 week versions).

## Every program, week by week

Each cell gives the sets of squat / bench / hinge / ohp / row / other pattern that day, then the session's total in brackets.

#### First 8 weeks, 3 days a week (8 weeks; for: beginner)

Sets per pattern, each day then the week total (squat / bench / hinge / ohp / row / other). Hinge = deadlift, RDL and any deadlift variation.

| Week | Kind | Day 1 | Day 2 | Day 3 | Week total |
| --- | --- | --- | --- | --- | --- |
| 1 | Build | 3/3/0/0/3/0 (9) | 2/0/2/3/3/0 (10) | 3/3/0/0/3/0 (9) | 8/6/2/3/9/0 |
| 2 | Build | 3/3/0/0/3/0 (9) | 2/0/2/3/3/0 (10) | 3/3/0/0/3/0 (9) | 8/6/2/3/9/0 |
| 3 | Build | 3/3/0/0/3/0 (9) | 2/0/2/3/3/0 (10) | 3/3/0/0/3/0 (9) | 8/6/2/3/9/0 |
| 4 | Build | 3/3/0/0/3/0 (9) | 2/0/2/3/3/0 (10) | 3/3/0/0/3/0 (9) | 8/6/2/3/9/0 |
| 5 | Lighter | 2/2/0/0/2/0 (6) | 1/0/1/2/2/0 (6) | 2/2/0/0/2/0 (6) | 5/4/1/2/6/0 |
| 6 | Build | 3/3/0/0/3/0 (9) | 2/0/2/3/3/0 (10) | 3/3/0/0/3/0 (9) | 8/6/2/3/9/0 |
| 7 | Build | 3/3/0/0/3/0 (9) | 2/0/2/3/3/0 (10) | 3/3/0/0/3/0 (9) | 8/6/2/3/9/0 |
| 8 | Build | 3/3/0/0/3/0 (9) | 2/0/2/3/3/0 (10) | 3/3/0/0/3/0 (9) | 8/6/2/3/9/0 |

Most hinge sets in any one session: **2** (limit 5).

#### Strength base, 3 days a week (9 weeks; for: beginner, intermediate)

Sets per pattern, each day then the week total (squat / bench / hinge / ohp / row / other). Hinge = deadlift, RDL and any deadlift variation.

| Week | Kind | Day 1 | Day 2 | Day 3 | Week total |
| --- | --- | --- | --- | --- | --- |
| 1 | Build | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/3/3/0 (12) | 7/10/3/3/9/0 |
| 2 | Build | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/3/3/0 (12) | 7/10/3/3/9/0 |
| 3 | Build | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/3/3/0 (12) | 7/10/3/3/9/0 |
| 4 | Lighter | 2/2/0/0/2/0 (6) | 0/2/2/0/2/0 (6) | 2/2/0/2/2/0 (8) | 4/6/2/2/6/0 |
| 5 | Build | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/3/3/0 (12) | 7/10/3/3/9/0 |
| 6 | Build | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/3/3/0 (12) | 7/10/3/3/9/0 |
| 7 | Build | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/3/3/0 (12) | 7/10/3/3/9/0 |
| 8 | Build | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/3/3/0 (12) | 7/10/3/3/9/0 |
| 9 | Lighter | 2/2/0/0/2/0 (6) | 0/2/2/0/2/0 (6) | 2/2/0/2/2/0 (8) | 4/6/2/2/6/0 |

Most hinge sets in any one session: **3** (limit 5).

#### Strength base, 4 days a week (9 weeks; for: beginner, intermediate)

Sets per pattern, each day then the week total (squat / bench / hinge / ohp / row / other). Hinge = deadlift, RDL and any deadlift variation.

| Week | Kind | Day 1 | Day 2 | Day 3 | Day 4 | Week total |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Build | 4/0/3/0/3/0 (10) | 0/4/0/3/3/0 (10) | 0/3/3/0/3/0 (9) | 3/3/0/0/3/0 (9) | 7/10/6/3/12/0 |
| 2 | Build | 4/0/3/0/3/0 (10) | 0/4/0/3/3/0 (10) | 0/3/3/0/3/0 (9) | 3/3/0/0/3/0 (9) | 7/10/6/3/12/0 |
| 3 | Build | 4/0/3/0/3/0 (10) | 0/4/0/3/3/0 (10) | 0/3/3/0/3/0 (9) | 3/3/0/0/3/0 (9) | 7/10/6/3/12/0 |
| 4 | Lighter | 2/0/2/0/2/0 (6) | 0/2/0/2/2/0 (6) | 0/2/2/0/2/0 (6) | 2/2/0/0/2/0 (6) | 4/6/4/2/8/0 |
| 5 | Build | 4/0/3/0/3/0 (10) | 0/4/0/3/3/0 (10) | 0/3/3/0/3/0 (9) | 3/3/0/0/3/0 (9) | 7/10/6/3/12/0 |
| 6 | Build | 4/0/3/0/3/0 (10) | 0/4/0/3/3/0 (10) | 0/3/3/0/3/0 (9) | 3/3/0/0/3/0 (9) | 7/10/6/3/12/0 |
| 7 | Build | 4/0/3/0/3/0 (10) | 0/4/0/3/3/0 (10) | 0/3/3/0/3/0 (9) | 3/3/0/0/3/0 (9) | 7/10/6/3/12/0 |
| 8 | Build | 4/0/3/0/3/0 (10) | 0/4/0/3/3/0 (10) | 0/3/3/0/3/0 (9) | 3/3/0/0/3/0 (9) | 7/10/6/3/12/0 |
| 9 | Lighter | 2/0/2/0/2/0 (6) | 0/2/0/2/2/0 (6) | 0/2/2/0/2/0 (6) | 2/2/0/0/2/0 (6) | 4/6/4/2/8/0 |

Most hinge sets in any one session: **3** (limit 5).

#### Build muscle, 3 days a week (6 weeks; for: intermediate, advanced)

Sets per pattern, each day then the week total (squat / bench / hinge / ohp / row / other). Hinge = deadlift, RDL and any deadlift variation.

| Week | Kind | Day 1 | Day 2 | Day 3 | Week total |
| --- | --- | --- | --- | --- | --- |
| 1 | Build | 4/4/0/0/3/0 (11) | 0/0/3/3/3/3 (12) | 3/4/3/0/3/0 (13) | 7/8/6/3/9/3 |
| 2 | Build | 4/4/0/0/3/0 (11) | 0/0/3/3/3/3 (12) | 3/4/3/0/3/0 (13) | 7/8/6/3/9/3 |
| 3 | Build | 4/4/0/0/3/0 (11) | 0/0/3/3/3/3 (12) | 3/4/3/0/3/0 (13) | 7/8/6/3/9/3 |
| 4 | Build | 4/4/0/0/3/0 (11) | 0/0/3/3/3/3 (12) | 3/4/3/0/3/0 (13) | 7/8/6/3/9/3 |
| 5 | Build | 4/4/0/0/3/0 (11) | 0/0/3/3/3/3 (12) | 3/4/3/0/3/0 (13) | 7/8/6/3/9/3 |
| 6 | Lighter | 2/2/0/0/2/0 (6) | 0/0/2/2/2/2 (8) | 2/2/2/0/2/0 (8) | 4/4/4/2/6/2 |

Most hinge sets in any one session: **3** (limit 5).

#### Build muscle, 4 days a week (6 weeks; for: intermediate, advanced)

Sets per pattern, each day then the week total (squat / bench / hinge / ohp / row / other). Hinge = deadlift, RDL and any deadlift variation.

| Week | Kind | Day 1 | Day 2 | Day 3 | Day 4 | Week total |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Build | 4/0/3/0/0/3 (10) | 0/4/0/3/4/0 (11) | 3/0/3/0/0/3 (9) | 0/4/0/0/6/3 (13) | 7/8/6/3/10/9 |
| 2 | Build | 4/0/3/0/0/3 (10) | 0/4/0/3/4/0 (11) | 3/0/3/0/0/3 (9) | 0/4/0/0/6/3 (13) | 7/8/6/3/10/9 |
| 3 | Build | 4/0/3/0/0/3 (10) | 0/4/0/3/4/0 (11) | 3/0/3/0/0/3 (9) | 0/4/0/0/6/3 (13) | 7/8/6/3/10/9 |
| 4 | Build | 4/0/3/0/0/3 (10) | 0/4/0/3/4/0 (11) | 3/0/3/0/0/3 (9) | 0/4/0/0/6/3 (13) | 7/8/6/3/10/9 |
| 5 | Build | 4/0/3/0/0/3 (10) | 0/4/0/3/4/0 (11) | 3/0/3/0/0/3 (9) | 0/4/0/0/6/3 (13) | 7/8/6/3/10/9 |
| 6 | Lighter | 2/0/2/0/0/2 (6) | 0/2/0/2/2/0 (6) | 2/0/2/0/0/2 (6) | 0/2/0/0/4/2 (8) | 4/4/4/2/6/6 |

Most hinge sets in any one session: **3** (limit 5).

#### Peak for a meet or test, 3 days a week (6 weeks; for: intermediate, advanced)

Sets per pattern, each day then the week total (squat / bench / hinge / ohp / row / other). Hinge = deadlift, RDL and any deadlift variation.

| Week | Kind | Day 1 | Day 2 | Day 3 | Week total |
| --- | --- | --- | --- | --- | --- |
| 1 | Heavy | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/0/3/0 (9) | 7/10/3/0/9/0 |
| 2 | Heavy | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/0/3/0 (9) | 7/10/3/0/9/0 |
| 3 | Heavy | 4/3/0/0/3/0 (10) | 0/4/3/0/3/0 (10) | 3/3/0/0/3/0 (9) | 7/10/3/0/9/0 |
| 4 | Peak | 3/2/0/0/2/0 (7) | 0/3/3/0/2/0 (8) | 2/2/0/0/2/0 (6) | 5/7/3/0/6/0 |
| 5 | Taper | 3/2/0/0/1/0 (6) | 0/3/2/0/1/0 (6) | 2/2/0/0/1/0 (5) | 5/7/2/0/3/0 |
| 6 | Test | 1/1/0/0/0/0 (2) | 3/3/3/0/0/0 (9) |  | 4/4/3/0/0/0 |

Most hinge sets in any one session: **3** (limit 5).

#### Peak for a meet or test, 4 days a week (6 weeks; for: intermediate, advanced)

Sets per pattern, each day then the week total (squat / bench / hinge / ohp / row / other). Hinge = deadlift, RDL and any deadlift variation.

| Week | Kind | Day 1 | Day 2 | Day 3 | Day 4 | Week total |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Heavy | 4/3/0/0/3/0 (10) | 0/4/0/0/3/0 (7) | 0/3/3/0/3/0 (9) | 3/3/0/0/0/0 (6) | 7/13/3/0/9/0 |
| 2 | Heavy | 4/3/0/0/3/0 (10) | 0/4/0/0/3/0 (7) | 0/3/3/0/3/0 (9) | 3/3/0/0/0/0 (6) | 7/13/3/0/9/0 |
| 3 | Heavy | 4/3/0/0/3/0 (10) | 0/4/0/0/3/0 (7) | 0/3/3/0/3/0 (9) | 3/3/0/0/0/0 (6) | 7/13/3/0/9/0 |
| 4 | Peak | 3/2/0/0/2/0 (7) | 0/3/0/0/2/0 (5) | 0/2/3/0/2/0 (7) | 2/2/0/0/0/0 (4) | 5/9/3/0/6/0 |
| 5 | Taper | 3/2/0/0/1/0 (6) | 0/3/0/0/1/0 (4) | 0/2/2/0/1/0 (5) | 2/2/0/0/0/0 (4) | 5/9/2/0/3/0 |
| 6 | Test | 1/1/0/0/0/0 (2) | 3/3/3/0/0/0 (9) |  |  | 4/4/3/0/0/0 |

Most hinge sets in any one session: **3** (limit 5).

### One loaded week: Strength base, 4 days, week 1, for a 140 / 90 / 180 kg lifter (kg, 2.5 kg steps)

**Squat**

- squat: 1 x 107.5 kg x 5 @ RPE 7, then 3 x 102.5 kg x 5 @ RPE 6
- RDL deadlift: 3 x 110 kg x 8 @ RPE 7
- Barbell Row: 3 x RPE only x 8 @ RPE 7

**Bench**

- bench: 1 x 70 kg x 5 @ RPE 7, then 3 x 65 kg x 5 @ RPE 6
- Overhead Press: 3 x RPE only x 8 @ RPE 7
- Lat Pulldown: 3 x RPE only x 10 @ RPE 7

**Deadlift**

- deadlift: 1 x 137.5 kg x 5 @ RPE 7, then 2 x 132.5 kg x 5 @ RPE 6
- Close Grip bench: 3 x 60 kg x 6 @ RPE 7
- Cable Row: 3 x RPE only x 10 @ RPE 7

**Squat and bench**

- Paused squat: 3 x 102.5 kg x 4 @ RPE 6.5
- bench: 3 x 65 kg x 6 @ RPE 6.5
- Lat Pulldown: 3 x RPE only x 10 @ RPE 7

Week 4 (lighter) for the same lifter: Squat: squat 2 x 102.5 kg x 5 @ 6, RDL deadlift 2 x 102.5 kg x 8 @ 6; Bench: bench 2 x 65 kg x 5 @ 6; Deadlift: deadlift 2 x 132.5 kg x 5 @ 6, Close Grip bench 2 x 57.5 kg x 6 @ 6; Squat and bench: Paused squat 2 x 100 kg x 4 @ 6, bench 2 x 62.5 kg x 6 @ 6.

