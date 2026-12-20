// coach-staff.js (BETA assistant coaches and hand-overs, 19 Dec 2026): the pure parts, in Node.
//   - a lifter's recent sessions in a line each (the top set per lift), the program's current week
//   - a hand-over's status in words for each of the three people
//   - before the migrations run, every read says not ready and the module offers nothing (no rows, no sections)
// Run: node test/coach-staff.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

function boot(rpc) {
  const ctx = { console, setTimeout: () => 0, setInterval: () => 0, clearInterval: () => {}, Promise, Date, JSON, Math, URLSearchParams, location: { pathname: '/coach.html', search: '' } };
  ctx.window = ctx;
  ctx.document = { querySelectorAll: () => [], querySelector: () => null, body: { dataset: {} }, documentElement: { classList: { contains: () => false } } };
  ctx.getCurrentUser = () => ({ id: 'me', name: 'Sam Ellis' });
  ctx.sb = { rpc: (name) => Promise.resolve(rpc(name)), from: () => ({}) };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'coach-staff.js'), 'utf8'), ctx);
  return ctx.PowaStaff;
}

const P = boot(() => ({ data: { as_head: [], as_staff: [] }, error: null }));
// sessions: newest first, the heaviest set per lift
const s = P._sessionsOf([
  { date: '2026-12-10', lift: 'squat', weight: 150, reps: 3, rpe: 8 }, { date: '2026-12-10', lift: 'squat', weight: 160, reps: 2, rpe: 8.5 },
  { date: '2026-12-12', lift: 'bench', weight: 100, reps: 5, rpe: 7 }, { date: '2026-12-12', lift: 'other', exercise_name: 'Row', weight: 60, reps: 10 }]);
ok(s.length === 2 && s[0].date === '2026-12-12' && s[1].sets === 2, 'sessions grouped by day, newest first: ' + JSON.stringify(s));
ok(/Squat 160 kg × 2 @ 8.5/.test(s[1].tops.join()), 'the top squat set is the heaviest: ' + s[1].tops.join());
ok(s[0].tops.some((t) => /^Row 60 kg × 10$/.test(t)), 'an accessory reads by its name: ' + s[0].tops.join());
// the current week: the first with a set not done
const prog = { weeks: [{ days: [{ exercises: [{ sets: [{ completed: true }] }] }] }, { days: [{ exercises: [{ sets: [{ completed: false }] }] }] }, { days: [] }] };
const w = P._weekOf(prog);
ok(w.n === 2 && w.of === 3, 'week 2 of 3 is current: ' + JSON.stringify({ n: w.n, of: w.of }));
ok(P._weekOf(null) === null && P._weekOf({ weeks: [] }) === null, 'no program, no week');
// a hand-over in words
const h = { status: 'pending', from_name: 'Maya Okafor', to_name: 'Kai Moreno', athlete_name: 'Rhea Kapoor', coach_ok: false, lifter_ok: false };
ok(P._hoStatus(Object.assign({ me: 'from' }, h)) === 'Waiting for Kai to accept, then Rhea confirms', 'the sender reads who it waits for');
ok(P._hoStatus(Object.assign({ me: 'from' }, h, { to_name: null, to_as: '@kai.moreno' })) === 'Waiting for @kai.moreno to accept, then Rhea confirms', 'before Kai accepts the sender reads what they typed');
ok(P._hoStatus(Object.assign({ me: 'from' }, h, { coach_ok: true })) === 'Waiting for Rhea to confirm', 'then the lifter');
ok(P._hoStatus(Object.assign({ me: 'to' }, h)) === 'Waiting for you to accept', 'the receiver reads it is on them');
ok(P._hoStatus(Object.assign({ me: 'lifter' }, h, { coach_ok: true })) === 'Waiting for you to confirm', 'the lifter reads it is on them');
ok(/^Cancelled by Rhea$/.test(P._hoStatus(Object.assign({}, h, { status: 'cancelled', cancelled_by: 'lifter', me: 'from' }))), 'who cancelled');

// not ready: both RPCs missing → nothing offered
const N = boot(() => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.staff_overview without parameters in the schema cache' } }));
await N.load();
ok(N.ready() === false && N.handoversReady() === false, 'before the migrations: not ready');
ok(N.youRows().length === 0 && N.deskSections().length === 0, 'before the migrations: no You rows, no Settings sections');
// ready, empty
const R = boot((name) => ({ data: name === 'handover_list' ? [] : { as_head: [], as_staff: [] }, error: null }));
await R.load();
ok(R.ready() && R.handoversReady() && R.youRows().length === 2 && R.deskSections().length === 2, 'after the migrations: both rows and both sections');
ok(R.nameOf('someone') === 'Assistant coach' && R.nameOf('x', true) === 'Head coach', 'an unknown writer still reads as a coach, never blank');
// a failed read that is not "not ready" never hides the feature for good, and never claims it is ready
const F = boot(() => ({ data: null, error: { code: '500', message: 'boom' } }));
await F.load();
ok(F.ready() === false && F._state.staffReady !== false, 'a failed read is not mistaken for "not installed"');

console.log(`\ncoach-staff: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
