/* Lift Log voice parser.
   parse(text) → { exercise, weightKg, reps, unit, sets, intent }
   Pure function: no network, no AI. Works in the browser (window.LiftParser)
   and in Node (module.exports) for tests. */
(function (root) {
  'use strict';

  var DATA = (typeof module !== 'undefined' && module.exports)
    ? require('./data/exercises.js')
    : root.LIFTLOG_DATA;

  // ---------- 1. Normalise ----------

  var NO_SINGULAR = { is: 1, this: 1, plus: 1, rectus: 1, femoris: 1, abs: 1, yes: 1, was: 1, has: 1, us: 1, its: 1, gas: 1, kgs: 1, lbs: 1 };

  function singular(w) {
    if (!/^[a-z]+$/.test(w) || w.length <= 2 || NO_SINGULAR[w]) return w;
    if (/ies$/.test(w)) return w.slice(0, -3) + 'y';          // flies → fly
    if (/(ch|sh|x)es$/.test(w)) return w.slice(0, -2);         // crunches → crunch
    if (/(ss|us|is)$/.test(w)) return w;                       // press, femoris
    if (/s$/.test(w)) return w.slice(0, -1);                   // squats → squat, kilos → kilo
    return w;
  }

  function normalise(text) {
    var s = String(text || '').toLowerCase();
    s = s.replace(/×/g, ' x ');
    s = s.replace(/[‐-―\-\/_]/g, ' ');               // hyphens, slashes → space
    s = s.replace(/(\d),(\d{3})\b/g, '$1$2');                  // 1,000 → 1000
    s = s.replace(/(\d)\.(?=\d)/g, '$1\u0000');                // protect decimal points
    s = s.replace(/[^a-z0-9\u0000\s]/g, ' ');                  // strip punctuation
    s = s.replace(/\u0000/g, '.');
    s = s.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2'); // 60kg → 60 kg
    return s.split(/\s+/).filter(Boolean).map(singular);
  }

  // ---------- 2. Number words → digits ----------

  var UNITS = {
    zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
    seventeen: 17, eighteen: 18, nineteen: 19
  };
  var TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  var DIGIT_WORDS = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };

  function isNum(t) { return /^\d+(\.\d+)?$/.test(t); }
  function isNumWord(t) { return t in UNITS || t in TENS; }

  function convertNumbers(tokens) {
    var out = [];
    var i = 0;
    while (i < tokens.length) {
      var t = tokens[i];
      var startsNumber = isNum(t) || (isNumWord(t) && t !== 'oh') ||
        (t === 'a' && tokens[i + 1] === 'hundred');
      if (!startsNumber) { out.push(t); i++; continue; }

      var value = 0, j = i, last = null;
      if (isNum(t)) { value = parseFloat(t); j = i + 1; last = 'digit'; }
      else {
        if (t === 'a') { value = 1; j = i + 1; last = 'unit'; }
        while (j < tokens.length) {
          var w = tokens[j];
          if (w in TENS && (last === null || last === 'hundred' || last === 'and')) {
            value += TENS[w]; last = 'ten'; j++;
          } else if (w in UNITS && w !== 'oh' && (last === null || last === 'hundred' || last === 'and' ||
                     (last === 'ten' && UNITS[w] < 10 && UNITS[w] > 0))) {
            value += UNITS[w]; last = 'unit'; j++;
          } else if (w === 'hundred' && (last === 'unit' || last === null)) {
            value = (value || 1) * 100; last = 'hundred'; j++;
          } else if (w === 'and' && last === 'hundred' && tokens[j + 1] && tokens[j + 1] !== 'a' && isNumWord(tokens[j + 1])) {
            last = 'and'; j++;
          } else break;
        }
      }
      // "point five", "point two five"
      if (tokens[j] === 'point' && tokens[j + 1] && (tokens[j + 1] in DIGIT_WORDS || /^\d+$/.test(tokens[j + 1]))) {
        var dec = '';
        j++;
        while (j < tokens.length && (tokens[j] in DIGIT_WORDS || /^\d+$/.test(tokens[j]))) {
          dec += (tokens[j] in DIGIT_WORDS) ? DIGIT_WORDS[tokens[j]] : tokens[j];
          j++;
        }
        value = parseFloat(Math.floor(value) + '.' + dec);
      }
      // "and a half"
      if (tokens[j] === 'and' && tokens[j + 1] === 'a' && tokens[j + 2] === 'half') { value += 0.5; j += 3; }
      out.push(String(value));
      i = j;
    }
    return out;
  }

  // "to"/"too" (and "for") right before a unit word are misheard numbers: "10 kg to reps" → 2 reps.
  var UNIT_WORDS = { rep: 1, wrap: 1, rap: 1, rip: 1, rib: 1, drop: 1, app: 1, verb: 1, kg: 1, k: 1, kilo: 1, kilogram: 1, second: 1, sec: 1, set: 1, time: 1 };
  function fixHomophones(tokens) {
    return tokens.map(function (w, i) {
      var next = tokens[i + 1];
      if (next && UNIT_WORDS[next]) {
        if (w === 'to' || w === 'too') return '2';
        if (w === 'fibre' || w === 'fiber') return '5';
        if (w === 'for' && UNIT_WORDS[next] && next !== 'kg' && next !== 'kilo' && next !== 'kilogram') return '4';
      }
      return w;
    });
  }

  function prepare(text) { return convertNumbers(fixHomophones(normalise(text))); }

  // ---------- 3. Exercise aliases ----------

  var ALIASES = []; // { phrase: 'normalised words', name }
  (DATA && DATA.exercises || []).forEach(function (e) {
    [e.name].concat(e.aliases).forEach(function (a) {
      var phrase = prepare(a).join(' ');
      if (phrase) ALIASES.push({ phrase: phrase, name: e.name, timed: !!e.timed });
    });
  });
  ALIASES.sort(function (a, b) { return b.phrase.length - a.phrase.length; });

  function matchExercise(tokens) {
    var padded = ' ' + tokens.join(' ') + ' ';
    for (var k = 0; k < ALIASES.length; k++) {
      var needle = ' ' + ALIASES[k].phrase + ' ';
      var at = padded.indexOf(needle);
      if (at !== -1) {
        var rest = padded.slice(0, at) + ' ' + padded.slice(at + needle.length);
        return { alias: ALIASES[k], tokens: rest.split(/\s+/).filter(Boolean) };
      }
    }
    return { alias: null, tokens: tokens };
  }

  // ---------- 4–8. Weight, reps, sets, leftovers, intent ----------

  var KG = { kg: 1, kilo: 1, kilogram: 1, kgs: 1, kilogramme: 1, k: 1 };  // "4K" is how Safari often writes 4 kg
  var LB = { lb: 1, pound: 1, lbs: 1 };
  // Includes words Safari's recognizer often hears instead of "reps" (from real iPhone logs).
  var REP = { rep: 1, time: 1, repetition: 1, wrap: 1, rap: 1, rip: 1, rib: 1, drop: 1, rapp: 1, wrep: 1, app: 1, verb: 1, rapt: 1 };
  var SEC = { second: 1, sec: 1 };
  var SET = { set: 1 };

  function roundHalf(n) { return Math.round(n * 2) / 2; }

  function parse(text) {
    var result = { exercise: null, weightKg: null, reps: null, unit: 'reps', sets: 1, intent: 'log' };
    var tokens = prepare(text);
    var joined = ' ' + tokens.join(' ') + ' ';

    // Intent
    if (/ (undo|scratch that|delete last|delete the last|remove last) /.test(joined)) result.intent = 'undo';
    else if (/ (history|progress|stat|statistic|chart) /.test(joined)) result.intent = 'history';
    else if (/ (tip|how|form|technique|guide) /.test(joined)) result.intent = 'tips';

    var m = matchExercise(tokens);
    if (m.alias) {
      result.exercise = m.alias.name;
      if (m.alias.timed) result.unit = 'sec';
    }
    if (result.intent === 'undo' || result.intent === 'history') return result;

    var tk = m.tokens;
    var used = {};
    var weight = null, reps = null, sets = null;

    if (/ body ?weight /.test(' ' + tk.join(' ') + ' ')) weight = 0;

    for (var i = 0; i < tk.length; i++) {
      if (!isNum(tk[i])) continue;
      var n = parseFloat(tk[i]);
      var next = tk[i + 1], prev = tk[i - 1];
      if (next in KG) { weight = n; used[i] = 1; }
      else if (next in LB) { weight = roundHalf(n * 0.45359237); used[i] = 1; }
      else if (next in SEC) { reps = n; result.unit = 'sec'; used[i] = 1; }
      else if (next in REP) { reps = n; used[i] = 1; }
      else if (next in SET) { sets = n; used[i] = 1; }
      else if (prev === 'for' || prev === 'x' || prev === 'by') { if (reps === null) reps = n; used[i] = 1; }
      else if ((next === 'x' || next === 'by') && isNum(tk[i + 2])) { if (weight === null) weight = n; used[i] = 1; }
    }

    var leftovers = [];
    for (var j = 0; j < tk.length; j++) if (isNum(tk[j]) && !used[j]) leftovers.push({ n: parseFloat(tk[j]), prev: tk[j - 1] });

    if (weight === null && reps === null) {
      if (leftovers.length >= 2) { weight = leftovers[0].n; reps = leftovers[1].n; }
      else if (leftovers.length === 1) {
        if (leftovers[0].prev === 'at') weight = leftovers[0].n; else reps = leftovers[0].n;
      }
    } else if (reps === null && leftovers.length) {
      reps = leftovers[0].n;
    } else if (weight === null && leftovers.length) {
      weight = leftovers[0].n;
    }

    result.weightKg = weight;
    result.reps = reps;
    if (sets !== null && sets >= 1) result.sets = Math.round(sets);
    return result;
  }

  var api = { parse: parse, normalise: normalise, convertNumbers: convertNumbers };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LiftParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
