// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcile } = require('../sync.js');

const set = (id, ts = 1) => ({ id, exercise: 'Squat', weightKg: 60, reps: 8, unit: 'reps', ts });
const ids = (arr) => arr.map((s) => (typeof s === 'string' ? s : s.id)).sort();

test('first sign-in: everything on the phone is uploaded', () => {
  const r = reconcile([set('a'), set('b')], {}, [], []);
  assert.deepEqual(ids(r.upload), ['a', 'b']);
  assert.deepEqual(ids(r.sets), ['a', 'b']);
  assert.deepEqual(r.remove, []);
});

test('new phone: account sets come down, nothing uploaded', () => {
  const r = reconcile([], {}, [set('a'), set('b')], []);
  assert.deepEqual(ids(r.sets), ['a', 'b']);
  assert.deepEqual(r.upload, []);
});

test('sets on both sides are not duplicated or re-uploaded', () => {
  const r = reconcile([set('a'), set('b')], {}, [set('a'), set('c')], ['a']);
  assert.deepEqual(ids(r.sets), ['a', 'b', 'c']);
  assert.deepEqual(ids(r.upload), ['b']);
});

test('set logged while signed out is uploaded', () => {
  const r = reconcile([set('a'), set('new')], {}, [set('a')], ['a']);
  assert.deepEqual(ids(r.upload), ['new']);
});

test('set deleted on another device is dropped here, not re-uploaded', () => {
  const r = reconcile([set('a'), set('gone')], {}, [set('a')], ['a', 'gone']);
  assert.deepEqual(ids(r.sets), ['a']);
  assert.deepEqual(r.upload, []);
});

test('set deleted here while signed out is deleted in the account', () => {
  const r = reconcile([set('b')], { a: 5 }, [set('a'), set('b')], ['a', 'b']);
  assert.deepEqual(r.remove, ['a']);
  assert.deepEqual(ids(r.sets), ['b']);
});

test('deleted here and never in the account: nothing to do', () => {
  const r = reconcile([], { x: 5 }, [set('a')], ['a']);
  assert.deepEqual(r.remove, []);
  assert.deepEqual(ids(r.sets), ['a']);
});

test('invalid sets on either side are ignored', () => {
  const r = reconcile([{ id: 'bad' }, set('a')], {}, [null, { id: 'x', exercise: 'Squat' }, set('b')], []);
  assert.deepEqual(ids(r.sets), ['a', 'b']);
  assert.deepEqual(ids(r.upload), ['a']);
});

test('result is sorted by time', () => {
  const r = reconcile([set('late', 9)], {}, [set('early', 1)], ['early']);
  assert.deepEqual(r.sets.map((s) => s.id), ['early', 'late']);
});
