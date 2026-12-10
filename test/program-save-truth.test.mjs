// The database layer's program save and log update under Node, on a stub client (QA walk 2, 10 Dec).
// WALK2-F1: a coach's save for a lifter whose one program slot holds the lifter's own program (409 duplicate key
// "programs_athlete_id_key") asks coach_program_slot what is there and is refused with e.needsConfirm (REV-S01: nothing
// moves until the coach says Send); with { takeSlot } it calls coach_take_program_slot once and saves again; without
// the functions it is refused for good (e.slotTaken), never retried as "no connection"; the lifter's own save never
// calls them. A team push never takes the slot: 'lifter_own' with the program's name.
// WALK2-F2: updateLog sends the edited weight and reps with the RPE and the estimates; an older queued rating (no
// weight or reps in it) leaves them as they are.
// Run: node test/program-save-truth.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { webcrypto } from 'node:crypto';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '-', e && e.message); } };
const ok = (v, m) => { if (!v) throw new Error(m || 'not ok'); };

const COACH = 'c0000000-0000-4000-8000-000000000001', LOU = 'a0000000-0000-4000-8000-000000000002';
const DUP = { code: '23505', message: 'duplicate key value violates unique constraint "programs_athlete_id_key"', details: 'Key (athlete_id)=(' + LOU + ') already exists.' };

// A stub client: a programs table with RLS as walk 2 met it (the coach never sees the lifter's own row), an rpc that
// can be missing, and every call written down.
function stub(opts) {
  const calls = [];
  let lifterRow = opts.lifterRow !== false;   // the lifter's own program holds the slot
  const coachRows = new Set();
  const client = {
    from(table) {
      const st = { table };
      const b = {
        update(row) { st.op = 'update'; st.row = row; return b; },
        insert(row) { st.op = 'insert'; st.row = row; return b.then ? b : b; },
        in(c, v) { st.in = [c, v]; return b; },
        select(c) { st.sel = c; return b; },
        then(res, rej) {
          calls.push(Object.assign({}, st));
          let out;
          if (st.table === 'programs' && st.op === 'update') out = { data: coachRows.has(st.in[1][0]) ? [{ id: st.in[1][0], rev: 1 }] : [], error: null };
          else if (st.table === 'programs' && st.op === 'insert') {
            if (lifterRow) out = { data: null, error: DUP };
            else { coachRows.add(st.row.id); out = { data: null, error: null }; }
          } else if (st.table === 'workout_logs' && st.op === 'update') out = { data: [{ id: st.in[1][0] }], error: null };
          else out = { data: [], error: null };
          return Promise.resolve(out).then(res, rej);
        }
      };
      return b;
    },
    rpc(name, args) {
      calls.push({ rpc: name, args });
      if (name === 'coach_program_slot') {   // REV-S01: what is there, moving nothing
        if (opts.noRpc) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.coach_program_slot(p_athlete) in the schema cache' } });
        return Promise.resolve({ data: lifterRow ? { status: 'lifter_own', name: 'Base' } : { status: 'free' }, error: null });
      }
      if (name === 'coach_take_program_slot') {
        if (opts.noRpc) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.coach_take_program_slot(p_athlete) in the schema cache' } });
        if (opts.rpcStatus === 'needs_archive') return Promise.resolve({ data: { status: 'needs_archive' }, error: null });
        lifterRow = false;
        return Promise.resolve({ data: { status: 'taken', block_id: 'b1' }, error: null });
      }
      if (name === 'push_group_programs') {
        const rows = args.p_rows;
        return Promise.resolve({ data: rows.map(r => lifterRow && r.create ? { athlete_id: r.athlete_id, status: 'denied', program_id: r.program_id } : { athlete_id: r.athlete_id, status: 'created', program_id: r.program_id, rev: 0 }), error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
    channel() { return { on() { return this; }, subscribe() { return this; } }; },
    removeChannel() {},
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    storage: { from: () => ({}) }, functions: { invoke: async () => ({}) }, realtime: { setAuth() {} }
  };
  return { client, calls };
}
function loadDb(opts, me) {
  const { client, calls } = stub(opts);
  const store = new Map();
  const sbx = {
    console: { log() {}, warn() {}, error() {} },
    location: { hash: '', pathname: '/coach.html', search: '', replace() {} },
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i] || null, get length() { return store.size; } },
    sessionStorage: (() => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })(),
    document: { visibilityState: 'visible', addEventListener() {} },
    crypto: webcrypto, Promise, Date, Math, JSON, Map, Set, Array, Object, String, Number, Error, RegExp, isFinite,
    setTimeout, clearTimeout, supabase: { createClient: () => client }
  };
  sbx.window = sbx; sbx.globalThis = sbx;
  vm.createContext(sbx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'd' + 'b.js'), 'utf8'), sbx, { filename: 'db-layer.js' });
  sbx.DB.getUserId = async () => me;
  return { DB: sbx.DB, calls, sbx };
}
const coachProg = () => ({ id: 'p-coach-1', athleteId: LOU, coachId: COACH, name: 'Block 1', weeks: [{ number: 1, days: [] }] });

await t('F1: without the functions, the coach\'s save is refused for good, not queued as offline, and nothing is taken', async () => {
  const { DB, calls } = loadDb({ noRpc: true }, COACH);
  let err = null;
  try { await DB.upsertProgram(coachProg()); } catch (e) { err = e; }
  ok(err && err.slotTaken === true && err.notReady === true && !err.needsConfirm, 'refused as slotTaken + notReady: ' + (err && err.message));
  ok(DB.isSlotTaken(err), 'DB.isSlotTaken says so');
  ok(calls.filter(c => c.rpc === 'coach_program_slot').length === 1, 'asked once');
  ok(!calls.some(c => c.rpc === 'coach_take_program_slot'), 'REV-S01: the first take-slot function (it dropped an unlogged program) is never called');
  ok(calls.filter(c => c.op === 'insert').length === 1, 'one insert, no retry loop');
});
await t('REV-S01: the first save only asks; nothing moves until the coach says Send', async () => {
  const { DB, calls } = loadDb({}, COACH);
  let err = null;
  try { await DB.upsertProgram(coachProg()); } catch (e) { err = e; }
  ok(err && err.slotTaken && err.needsConfirm && err.ownName === 'Base', 'needsConfirm with the program\'s name: ' + (err && JSON.stringify(err)));
  ok(!calls.some(c => c.rpc === 'coach_take_program_slot'), 'nothing taken before Send');
});
await t('REV-S01: after Send ({ takeSlot }), the slot is taken and the save lands', async () => {
  const { DB, calls } = loadDb({}, COACH);
  const r = await DB.upsertProgram(coachProg(), { takeSlot: true });
  ok(r && r.tookSlot && r.tookSlot.blockId === 'b1' && r.tookSlot.ownName === 'Base', 'tookSlot with the kept block: ' + JSON.stringify(r));
  const rpc = calls.find(c => c.rpc === 'coach_take_program_slot');
  ok(rpc && rpc.args.p_athlete === LOU, 'asked for the lifter');
  ok(calls.filter(c => c.rpc === 'coach_take_program_slot').length === 1, 'taken once');
  ok(calls.filter(c => c.op === 'insert').length === 2, 'inserted again after');
});
await t('F1: the function says needs_archive: refused, with that reason', async () => {
  const { DB } = loadDb({ rpcStatus: 'needs_archive' }, COACH);
  let err = null;
  try { await DB.upsertProgram(coachProg(), { takeSlot: true }); } catch (e) { err = e; }
  ok(err && err.slotTaken && err.needsArchive && !err.notReady, 'needsArchive: ' + (err && JSON.stringify(err)));
});
await t('F1: the lifter\'s own save never asks for the coach\'s function', async () => {
  const { DB, calls } = loadDb({}, LOU);
  let err = null;
  try { await DB.upsertProgram({ id: 'p-own-2', athleteId: LOU, coachId: LOU, name: 'Log', weeks: [] }); } catch (e) { err = e; }
  ok(err && err.slotTaken, 'refused as slotTaken');
  ok(!calls.some(c => c.rpc), 'no rpc called');
});
await t('F1: any other insert error is not called slot taken', async () => {
  const { DB } = loadDb({}, COACH);
  ok(!DB.isSlotTaken({ code: '42501', message: 'new row violates row-level security policy for table "programs"' }), 'RLS is not slot taken');
  ok(!DB.isSlotTaken({ code: '23505', message: 'duplicate key value violates unique constraint "programs_pkey"', details: 'Key (id)=(x) already exists.' }), 'a primary key clash is not slot taken');
  ok(DB.isSlotTaken(DUP), 'the athlete_id key is');
});
await t('REV-S01: a first team program refused denied never takes the slot: the coach is told the program\'s name', async () => {
  const { DB, calls } = loadDb({}, COACH);
  const res = await DB.pushTeamPrograms({ id: 'g1', rev: 1 }, [{ athleteId: LOU, action: 'create', weeks: [], name: 'Team' }], null, null);
  ok(res.results.length === 1 && res.results[0].status === 'lifter_own' && res.results[0].own_name === 'Base', 'lifter_own: ' + JSON.stringify(res.results));
  ok(!calls.some(c => c.rpc === 'coach_take_program_slot'), 'nothing taken');
  const { DB: DB2 } = loadDb({ noRpc: true }, COACH);
  const res2 = await DB2.pushTeamPrograms({ id: 'g1', rev: 1 }, [{ athleteId: LOU, action: 'create', weeks: [], name: 'Team' }], null, null);
  ok(res2.results.length === 1 && res2.results[0].status === 'denied', 'without the function it stays denied: ' + JSON.stringify(res2.results));
});
await t('F2: updateLog sends the edited weight and reps with the RPE and estimates', async () => {
  const { DB, calls } = loadDb({}, LOU);
  await DB.updateLog('log-1', { id: 'log-1', weight: 120, reps: 3, rpe: 6.5, e1rm: 146.9, e1rmComp: 146.9 });
  const c = calls.find(x => x.table === 'workout_logs' && x.op === 'update');
  ok(c && c.row.weight === 120 && c.row.reps === 3 && c.row.rpe === 6.5 && c.row.e1rm === 146.9 && c.row.e1rm_comp === 146.9, 'payload: ' + JSON.stringify(c && c.row));
  ok(c.in[1][0] === 'log-1', 'that row');
});
await t('F2: an older queued rating without weight or reps leaves them alone', async () => {
  const { DB, calls } = loadDb({}, LOU);
  await DB.updateLog('log-2', { id: 'log-2', rpe: 8, e1rm: 150, e1rmComp: 150 });
  const c = calls.find(x => x.table === 'workout_logs' && x.op === 'update');
  ok(c && !('weight' in c.row) && !('reps' in c.row) && c.row.rpe === 8, 'payload: ' + JSON.stringify(c && c.row));
});
await t('N2: three shop reads at once before the Train like file: one asks with the new columns, the rest wait', async () => {
  const { sbx } = loadDb({}, LOU);
  sbx.__asked = [];
  const build = (cols) => new Promise((r) => setTimeout(() => { sbx.__asked.push(cols); r(/seller/.test(cols) ? { data: null, error: { code: '42703', message: 'column marketplace_programs.seller does not exist' } } : { data: [], error: null }); }, 5));
  sbx.__build = build;
  await vm.runInContext('Promise.all([_mpSelect(__build), _mpSelect(__build), _mpSelect(__build)])', sbx);
  const withCols = sbx.__asked.filter(c => /seller/.test(c)).length;
  ok(withCols === 1, 'asked with the columns ' + withCols + ' times (was 3)');
  ok(sbx.__asked.length === 4, 'one failed read, then three plain ones: ' + sbx.__asked.length);
  sbx.__asked = [];
  await vm.runInContext('_mpSelect(__build)', sbx);
  ok(sbx.__asked.length === 1 && !/seller/.test(sbx.__asked[0]), 'remembered: the next read goes plain');
});
console.log(`\nprogram-save-truth: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
