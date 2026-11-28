// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { suggestNext } = require('../progress.js');

const sets = (arr, unit = 'reps') => arr.map(([w, r]) => ({ weightKg: w, reps: r, unit }));

test('no history → no suggestion', () => {
  assert.equal(suggestNext('Squat', []), null);
});

test('compound: every set at top of range → add weight', () => {
  const s = suggestNext('Squat', sets([[60, 10], [60, 10], [60, 11]]));
  assert.equal(s.weightKg, 65);
  assert.equal(s.repsLow, 6);
  assert.equal(s.repsHigh, 10);
});

test('compound: in range → same weight, one more rep', () => {
  const s = suggestNext('Incline barbell press', sets([[80, 8], [80, 7], [80, 6]]));
  assert.equal(s.weightKg, 80);
  assert.equal(s.repsLow, 9);
});

test('compound: below range → drop weight', () => {
  const s = suggestNext('Overhead press', sets([[50, 4], [50, 3]]));
  assert.equal(s.weightKg, 47.5);
});

test('isolation uses 10–15 and 1 kg steps', () => {
  const up = suggestNext('Dumbbell lateral raise', sets([[10, 15], [10, 15]]));
  assert.equal(up.weightKg, 11);
  assert.equal(up.repsLow, 10);
  const stay = suggestNext('Dumbbell lateral raise', sets([[10, 12], [10, 11]]));
  assert.equal(stay.weightKg, 10);
  assert.equal(stay.repsLow, 13);
});

test('only the top-weight sets decide (back-off sets ignored)', () => {
  const s = suggestNext('Squat', sets([[100, 10], [90, 6]]));
  assert.equal(s.weightKg, 105);
});

test('bodyweight → one more rep', () => {
  const s = suggestNext('Pull-up', sets([[0, 8], [0, 7]]));
  assert.equal(s.weightKg, 0);
  assert.equal(s.repsLow, 9);
});

test('timed → five more seconds', () => {
  const s = suggestNext('Copenhagen plank', sets([[0, 20]], 'sec'));
  assert.equal(s.unit, 'sec');
  assert.equal(s.repsLow, 25);
});
