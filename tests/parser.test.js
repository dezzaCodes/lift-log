// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../parser.js');
const DATA = require('../data/exercises.js');

// Helper: assert only the fields given in `expected`.
function check(text, expected) {
  const r = parse(text);
  for (const [k, v] of Object.entries(expected)) {
    assert.deepEqual(r[k], v, `"${text}" → ${k}: expected ${JSON.stringify(v)}, got ${JSON.stringify(r[k])}\n  full: ${JSON.stringify(r)}`);
  }
  return r;
}

// ---- Examples from the PRD -------------------------------------------------

test('PRD: "Squat 60 kilos 8 reps"', () => {
  check('Squat 60 kilos 8 reps', { exercise: 'Squat', weightKg: 60, reps: 8, unit: 'reps', sets: 1, intent: 'log' });
});

test('PRD: "Lateral raise 10 kg for 12"', () => {
  check('Lateral raise 10 kg for 12', { exercise: 'Dumbbell lateral raise', weightKg: 10, reps: 12, unit: 'reps', sets: 1, intent: 'log' });
});

test('PRD: "3 sets of 8 at 80 kilos bench"', () => {
  check('3 sets of 8 at 80 kilos bench', { exercise: 'Incline barbell press', weightKg: 80, reps: 8, sets: 3, intent: 'log' });
});

test('PRD: "Pull-ups bodyweight 10 reps"', () => {
  check('Pull-ups bodyweight 10 reps', { exercise: 'Pull-up', weightKg: 0, reps: 10, unit: 'reps', intent: 'log' });
});

test('PRD: "Copenhagen plank 20 seconds" is a timed set', () => {
  check('Copenhagen plank 20 seconds', { exercise: 'Copenhagen plank', reps: 20, unit: 'sec', intent: 'log' });
});

test('PRD: "60 kilos 8 reps" with no exercise', () => {
  check('60 kilos 8 reps', { exercise: null, weightKg: 60, reps: 8, intent: 'log' });
});

test('PRD: "Undo"', () => {
  check('Undo', { intent: 'undo' });
});

test('PRD: "delete last"', () => {
  check('delete last', { intent: 'undo' });
});

test('PRD: "scratch that"', () => {
  check('Scratch that.', { intent: 'undo' });
});

test('PRD: "squats 14 kilos for eight reps" → Squat, 14 kg, 8 reps', () => {
  check('squats 14 kilos for eight reps', { exercise: 'Squat', weightKg: 14, reps: 8, unit: 'reps', sets: 1, intent: 'log' });
});

test('PRD: "tips for deadlift"', () => {
  check('tips for deadlift', { exercise: 'Deadlift', intent: 'tips' });
});

test('PRD: "how do I do a hip thrust"', () => {
  check('how do I do a hip thrust', { exercise: 'Hip thrust', intent: 'tips' });
});

test('PRD: "form squat"', () => {
  check('form squat', { exercise: 'Squat', intent: 'tips' });
});

test('PRD: "Tips for Romanian deadlift" picks RDL, not Deadlift', () => {
  check('Tips for Romanian deadlift', { exercise: 'Romanian deadlift', intent: 'tips' });
});

// ---- Longest alias match ---------------------------------------------------

test('"romanian deadlift" beats "deadlift"', () => {
  check('romanian deadlift 80 kg 10 reps', { exercise: 'Romanian deadlift', weightKg: 80, reps: 10 });
});

test('"reverse crunch" beats "crunch"', () => {
  check('reverse crunch 15 reps', { exercise: 'Reverse crunch', reps: 15, weightKg: null });
});

test('"seated calf raise" beats "calf raise"', () => {
  check('seated calf raise 40 kg 15 reps', { exercise: 'Seated calf raise', weightKg: 40, reps: 15 });
});

test('"low to high cable fly" beats "fly"', () => {
  check('low to high cable fly 7.5 kg 12 reps', { exercise: 'Low-to-high cable fly', weightKg: 7.5, reps: 12 });
});

test('"lat raise" is a lateral raise, not a pulldown', () => {
  check('lat raise 8 kg 15', { exercise: 'Dumbbell lateral raise', weightKg: 8, reps: 15 });
});

test('"one arm row" is an exercise, not the number 1', () => {
  check('one arm row 30 kg 10 reps', { exercise: 'Single-arm dumbbell row', weightKg: 30, reps: 10, sets: 1 });
});

test('"flies" singularises to fly', () => {
  check('flies 12 kg 15 reps', { exercise: 'Cable fly / pec deck', weightKg: 12, reps: 15 });
});

test('"crunches" singularises to crunch', () => {
  check('cable crunches 30 kilos 12 reps', { exercise: 'Cable crunch', weightKg: 30, reps: 12 });
});

test('"lean back extension" maps to Leaning-back leg extension', () => {
  check('lean back extension 20 kg 12 reps', { exercise: 'Leaning-back leg extension', weightKg: 20, reps: 12 });
});

test('"RDL 70 kilos 10" uses leftover number as reps', () => {
  check('RDL 70 kilos 10', { exercise: 'Romanian deadlift', weightKg: 70, reps: 10 });
});

// ---- Numbers ---------------------------------------------------------------

test('number words: "twenty five" → 25, "twelve" → 12', () => {
  check('curl twenty five kilos twelve reps', { exercise: 'Incline dumbbell curl', weightKg: 25, reps: 12 });
});

test('number words: "one hundred" → 100', () => {
  check('deadlift one hundred kilos five reps', { exercise: 'Deadlift', weightKg: 100, reps: 5 });
});

test('number words: "one hundred and twenty" → 120', () => {
  check('deadlift one hundred and twenty kilos 3 reps', { weightKg: 120, reps: 3 });
});

test('number words: "twelve and a half" → 12.5', () => {
  check('lateral raise twelve and a half kilos 15 reps', { weightKg: 12.5, reps: 15 });
});

test('number words: "sixty point five" → 60.5', () => {
  check('squat sixty point five kilos 5 reps', { weightKg: 60.5, reps: 5 });
});

test('decimal digits are kept: "62.5 kg"', () => {
  check('squat 62.5 kg 6 reps', { weightKg: 62.5, reps: 6 });
});

// ---- Units and formats -----------------------------------------------------

test('pounds convert to kg, rounded to 0.5', () => {
  // 135 lb = 61.23 kg → 61
  check('bench press 135 lbs 5 reps', { exercise: 'Incline barbell press', weightKg: 61, reps: 5 });
  // 45 pounds = 20.41 kg → 20.5
  check('hammer curl 45 pounds 10 reps', { exercise: 'Hammer curl', weightKg: 20.5, reps: 10 });
});

test('"W x N" format', () => {
  check('squat 60 x 8', { exercise: 'Squat', weightKg: 60, reps: 8 });
});

test('"W by N" format', () => {
  check('overhead press 40 by 6', { exercise: 'Overhead press', weightKg: 40, reps: 6 });
});

test('"N times" means reps', () => {
  check('chin ups 8 times', { exercise: 'Pull-up', reps: 8, weightKg: null });
});

test('two unlabelled numbers → weight then reps', () => {
  check('squat 60 8', { exercise: 'Squat', weightKg: 60, reps: 8 });
});

test('one unlabelled number → reps', () => {
  check('hanging leg raise 12', { exercise: 'Hanging leg raise', reps: 12, weightKg: null });
});

test('glued units and punctuation: "Lat pulldown, 50kg, 10 reps."', () => {
  check('Lat pulldown, 50kg, 10 reps.', { exercise: 'Lat pulldown', weightKg: 50, reps: 10 });
});

test('"sec" marks a timed set', () => {
  check('copenhagen 30 sec', { exercise: 'Copenhagen plank', reps: 30, unit: 'sec' });
});

test('timed exercise defaults to seconds even without the word', () => {
  check('adductor plank 25', { exercise: 'Copenhagen plank', reps: 25, unit: 'sec' });
});

test('"4 sets of 10 at 50 kilos lat pulldown"', () => {
  check('4 sets of 10 at 50 kilos lat pulldown', { exercise: 'Lat pulldown', sets: 4, reps: 10, weightKg: 50 });
});

test('empty input is harmless', () => {
  check('', { exercise: null, weightKg: null, reps: null, sets: 1, intent: 'log' });
});

// ---- Static data integrity -------------------------------------------------

test('every exercise and every plan entry has form tips', () => {
  const names = new Set(DATA.exercises.map((e) => e.name));
  for (const e of DATA.exercises) {
    const t = DATA.tips[e.tipsFrom || e.name];
    assert.ok(t, `missing tips for ${e.name}`);
    for (const part of ['setup', 'do', 'avoid']) assert.ok(t[part].length > 0, `${e.name} ${part}`);
  }
  for (const plan of Object.values(DATA.plans)) {
    for (const day of plan.days) for (const x of day.exercises) assert.ok(names.has(x), `unknown plan exercise ${x}`);
  }
  assert.equal(DATA.tips['Leg extension'], DATA.tips[DATA.exercises.find((e) => e.name === 'Leaning-back leg extension').tipsFrom]);
});

test('every canonical name parses to itself', () => {
  for (const e of DATA.exercises) {
    assert.equal(parse(`${e.name} 10 kg 10 reps`).exercise, e.name, e.name);
  }
});

// ---- Tips phrasing ---------------------------------------------------------

test('"squat tips" (tip word after the exercise)', () => {
  check('squat tips', { exercise: 'Squat', intent: 'tips' });
});

test('"exercise tips for bulgarian split squat"', () => {
  check('exercise tips for bulgarian split squat', { exercise: 'Bulgarian split squat', intent: 'tips' });
});

test('"show me the tips on lat pulldown"', () => {
  check('show me the tips on lat pulldown', { exercise: 'Lat pulldown', intent: 'tips' });
});

test('"exercise tips" with no exercise named', () => {
  check('exercise tips', { exercise: null, intent: 'tips' });
});

// ---- History intent ---------------------------------------------------------

test('"squat history" opens history', () => {
  check('squat history', { exercise: 'Squat', intent: 'history' });
});

test('"exercise history" with no exercise named', () => {
  check('exercise history', { exercise: null, intent: 'history' });
});

test('"show my progress on romanian deadlift"', () => {
  check('show my progress on romanian deadlift', { exercise: 'Romanian deadlift', intent: 'history' });
});

test('"bench stats"', () => {
  check('bench stats', { exercise: 'Incline barbell press', intent: 'history' });
});

test('logging still works with numbers present', () => {
  check('squat 60 kilos 8 reps', { intent: 'log' });
});

// ---- Real iPhone Safari transcripts (voice logs) ----------------------------

test('"Squad 10 kg two wraps" → Squat, 10 kg, 2 reps', () => {
  check('Squad 10 kg two wraps', { exercise: 'Squat', weightKg: 10, reps: 2 });
});

test('"Squad 5KG2 wraps" → Squat, 5 kg, 2 reps', () => {
  check('Squad 5KG2 wraps', { exercise: 'Squat', weightKg: 5, reps: 2 });
});

test('"Benchpress 6 kg 10 reps" (one word)', () => {
  check('Benchpress 6 kg 10 reps', { exercise: 'Incline barbell press', weightKg: 6, reps: 10 });
});

test('"Dead lift 10 kg to reps" → 2 reps', () => {
  check('Dead lift 10 kg to reps', { exercise: 'Deadlift', weightKg: 10, reps: 2 });
});

test('"Dead lift 2KG5 ribs" → 2 kg, 5 reps', () => {
  check('Dead lift 2KG5 ribs', { exercise: 'Deadlift', weightKg: 2, reps: 5 });
});

test('"Dead lift 5KG2 drops" → 5 kg, 2 reps', () => {
  check('Dead lift 5KG2 drops', { exercise: 'Deadlift', weightKg: 5, reps: 2 });
});

test('"Bicep curl 17 KG 16 reps"', () => {
  check('Bicep curl 17 KG 16 reps', { exercise: 'Incline dumbbell curl', weightKg: 17, reps: 16 });
});

test('"for" still means reps prefix: "lateral raise 10 kg for 12"', () => {
  check('lateral raise 10 kg for 12', { weightKg: 10, reps: 12 });
});

test('"go to the squat rack" style "to" is not a number', () => {
  check('tips to squat', { exercise: 'Squat', intent: 'tips' });
});

// ---- More real transcripts (v1.20 voice log) ---------------------------------

test('"Score 4K 5 verbs" → Squat, 4 kg, 5 reps', () => {
  check('Score 4K 5 verbs', { exercise: 'Squat', weightKg: 4, reps: 5 });
});

test('"Score 4K 5 apps" → Squat, 4 kg, 5 reps', () => {
  check('Score 4K 5 apps', { exercise: 'Squat', weightKg: 4, reps: 5 });
});

test('"Scott 4K 5 reps" → Squat', () => {
  check('Scott 4K 5 reps', { exercise: 'Squat', weightKg: 4, reps: 5 });
});

test('"Scored 4KG4 reps" → Squat, 4 kg, 4 reps', () => {
  check('Scored 4KG4 reps', { exercise: 'Squat', weightKg: 4, reps: 4 });
});

test('"Squad 60 K5 wraps" → 60 kg, 5 reps', () => {
  check('Squad 60 K5 wraps', { exercise: 'Squat', weightKg: 60, reps: 5 });
});

test('"Squat 4K fibre reps" → 4 kg, 5 reps', () => {
  check('Squat 4K fibre reps', { exercise: 'Squat', weightKg: 4, reps: 5 });
});

test('"Shoulder press 30 KG\'s eight reps"', () => {
  check("Shoulder press 30 KG's eight reps", { exercise: 'Overhead press', weightKg: 30, reps: 8 });
});
