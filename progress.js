/* Lift Log: next-session suggestion (double progression).
   Uses the rep ranges from the Muscle Map plans: compound lifts 6–10 reps,
   isolation work 10–15 reps. Pure function, no DOM. */
(function (root) {
  'use strict';

  // Compound lifts in the plans (from the Muscle Map "Compound exercises" column).
  var COMPOUND = {
    'Incline barbell press': 2.5, 'Dips': 2.5, 'Overhead press': 2.5, 'Pull-up': 2.5,
    'Lat pulldown': 2.5, 'Chest-supported row': 2.5, 'Single-arm dumbbell row': 2,
    'Deadlift': 5, 'Romanian deadlift': 5, 'Squat': 5, 'Bulgarian split squat': 2, 'Hip thrust': 5
  };
  var ISOLATION_STEP = 1;

  function round(n) { return Math.round(n * 100) / 100; }

  /* lastSession: array of sets {weightKg, reps, unit} from the most recent session.
     Returns { weightKg, repsLow, repsHigh, unit, headline, reason } or null. */
  function suggestNext(exercise, lastSession) {
    if (!lastSession || !lastSession.length) return null;
    var timed = lastSession.every(function (s) { return s.unit === 'sec'; });
    var weighted = lastSession.some(function (s) { return s.weightKg > 0; });

    if (timed) {
      var bestSec = Math.max.apply(null, lastSession.map(function (s) { return s.reps; }));
      var target = bestSec + 5;
      return { weightKg: 0, repsLow: target, repsHigh: target, unit: 'sec',
        headline: 'Hold ' + target + ' s',
        reason: 'Your longest hold last time was ' + bestSec + ' s. Add about 5 s, and build up gradually.' };
    }

    if (!weighted) {
      var bestReps = Math.max.apply(null, lastSession.map(function (s) { return s.reps; }));
      return { weightKg: 0, repsLow: bestReps + 1, repsHigh: bestReps + 1, unit: 'reps',
        headline: 'Bodyweight × ' + (bestReps + 1),
        reason: 'Your best set last time was ' + bestReps + ' reps. Aim for one more with the same form.' };
    }

    var compound = Object.prototype.hasOwnProperty.call(COMPOUND, exercise);
    var lo = compound ? 6 : 10, hi = compound ? 10 : 15;
    var step = compound ? COMPOUND[exercise] : ISOLATION_STEP;
    var top = Math.max.apply(null, lastSession.map(function (s) { return s.weightKg; }));
    var atTop = lastSession.filter(function (s) { return s.weightKg === top; }).map(function (s) { return s.reps; });
    var minReps = Math.min.apply(null, atTop), maxReps = Math.max.apply(null, atTop);
    var range = lo + '–' + hi + ' reps';
    var kind = compound ? 'compound' : 'isolation';

    if (minReps >= hi) {
      var up = round(top + step);
      return { weightKg: up, repsLow: lo, repsHigh: hi, unit: 'reps',
        headline: up + ' kg × ' + lo + '–' + hi,
        reason: 'You hit ' + hi + '+ reps on every set at ' + top + ' kg, the top of the ' + range + ' range for ' + kind + ' work. Add ' + step + ' kg and build the reps back up.' };
    }
    if (maxReps < lo) {
      var down = round(Math.max(0, top - step));
      return { weightKg: down, repsLow: lo, repsHigh: hi, unit: 'reps',
        headline: down + ' kg × ' + lo + '–' + hi,
        reason: 'Your sets at ' + top + ' kg were under ' + lo + ' reps. Drop ' + step + ' kg so you can work in the ' + range + ' range.' };
    }
    var next = Math.min(hi, maxReps + 1);
    return { weightKg: top, repsLow: next, repsHigh: next, unit: 'reps',
      headline: top + ' kg × ' + next,
      reason: 'Stay at ' + top + ' kg and aim for ' + next + ' reps (best last time: ' + maxReps + '). Add weight once every set reaches ' + hi + '.' };
  }

  var api = { suggestNext: suggestNext, COMPOUND: COMPOUND };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LiftProgress = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
