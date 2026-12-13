// node test/drag-reorder.test.mjs: the ordering maths behind press-and-hold drag (drag-reorder.js, decision D37).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { math: M } = require('../drag-reorder.js');

let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + (e && e.message)); } };

test('move: down, up, to the ends, out of range, a copy', () => {
  const a = ['A', 'B', 'C', 'D'];
  assert.deepEqual(M.move(a, 0, 2), ['B', 'C', 'A', 'D']);
  assert.deepEqual(M.move(a, 3, 0), ['D', 'A', 'B', 'C']);
  assert.deepEqual(M.move(a, 1, 1), a);
  assert.deepEqual(M.move(a, 1, 99), ['A', 'C', 'D', 'B']);
  assert.deepEqual(M.move(a, 9, 0), a);
  assert.deepEqual(a, ['A', 'B', 'C', 'D'], 'the input is untouched');
});
test('transfer: into another list at a place, at its end, into an empty one', () => {
  assert.deepEqual(M.transfer(['A', 'B'], 0, ['X', 'Y'], 1), { a: ['B'], b: ['X', 'A', 'Y'] });
  assert.deepEqual(M.transfer(['A', 'B'], 1, ['X'], 5), { a: ['A'], b: ['X', 'B'] });
  assert.deepEqual(M.transfer(['A'], 0, [], 0), { a: [], b: ['A'] });
});
test('targetIndex: past each middle', () => {
  const mids = [50, 150, 250];
  assert.equal(M.targetIndex(mids, 10), 0);
  assert.equal(M.targetIndex(mids, 51), 1);
  assert.equal(M.targetIndex(mids, 200), 2);
  assert.equal(M.targetIndex(mids, 999), 3);
  assert.equal(M.targetIndex([], 5), 0);
});
test('siblingShift agrees with move for every from / to', () => {
  const n = 5;
  for (let from = 0; from < n; from++) for (let to = 0; to < n; to++) {
    const ids = [0, 1, 2, 3, 4], after = M.move(ids, from, to);
    for (let i = 0; i < n; i++) {
      if (i === from) continue;
      assert.equal(M.siblingShift(i, from, to), after.indexOf(i) - i, `from ${from} to ${to}, sibling ${i}`);
    }
  }
});
test('pickList: inside a band, else the nearest', () => {
  const bands = [{ top: 0, bottom: 100 }, { top: 120, bottom: 300 }];
  assert.equal(M.pickList(bands, 50), 0);
  assert.equal(M.pickList(bands, 200), 1);
  assert.equal(M.pickList(bands, 108), 0);
  assert.equal(M.pickList(bands, 115), 1);
  assert.equal(M.pickList(bands, 900), 1);
  assert.equal(M.pickList([], 5), -1);
});
test('edgeSpeed: 0 in the middle, faster nearer the edge, capped', () => {
  assert.equal(M.edgeSpeed(400, 0, 800, 72, 18), 0);
  assert.ok(M.edgeSpeed(60, 0, 800, 72, 18) < 0);
  assert.ok(M.edgeSpeed(10, 0, 800, 72, 18) < M.edgeSpeed(60, 0, 800, 72, 18));
  assert.equal(M.edgeSpeed(-50, 0, 800, 72, 18), -18);
  assert.ok(M.edgeSpeed(780, 0, 800, 72, 18) > 0);
  assert.equal(M.edgeSpeed(900, 0, 800, 72, 18), 18);
});
test('keyStep: inside a list, across to the next and the previous, stops at the very ends', () => {
  const places = [3, 1, 2];
  assert.deepEqual(M.keyStep(places, 0, 1, 1), { list: 0, index: 2 });
  assert.deepEqual(M.keyStep(places, 0, 2, 1), { list: 1, index: 0 });
  assert.deepEqual(M.keyStep(places, 1, 0, 1), { list: 2, index: 0 });
  assert.deepEqual(M.keyStep(places, 2, 0, -1), { list: 1, index: 0 });
  assert.deepEqual(M.keyStep(places, 1, 0, -1), { list: 0, index: 2 });
  assert.equal(M.keyStep(places, 0, 0, -1), null);
  assert.equal(M.keyStep(places, 2, 1, 1), null);
});

console.log(`\ndrag-reorder: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
