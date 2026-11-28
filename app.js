/* Lift Log app: voice logging, confirm card, tips sheet, history chart, plans, backup. */
(function () {
  'use strict';

  var DATA = window.LIFTLOG_DATA;
  var parse = window.LiftParser.parse;
  var STORE_KEY = 'liftlog.v1';
  var PREFS_KEY = 'liftlog.prefs';
  var TZ = 'Australia/Sydney';
  var EX_BY_NAME = {};
  DATA.exercises.forEach(function (e) { EX_BY_NAME[e.name] = e; });

  var $ = function (id) { return document.getElementById(id); };

  // ---------------------------------------------------------------- storage

  var state = { version: 1, sets: [], deleted: {} };
  var storageOk = true;

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var data = JSON.parse(raw);
        if (data && Array.isArray(data.sets)) {
          state = { version: 1, sets: data.sets.filter(validSet), deleted: (data.deleted && typeof data.deleted === 'object') ? data.deleted : {} };
        }
      }
      // Probe that writes work (Private Browsing / storage disabled).
      localStorage.setItem(STORE_KEY + '.probe', '1');
      localStorage.removeItem(STORE_KEY + '.probe');
    } catch (e) {
      storageFailed();
    }
  }

  // save(): every user change. Writes locally, then (signed in) to your account.
  function save() {
    var ok = saveLocal();
    if (window.LiftCloud) window.LiftCloud.pushDiff();
    return ok;
  }

  function saveLocal() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      storageFailed();
      return false;
    }
  }

  function storageFailed() {
    if (!storageOk) return;
    storageOk = false;
    var b = $('storage-banner');
    b.textContent = "Can't save to this browser's storage (it may be full, or Private Browsing is on). Sets you log now will be lost when you close the app.";
    b.hidden = false;
  }

  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch (e) { return {}; }
  }
  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) { /* non-critical */ }
  }

  function validSet(s) {
    return s && typeof s.id === 'string' && typeof s.exercise === 'string' &&
      typeof s.ts === 'number' && isFinite(s.ts) &&
      typeof s.reps === 'number' && isFinite(s.reps) &&
      typeof s.weightKg === 'number' && isFinite(s.weightKg) &&
      (s.unit === 'reps' || s.unit === 'sec');
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(b) : b.forEach(function (_, i) { b[i] = Math.random() * 256; });
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  // ---------------------------------------------------------------- dates

  var dayKeyFmt, dayLabelFmt;
  try {
    dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
    dayLabelFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
  } catch (e) {
    dayKeyFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
    dayLabelFmt = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function dayKey(ts) {
    var p = {};
    dayKeyFmt.formatToParts(new Date(ts)).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  function dayLabel(ts) {
    var p = {};
    dayLabelFmt.formatToParts(new Date(ts)).forEach(function (x) { p[x.type] = x.value; });
    return p.weekday + ' ' + p.day + ' ' + p.month; // "Sat 28 Nov"
  }
  function shortDate(ts) { return dayLabel(ts).replace(/^\S+ /, ''); } // "28 Nov"
  function todayKey() { return dayKey(Date.now()); }

  // ---------------------------------------------------------------- formatting

  function fmtNum(n) { return (Math.round(n * 100) / 100).toString(); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function setText(s) { // "60 kg × 8", "BW × 10", "20 s", "10 kg · 20 s"
    if (s.unit === 'sec') return (s.weightKg > 0 ? fmtNum(s.weightKg) + ' kg · ' : '') + fmtNum(s.reps) + ' s';
    return (s.weightKg > 0 ? fmtNum(s.weightKg) + ' kg' : 'BW') + ' × ' + fmtNum(s.reps);
  }
  function chipText(s) { // compact: "60×8", "BW×10", "20s"
    if (s.unit === 'sec') return (s.weightKg > 0 ? fmtNum(s.weightKg) + 'kg ' : '') + fmtNum(s.reps) + 's';
    return (s.weightKg > 0 ? fmtNum(s.weightKg) : 'BW') + '×' + fmtNum(s.reps);
  }
  function e1rm(s) { return s.weightKg * (1 + s.reps / 30); }

  // ---------------------------------------------------------------- queries

  function setsFor(name) { return state.sets.filter(function (s) { return s.exercise === name; }); }
  function newestFirst(a, b) { return b.ts - a.ts; }
  function lastSet() { return state.sets.slice().sort(newestFirst)[0] || null; }

  // How to measure an exercise: 'weight' (kg + e1RM), 'reps' (bodyweight) or 'sec' (timed).
  function metricKind(name, sets) {
    var ex = EX_BY_NAME[name];
    if ((ex && ex.timed) || (sets.length && sets.every(function (s) { return s.unit === 'sec'; }))) return 'sec';
    if (sets.length && sets.every(function (s) { return !(s.weightKg > 0); })) return 'reps';
    return sets.length ? 'weight' : (ex && ex.timed ? 'sec' : 'weight');
  }

  function sessionsFor(name) {
    var by = {};
    setsFor(name).forEach(function (s) {
      var k = dayKey(s.ts);
      (by[k] = by[k] || { key: k, ts: s.ts, sets: [] }).sets.push(s);
      if (s.ts < by[k].ts) by[k].ts = s.ts;
    });
    return Object.keys(by).sort().map(function (k) {
      by[k].sets.sort(function (a, b) { return a.ts - b.ts; });
      return by[k];
    });
  }

  function sessionBest(session, kind) {
    var top = 0, est = 0;
    session.sets.forEach(function (s) {
      if (kind === 'weight') { top = Math.max(top, s.weightKg); est = Math.max(est, e1rm(s)); }
      else top = Math.max(top, s.reps);
    });
    return { top: top, est: est };
  }

  function isNewPR(name, set) {
    var prev = setsFor(name);
    if (!prev.length) return false;
    var kind = metricKind(name, prev.concat([set]));
    if (kind === 'weight') {
      var maxW = 0, maxE = 0;
      prev.forEach(function (s) { maxW = Math.max(maxW, s.weightKg); maxE = Math.max(maxE, e1rm(s)); });
      return set.weightKg > maxW || e1rm(set) > maxE + 1e-9;
    }
    var maxR = 0;
    prev.forEach(function (s) { if (s.unit === set.unit) maxR = Math.max(maxR, s.reps); });
    return set.reps > maxR;
  }

  // ---------------------------------------------------------------- toast

  var toastTimer;
  function toast(html, ms) {
    var t = $('toast');
    t.innerHTML = html;
    t.hidden = false;
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, ms || 2600);
  }

  // ---------------------------------------------------------------- tabs

  var currentTab = 'log';
  function showTab(name) {
    currentTab = name;
    document.querySelectorAll('.view').forEach(function (v) { v.hidden = v.dataset.view !== name; });
    document.querySelectorAll('.tab').forEach(function (t) { t.setAttribute('aria-selected', String(t.dataset.tab === name)); });
    if (name === 'history') renderHistory();
    if (name === 'settings') renderAccount();
    if (name === 'plan') renderPlan();
    $('views').scrollTop = 0;
  }

  // ---------------------------------------------------------------- exercise <select>s

  function fillExerciseSelect(sel, opts) {
    var withData = {};
    state.sets.forEach(function (s) { withData[s.exercise] = Math.max(withData[s.exercise] || 0, s.ts); });
    var html = '';
    if (opts && opts.grouped) {
      var logged = Object.keys(withData).sort(function (a, b) { return withData[b] - withData[a]; });
      var rest = DATA.exercises.map(function (e) { return e.name; }).filter(function (n) { return !withData[n]; });
      if (logged.length) html += '<optgroup label="Logged">' + logged.map(opt).join('') + '</optgroup>';
      html += '<optgroup label="' + (logged.length ? 'No data yet' : 'Exercises') + '">' + rest.map(opt).join('') + '</optgroup>';
    } else {
      html = DATA.exercises.map(function (e) { return opt(e.name); }).join('');
      // Keep any unknown exercise names from imported data selectable.
      Object.keys(withData).forEach(function (n) { if (!EX_BY_NAME[n]) html += opt(n); });
    }
    sel.innerHTML = html;
    function opt(n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }
  }

  // ---------------------------------------------------------------- confirm card

  var pending = null;

  function setUnit(unit) {
    pending.unit = unit;
    document.querySelectorAll('#confirm [data-unit]').forEach(function (b) {
      b.setAttribute('aria-checked', String(b.dataset.unit === unit));
    });
    $('c-reps-label').textContent = unit === 'sec' ? 'sec' : 'reps';
    $('c-reps').setAttribute('aria-label', unit === 'sec' ? 'Seconds' : 'Reps');
  }

  function openConfirm(p) {
    pending = { unit: p.unit || 'reps' };
    var sel = $('c-exercise');
    fillExerciseSelect(sel);
    sel.value = p.exercise || '';
    if (!sel.value && sel.options.length) sel.selectedIndex = 0;
    $('c-weight').value = p.weightKg == null ? '' : fmtNum(p.weightKg);
    $('c-reps').value = p.reps == null ? '' : fmtNum(p.reps);
    $('c-sets').value = p.sets || 1;
    var ex = EX_BY_NAME[sel.value];
    setUnit(p.unit === 'sec' || (ex && ex.timed) ? 'sec' : 'reps');
    showTab('log');
    $('confirm').hidden = false;
    $('confirm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function closeConfirm() {
    $('confirm').hidden = true;
    pending = null;
  }

  function saveConfirm() {
    if (!pending) return; // already saved (double tap)
    var exercise = $('c-exercise').value;
    var weight = parseFloat($('c-weight').value);
    var reps = parseFloat($('c-reps').value);
    var sets = Math.max(1, Math.min(20, parseInt($('c-sets').value, 10) || 1));
    if (!exercise) return toast('Pick an exercise');
    if (!(reps > 0)) { $('c-reps').focus(); return toast(pending.unit === 'sec' ? 'Add the seconds' : 'Add the reps'); }
    if (!(weight >= 0)) weight = 0;
    weight = Math.round(weight * 100) / 100;

    var now = Date.now();
    var first = { id: '', exercise: exercise, weightKg: weight, reps: reps, unit: pending.unit, ts: now };
    var pr = isNewPR(exercise, first);
    for (var i = 0; i < sets; i++) {
      state.sets.push({ id: uuid(), exercise: exercise, weightKg: weight, reps: reps, unit: pending.unit, ts: now + i });
    }
    save();
    closeConfirm();
    // Offer that exercise's tips under the mic, unless it's already the one shown.
    if (EX_BY_NAME[exercise] && prefs.lastTips !== exercise) { prefs.lastTips = exercise; savePrefs(prefs); }
    updateRecall();
    toast('Saved: ' + esc(exercise) + ' ' + esc(setText(first)) + (sets > 1 ? ' (' + sets + ' sets)' : '') +
      (pr ? ' <span class="pr">· New PR</span>' : ''));
    renderAll();
  }

  // ---------------------------------------------------------------- tips sheet

  var sheetExercise = null;
  var sheetMode = 'tips';

  function openTips(name) {
    var ex = EX_BY_NAME[name];
    if (!ex) return toast('No tips for that exercise');
    var t = DATA.tips[ex.tipsFrom || name];
    sheetExercise = name;
    sheetMode = 'tips';
    $('sheet-log').textContent = 'Log a set';
    $('sheet-share').hidden = true;
    $('sheet-group').textContent = t.group;
    $('sheet-title').textContent = name;
    var body = '';
    if (ex.tipsFrom) body += '<p class="note">Uses the ' + esc(ex.tipsFrom) + ' form guide. See the rectus femoris version under Do.</p>';
    body += block('setup', 'Setup', t.setup) + block('do', 'Do', t['do']) + block('avoid', 'Avoid', t.avoid) +
      block('rules', 'Rules for every exercise', DATA.rules);
    $('sheet-body').innerHTML = body;
    clearTimeout(sheetCloseTimer);
    var sheet = $('sheet');
    sheet.classList.remove('closing', 'dragging');
    $('sheet-panel').style.transform = '';
    $('sheet-panel').style.removeProperty('--drag');
    sheet.hidden = false;
    $('sheet-body').scrollTop = 0;
    document.body.style.overflow = 'hidden';
    prefs.lastTips = name;
    savePrefs(prefs);
    updateRecall();
    function block(cls, title, items) {
      return '<section class="tip-block ' + cls + '"><h3>' + title + '</h3><ul>' +
        items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></section>';
    }
  }

  var sheetCloseTimer;
  function closeTips(immediate) {
    var sheet = $('sheet');
    if (sheet.hidden) return;
    document.body.style.overflow = '';
    var done = function () {
      sheet.hidden = true;
      sheet.classList.remove('closing', 'dragging');
      $('sheet-panel').style.transform = '';
      $('sheet-panel').style.removeProperty('--drag');
      updateRecall();
    };
    clearTimeout(sheetCloseTimer);
    if (immediate === true) return done();
    sheet.classList.add('closing');
    sheetCloseTimer = setTimeout(done, 220);
  }

  // "Review <exercise> tips" button on the Log tab, for the last tips you opened.
  function updateRecall() {
    var name = prefs.lastTips;
    var btn = $('tips-recall');
    if (!name || !EX_BY_NAME[name] || !$('sheet').hidden) { btn.hidden = true; return; }
    $('tips-recall-label').textContent = name + ' tips';
    btn.hidden = false;
  }

  // Swipe the sheet header down to dismiss it.
  function setupSheetDrag() {
    var head = $('sheet-drag'), panel = $('sheet-panel'), sheet = $('sheet');
    var y0 = null, dy = 0, t0 = 0;
    head.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      y0 = e.clientY; dy = 0; t0 = Date.now();
      sheet.classList.add('dragging');
      try { head.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    head.addEventListener('pointermove', function (e) {
      if (y0 === null) return;
      dy = Math.max(0, e.clientY - y0);
      panel.style.transform = 'translateY(' + dy + 'px)';
    });
    function end() {
      if (y0 === null) return;
      y0 = null;
      sheet.classList.remove('dragging');
      var fast = dy > 30 && dy / Math.max(1, Date.now() - t0) > 0.6;
      if (dy > 110 || fast) {
        panel.style.setProperty('--drag', dy + 'px');
        panel.style.transform = '';
        closeTips();
      } else {
        panel.style.transition = 'transform 0.2s ease-out';
        panel.style.transform = '';
        setTimeout(function () { panel.style.transition = ''; }, 220);
      }
    }
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }

  // Which exercise "exercise tips" means when none is named.
  function contextExercise() {
    if (!$('confirm').hidden && $('c-exercise').value) return $('c-exercise').value;
    var l = lastSet();
    if (l) return l.exercise;
    return prefs.lastTips || null;
  }

  // ---------------------------------------------------------------- commands

  function handleCommand(text) {
    text = (text || '').trim();
    if (!text) return;
    var r = parse(text);

    if (r.intent === 'undo') return undoLast();

    if (r.intent === 'history') {
      var hName = r.exercise || contextExercise();
      if (!$('confirm').hidden) closeConfirm();
      return openHistory(hName);
    }

    if (r.intent === 'tips') {
      var name = r.exercise || contextExercise();
      if (name) return openTips(name);
      return toast('Which exercise? Try “squat tips”');
    }

    if (!r.exercise && r.weightKg == null && r.reps == null) {
      return toast('Didn’t catch that. Try “squat 60 kilos 8 reps”', 3200);
    }
    if (!r.exercise) {
      var last = lastSet();
      if (last) {
        r.exercise = last.exercise;
        if (last.unit === 'sec' && r.unit !== 'sec') r.unit = 'sec';
      }
    }
    openConfirm(r);
  }

  function undoLast() {
    var last = lastSet();
    if (!last) return toast('Nothing to undo');
    deleteSet(last.id, true);
    toast('Removed: ' + esc(last.exercise) + ' ' + esc(setText(last)));
  }

  function deleteSet(id, silent) {
    var before = state.sets.length;
    state.sets = state.sets.filter(function (s) { return s.id !== id; });
    if (state.sets.length !== before) state.deleted[id] = Date.now();
    if (state.sets.length !== before) { save(); renderAll(); if (!silent) toast('Set deleted'); }
  }

  // ---------------------------------------------------------------- voice
  //
  // iOS Safari (WebKit) has a bug where, after the first dictation in a page,
  // later recognizers get `start`/`audiostart` but never hear speech. Voice logs
  // from an iPhone (iOS 18.7, Safari 27.2) and other developers' reports point to:
  //   - calling stop() or abort() poisons every later session, and
  //   - restarting a finished recognizer never hears speech.
  // So the rules here are:
  //   * A NEW recognizer for every recording.
  //   * NEVER call stop() or abort(). When you pause (or tap), the command is
  //     processed straight away and the recognizer is left to end on its own.
  //   * Only start the next recognizer once the previous one has ended, plus a
  //     short gap.
  //   * If a session goes deaf anyway, offer Reload (a fresh page fixes it).
  // Every event is logged (History › Voice log) for debugging.

  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var IDLE_HINT = 'Tap and say “squat 60 kilos 8 reps” or “squat tips”';
  var START_TIMEOUT = 4000;   // no `start` event by then → give up, let the user retry
  var SOFT_COMMIT = 1500;     // complete command + this much quiet → process it
  var PAUSE_INCOMPLETE = 3500;// incomplete command: wait this long for the rest
  var CONTINUE_WAIT = 4500;   // after Safari stops mid-command, listen again this long for more
  var MAX_CONTINUES = 4;      // segments stitched into one command at most
  var TAP_GRACE = 700;        // after a tap to finish, wait this long for words still arriving
  var TAP_GRACE_MAX = 1600;   // …but never longer than this
  var END_GRACE = 1500;       // after an error, wait this long for `end`
  var DEAF_HINT = 12000;      // started but nothing heard by then → say so (time to think)
  var MAX_SESSION = 30000;    // hard cap on one listening session
  var RESTART_GAP = 450;      // wait after the previous recognizer ended
  var DRAIN_WAIT = 4000;      // longest we'll wait for the previous recognizer to end

  // iOS Safari 27 (iOS 18.7) allows ONE working dictation per page load: every
  // later recognizer is deaf until the page reloads (seen in voice logs, even
  // with no stop()/abort()). So on Apple touch devices, or once a deaf session
  // has been seen, the app reloads itself after each recording and restores the
  // screen, so the next tap gets a fresh page and a working mic.
  var ONE_SHOT_KEY = 'liftlog.voiceOneShot';
  var appleTouch = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var refreshPending = false;
  var needsFreshPage = false;  // a recognizer was used on this page

  // ---- audio-session reset experiment (iOS) ---------------------------------
  // Reports from other developers suggest Safari's recognizer goes deaf because
  // iOS leaves its audio session out of record mode after the first dictation,
  // and that playing audio / opening the mic first wakes it. Before each 2nd+
  // recording on a page we try one trick; a trick that works is kept (no more
  // page refreshes), a trick that leaves the recording deaf is marked failed and
  // the next is tried later. If all fail, page refresh mode is used for good.
  var RESET_KEY = 'liftlog.voiceReset';
  var EARLY_KEY = 'liftlog.voiceEarlyStopBreaks'; // learned: stopping early leaves the next recording deaf
  (function migrateResetState() {
    // v1.17: early stops used to overlap recognizers and get the working trick
    // marked failed. Forget those verdicts once so the no-refresh mode returns.
    try {
      if (localStorage.getItem('liftlog.voiceResetV') !== '2') {
        localStorage.removeItem('liftlog.voiceReset');
        localStorage.removeItem('liftlog.voiceOneShot');
        localStorage.setItem('liftlog.voiceResetV', '2');
      }
    } catch (e) { /* ignore */ }
  })();
  var RESET_TRICKS = ['mic-warmup', 'tick', 'speak'];
  var heldStream = null;       // mic stream held open during a 'mic-warmup' recording
  var trickInUse = null;       // trick used for the current recording
  function resetState() {
    try { return JSON.parse(localStorage.getItem(RESET_KEY)) || { failed: [], works: null }; } catch (e) { return { failed: [], works: null }; }
  }
  function saveResetState(s) { try { localStorage.setItem(RESET_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
  function nextTrick() {
    var s = resetState();
    if (s.works) return s.works;
    for (var i = 0; i < RESET_TRICKS.length; i++) if (s.failed.indexOf(RESET_TRICKS[i]) === -1) return RESET_TRICKS[i];
    return null; // all failed → page refresh
  }
  function trickResult(trick, worked) {
    if (!trick) return;
    var s = resetState();
    if (worked) { if (s.works !== trick) log('audio reset "' + trick + '" WORKS; keeping it'); s.works = trick; }
    else {
      log('audio reset "' + trick + '" did not help');
      if (s.works === trick) s.works = null;
      if (s.failed.indexOf(trick) === -1) s.failed.push(trick);
      if (!nextTrickAfter(s)) log('all audio resets failed; using page refresh from now on');
    }
    saveResetState(s);
  }
  function nextTrickAfter(s) {
    for (var i = 0; i < RESET_TRICKS.length; i++) if (s.failed.indexOf(RESET_TRICKS[i]) === -1) return RESET_TRICKS[i];
    return null;
  }
  function releaseHeldStream() {
    if (heldStream) { heldStream.getTracks().forEach(function (t) { t.stop(); }); heldStream = null; log('mic warm-up stream released'); }
  }
  var tickCtx = null;
  // Run a trick, then call done(). Never blocks for long.
  function runTrick(trick, done) {
    var called = false;
    var go = function (why) { if (called) return; called = true; log('reset ' + trick + ': ' + why); done(); };
    setTimeout(function () { go('timeout'); }, 2500);
    try {
      if (trick === 'mic-warmup') {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return go('no getUserMedia');
        navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
          releaseHeldStream(); heldStream = stream; go('mic open');
        }, function (err) { go('getUserMedia failed: ' + (err && err.name)); });
      } else if (trick === 'tick') {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return go('no AudioContext');
        tickCtx = tickCtx || new AC();
        var ctx = tickCtx;
        (ctx.state === 'suspended' ? ctx.resume() : Promise.resolve()).then(function () {
          var osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.frequency.value = 880; gain.gain.value = 0.06;
          osc.connect(gain); gain.connect(ctx.destination);
          osc.start(); osc.stop(ctx.currentTime + 0.06);
          osc.onended = function () { setTimeout(function () { go('tick played'); }, 250); };
        }, function () { go('resume failed'); });
      } else if (trick === 'speak') {
        if (!window.speechSynthesis) return go('no speechSynthesis');
        var u = new SpeechSynthesisUtterance('Go');
        u.lang = 'en-AU'; u.rate = 1.3; u.volume = 0.7;
        u.onend = function () { setTimeout(function () { go('spoke'); }, 400); };
        u.onerror = function (e) { go('speak error ' + (e && e.error)); };
        speechSynthesis.cancel(); speechSynthesis.speak(u);
      } else go('unknown');
    } catch (e) { go('threw ' + (e && e.name)); }
  }

  function oneShotMode() {
    if (appleTouch) return !nextTrick();
    try { return localStorage.getItem(ONE_SHOT_KEY) === '1'; } catch (e) { return false; }
  }

  var current = null;         // { r, n, ended, endedAt } — the newest recognizer
  var instanceCount = 0;
  var lastEndedAt = 0;
  var session = 0;            // id of the live session (0 = idle)
  var sessionSeq = 0;         // ever-increasing, so old recognizers can't touch new sessions
  var listening = false, finalText = '', interimText = '', lastError = '', heardSpeech = false;
  var timers = {};

  // ---- voice log (for diagnosing device-specific bugs)
  var VLOG_KEY = 'liftlog.voicelog';
  var vlog = (function () { try { return JSON.parse(localStorage.getItem(VLOG_KEY)) || []; } catch (e) { return []; } })();
  vlog.push('--- app opened ' + new Date().toLocaleString('en-AU') + ' ---');
  var vlogT0 = Date.now();
  function log(msg) {
    var t = ((Date.now() - vlogT0) / 1000).toFixed(2);
    vlog.push(t + 's  ' + (session ? '#' + session + ' ' : '') + msg);
    if (vlog.length > 300) vlog.shift();
    try { localStorage.setItem(VLOG_KEY, JSON.stringify(vlog)); } catch (e) { /* non-critical */ }
  }
  function voiceLogText() {
    var standalone = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    var ver = (document.querySelector('.version') || {}).textContent || '';
    return ['Lift Log voice log (' + ver.split('·')[0].trim() + ')', 'UA: ' + navigator.userAgent, 'Home-screen app: ' + standalone,
      'Mic mode: ' + (framesActive ? 'iframe (one document per recording)' : 'page refresh'),
      'API: ' + (window.SpeechRecognition ? 'SpeechRecognition' : window.webkitSpeechRecognition ? 'webkitSpeechRecognition' : 'none'),
      ''].concat(vlog).join('\n');
  }

  function clearTimers() { Object.keys(timers).forEach(function (k) { clearTimeout(timers[k]); }); timers = {}; }
  function later(name, ms, fn) { clearTimeout(timers[name]); timers[name] = setTimeout(fn, ms); }

  function setListening(on) {
    listening = on;
    var mic = $('mic');
    mic.classList.toggle('listening', on);
    mic.setAttribute('aria-pressed', String(on));
    mic.setAttribute('aria-label', on ? 'Stop listening' : 'Start listening');
  }

  // Status line above the words: what the mic is doing right now.
  function voiceStatus(text, kind) {
    var el = $('voice-status');
    el.textContent = text || '';
    el.className = 'voice-status' + (kind ? ' ' + kind : '');
    el.hidden = !text;
  }

  // Live words as they are recognised.
  function showWords(text, live) {
    var t = $('transcript');
    t.textContent = text;
    t.classList.toggle('live', !!live);
  }

  // What the app understood so far, e.g. "Squat · 60 kg × 8".
  function describeParse(text) {
    var r = parse(text);
    if (r.intent === 'undo') return 'Undo last set';
    if (r.intent === 'history') {
      var histFor = r.exercise || contextExercise();
      return 'History: ' + (histFor || 'last exercise');
    }
    if (r.intent === 'tips') {
      var tipsFor = r.exercise || contextExercise();
      return tipsFor ? 'Form tips: ' + tipsFor : 'Form tips: which exercise?';
    }
    var ex = r.exercise;
    if (!ex) { var l = lastSet(); ex = l ? l.exercise + ' (last)' : null; }
    var parts = [ex || 'Exercise?'];
    var unit = r.unit === 'sec' ? ' s' : ' reps';
    if (r.weightKg != null) parts.push(r.weightKg > 0 ? fmtNum(r.weightKg) + ' kg' : 'bodyweight');
    if (r.reps != null) parts.push(fmtNum(r.reps) + unit);
    if (r.sets > 1) parts.push(r.sets + ' sets');
    if (!r.exercise && r.weightKg == null && r.reps == null) return '';
    return parts.join(' · ');
  }
  function showPreview(text) {
    var d = text ? describeParse(text) : '';
    $('parse-preview').textContent = d ? '→ ' + d : '';
    $('parse-preview').hidden = !d;
  }

  function showFallback(reason) {
    $('fallback').hidden = false;
    $('fallback-hint').hidden = false;
    if (reason) $('fallback-hint').textContent = reason;
    showWords('Tap the box, then the keyboard mic, and speak.');
  }

  function setupVoice() {
    if (!Recognition) { log('no SpeechRecognition API'); showFallback(); return; }
    if (framesUsable()) { setupFrames(); return; }
    log('using page-refresh mic mode');
    $('mic').addEventListener('click', function () {
      log('tap (' + (listening ? 'stop' : 'start') + ')');
      if (listening) stopListening(); else startListening();
    });
  }

  // Is this enough to act on? Tips/history/undo always; a log needs an exercise
  // (said, or the last one) and reps/seconds.
  function commandComplete(text) {
    if (!text) return false;
    var r = parse(text);
    if (r.intent !== 'log') return true; // tips / history / undo
    var ex = r.exercise || (lastSet() && lastSet().exercise);
    return !!ex && r.reps != null;
  }

  // Words from earlier segments of the same command (Safari stopped mid-command
  // and we started listening again).
  var carry = '';
  var sessionStartedAt = 0;
  var segments = 0;
  var userFinished = false;
  // Drop the words said before a takeover from Safari's (cumulative) result.
  function stripPrefix(full, prefix) {
    full = String(full || '').trim(); prefix = String(prefix || '').trim();
    if (!prefix) return full;
    var norm = function (s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, ''); };
    if (norm(full).indexOf(norm(prefix)) === 0) {
      // Walk words until the normalised prefix is consumed.
      var words = full.split(/\s+/), need = norm(prefix).length, got = 0, i = 0;
      while (i < words.length && got < need) { got += norm(words[i]).length; i++; }
      return words.slice(i).join(' ');
    }
    return full.split(/\s+/).slice(prefix.split(/\s+/).length).join(' ');
  }
  function joined(a, b) { return (String(a || '') + ' ' + String(b || '')).replace(/\s+/g, ' ').trim(); }

  function makeRecognizer() {
    var entry = { r: new Recognition(), n: ++instanceCount, ended: false, endedAt: 0, session: session };
    var r = entry.r;
    r.lang = 'en-AU';
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    var tag = ' [r' + entry.n + ']';
    // UI handlers only act for the recognizer made for the session that's live now
    // (an older one can still be finishing in the background).
    var live = function () { return session !== 0 && entry === current && entry.session === session; };

    r.onstart = function () {
      log('onstart' + tag);
      if (!live()) return;
      clearTimeout(timers.start);
      voiceStatus(entry.continuation ? 'Keep going' : 'Listening', 'live');
      later('max', MAX_SESSION, function () { log('max session reached'); softFinish('max'); });
      if (entry.continuation) {
        // Listening again after a mid-command pause: no more words → use what we have.
        later('deaf', CONTINUE_WAIT, function () {
          if (session && entry === current && !entry.heard) { log('no more words; finishing with what was said'); finish('done'); }
        });
      } else later('deaf', DEAF_HINT, function () {
        if (session && !finalText && !interimText) { log('nothing heard after ' + DEAF_HINT + 'ms'); lastError = 'deaf'; finish('deaf');
          try { localStorage.setItem(ONE_SHOT_KEY, '1'); } catch (e) { /* ignore */ }
          if (entry.afterEarlyStop) {
            // Deaf because the previous recording was cut short, not because the trick failed.
            log('deaf after an early stop; from now on the page refreshes after early stops');
            try { localStorage.setItem(EARLY_KEY, '1'); } catch (e) { /* ignore */ }
          } else if (trickInUse) {
            // A long silence looks the same as a deaf mic, so only give up on a
            // trick that has worked before after two deaf recordings in a row.
            var st = resetState();
            st.deafStreak = (st.deafStreak || 0) + 1; saveResetState(st);
            if (st.works !== trickInUse || st.deafStreak >= 2) trickResult(trickInUse, false);
            else log('one deaf recording with a known-good trick; keeping it for now');
          }
          trickInUse = null; releaseHeldStream();
          freshPage('deaf', 'Safari’s mic stopped hearing, so it was reset. Tap to try again.'); }
      });
    };
    r.onaudiostart = function () { log('onaudiostart' + tag); };
    r.onsoundstart = function () { log('onsoundstart' + tag); };
    r.onspeechstart = function () { log('onspeechstart' + tag); if (live()) { heardSpeech = true; voiceStatus('Hearing', 'live'); } };
    r.onspeechend = function () { log('onspeechend' + tag); };
    r.onaudioend = function () { log('onaudioend' + tag); };
    r.onnomatch = function () { log('onnomatch' + tag); };
    r.onresult = function (ev) {
      // Rebuild from the full results list: iOS sometimes resends earlier results.
      var fin = '', inter = '';
      for (var i = 0; i < ev.results.length; i++) {
        var res = ev.results[i];
        if (res.isFinal) fin += res[0].transcript + ' ';
        else inter += res[0].transcript + ' ';
      }
      log('onresult' + tag + ' final="' + fin.trim() + '" interim="' + inter.trim() + '"');
      // iOS sometimes repeats the final words as interim too ("Scott" / "Scott").
      if (inter.trim() && fin.trim() && fin.trim().toLowerCase().slice(-inter.trim().length) === inter.trim().toLowerCase()) inter = '';
      entry.lastRaw = joined(fin, inter);
      if (!live()) return; // late result after we already processed the command
      if (entry.trick && (fin + inter).trim() && !entry.trickCredited) {
        entry.trickCredited = true; trickResult(entry.trick, true);
        var st = resetState(); if (st.deafStreak) { st.deafStreak = 0; saveResetState(st); }
      }
      if (entry.adoptPrefix != null) {
        // This recognizer was taken over by a new recording: keep only what
        // was said after the tap (Safari keeps the earlier words in its result).
        var after = stripPrefix(joined(fin, inter), entry.adoptPrefix);
        if (inter.trim()) { fin = ''; inter = after; } else { fin = after; inter = ''; }
        if (!after) return;
      }
      if ((fin + inter).trim()) entry.heard = true;
      finalText = joined(carry, fin); interimText = inter;
      var text = joined(finalText, inter);
      if (text) {
        clearTimeout(timers.deaf);
        voiceStatus('Hearing', 'live');
        showWords(text, true);
        showPreview(text);
        if (userFinished) { voiceStatus('Working', 'live'); later('tapGrace', 450, finishTapGrace); return; }
        var complete = commandComplete(text);
        if (fin.trim() && !inter.trim()) {
          // Safari's final result for this segment. Complete → done; otherwise
          // keep listening (handled when this segment ends).
          if (complete) later('soft', 250, function () { softFinish('final'); });
          else clearTimeout(timers.soft);
        } else {
          // Pause without a final result: quick if complete, patient if not.
          later('soft', complete ? SOFT_COMMIT : PAUSE_INCOMPLETE, function () { log('pause, processing'); softFinish('pause'); });
        }
      }
    };
    r.onerror = function (ev) {
      log('onerror' + tag + ' ' + (ev && ev.error) + (ev && ev.message ? ' (' + ev.message + ')' : ''));
      if (!live()) return;
      lastError = (ev && ev.error) || 'unknown';
      if (lastError === 'not-allowed' || lastError === 'service-not-allowed') {
        showFallback('Microphone access is blocked. Allow it in Settings › Safari › Microphone, or use the box above.');
      } else if (lastError === 'network') {
        showFallback('Voice needs a connection. Use the keyboard mic in the box above.');
      }
      later('errEnd', END_GRACE, function () { log('no end after error'); finish('error'); });
    };
    r.onend = function () {
      entry.ended = true; entry.endedAt = Date.now(); lastEndedAt = entry.endedAt;
      log('onend' + tag);
      if (entry === current) clearTimeout(timers.errEnd); // it did end; cancel the "no end after error" fallback
      if (entry.trick) { releaseHeldStream(); }
      if (live() && entry.adoptPrefix != null && !entry.heard) {
        // Took over a recognizer that then ended before you spoke: start a fresh one
        // (it ended naturally, so the audio-reset trick works).
        log('taken-over recognizer ended before new words; starting a fresh one');
        launchRecognizer(session, appleTouch ? nextTrick() : null, false);
        if (oneShotMode()) freshPageSoon('recognizer ended');
        return;
      }
      if (live() && !joined(finalText, interimText) && !userFinished &&
          (lastError === '' || lastError === 'no-speech' || lastError === 'aborted') &&
          Date.now() - sessionStartedAt < DEAF_HINT - 1500 && (!appleTouch || !!nextTrick())) {
        // Safari stopped waiting before you started speaking: keep listening.
        log('Safari stopped before you spoke; listening again');
        lastError = '';
        launchRecognizer(session, appleTouch ? nextTrick() : null, false);
        if (oneShotMode()) freshPageSoon('recognizer ended');
        return;
      }
      if (live()) {
        var soFar = joined(finalText, interimText);
        var canContinue = !userFinished && soFar && !commandComplete(soFar) && segments < MAX_CONTINUES &&
          (!appleTouch || !!nextTrick());
        if (canContinue) { continueListening(soFar); return; }
        finish('end');
      }
      if (oneShotMode()) freshPageSoon('recognizer ended');
    };
    log('created recognizer' + tag);
    return entry;
  }

  function startListening() {
    if (refreshPending) { log('tap ignored: page refreshing'); return; }
    if (session && userFinished) { log('tap during wrap-up: finishing the last command first'); finishTapGrace(); }
    var trick = (appleTouch && needsFreshPage) ? nextTrick() : null;
    if (needsFreshPage && oneShotMode()) {
      // Couldn't refresh automatically (e.g. you were typing): do it now; tap again after.
      log('page already used its dictation; refreshing before listening');
      voiceStatus('Getting the mic ready…', 'live');
      freshPage('tap after used page', 'Mic ready. Tap to speak.');
      return;
    }
    needsFreshPage = true;
    clearTimers();
    finalText = ''; interimText = ''; lastError = ''; heardSpeech = false;
    carry = ''; segments = 0; userFinished = false;
    session = ++sessionSeq;
    sessionStartedAt = Date.now();
    var mySession = session;

    // You tapped to finish early last time, so Safari is still listening on that
    // recognizer. Take it over for this recording instead of starting another
    // (stopping or overlapping recognizers is what deafens Safari's mic).
    if (current && !current.ended && current.adoptable) {
      var r0 = current;
      r0.adoptable = false;
      r0.session = mySession;
      r0.adoptPrefix = r0.lastRaw || '';   // ignore everything heard before this tap
      r0.heard = false;
      r0.continuation = false;
      log('taking over the recognizer that is still listening' + (r0.adoptPrefix ? ' (ignoring "' + r0.adoptPrefix + '")' : ''));
      setListening(true);
      voiceStatus('Listening', 'live');
      showWords('', true);
      showPreview('');
      later('max', MAX_SESSION, function () { log('max session reached'); softFinish('max'); });
      later('deaf', DEAF_HINT, function () {
        if (session === mySession && !r0.heard) { log('nothing new heard on the taken-over recognizer'); lastError = 'no-speech'; finish('no-speech'); }
      });
      return;
    }
    setListening(true);
    voiceStatus('Starting mic', 'live');
    showWords('', true);
    showPreview('');
    later('start', START_TIMEOUT + DRAIN_WAIT, function () {
      if (session !== mySession) return;
      log('start timeout'); lastError = 'start-timeout'; finish('start-timeout');
    });

    launchRecognizer(mySession, trick, false);
  }

  // Start a recognizer for this session: wait for the previous one to end, leave
  // a short gap, run the audio-reset trick if needed, then start().
  function launchRecognizer(mySession, trick, continuation) {
    // Let the previous recognizer finish on its own, then leave a short gap.
    var prev = current;
    var waited = 0;
    (function whenReady() {
      if (session !== mySession) return;
      if (prev && !prev.ended && waited < DRAIN_WAIT) {
        if (!waited) log('waiting for previous recognizer to end');
        waited += 100;
        timers.drain = setTimeout(whenReady, 100);
        return;
      }
      if (prev && !prev.ended) {
        if (appleTouch) {
          // Two recognizers at once breaks Safari's mic; take a fresh page instead.
          log('previous recognizer still running after ' + DRAIN_WAIT + 'ms; fresh page instead of overlapping');
          session = 0; clearTimers(); setListening(false);
          freshPage('previous recognizer stuck', 'Mic ready. Tap to speak.');
          return;
        }
        log('previous recognizer still running after ' + DRAIN_WAIT + 'ms; starting anyway');
      }
      var gap = RESTART_GAP - (Date.now() - lastEndedAt);
      if (gap > 0) { log('gap ' + gap + 'ms'); timers.gap = setTimeout(function () { if (session === mySession) launch(); }, gap); }
      else launch();
    })();

    function launch() {
      if (trick && !launch.didTrick) {
        launch.didTrick = true;
        trickInUse = trick;
        log('2nd+ dictation on this page: trying audio reset "' + trick + '"');
        runTrick(trick, function () { if (session === mySession) launch(); });
        return;
      }
      try {
        current = makeRecognizer();
        current.trick = trick;
        current.continuation = continuation;
        current.afterEarlyStop = !!(prev && prev.stoppedEarly);
        current.r.start(); log('start() ok' + (trick ? ' (after ' + trick + ')' : '') + (continuation ? ' [continuing]' : ''));
      } catch (e) {
        log('start() threw ' + (e && e.name));
        try {
          current = makeRecognizer();
          current.r.start(); log('retry start() ok');
        } catch (e2) {
          log('retry start() threw ' + (e2 && e2.name));
          lastError = (e2 && e2.name) || 'start-failed';
          finish('start-failed');
        }
      }
    }
  }

  // Safari stopped before the command was complete (you paused to think):
  // keep what you said and listen again on a fresh recognizer.
  function continueListening(soFar) {
    segments++;
    carry = soFar; finalText = soFar; interimText = '';
    log('command incomplete ("' + soFar + '"); listening for more (segment ' + (segments + 1) + ')');
    voiceStatus('Keep going', 'live');
    showWords(soFar, true); showPreview(soFar);
    clearTimeout(timers.soft);
    var trick = appleTouch ? nextTrick() : null;
    var mySession = session;
    later('start', START_TIMEOUT + DRAIN_WAIT, function () {
      if (session === mySession) { log('continuation never started; finishing with what was said'); finish('done'); }
    });
    launchRecognizer(session, trick, true);
  }

  // Tap while listening, a pause, or the time limit: use what we have now.
  // Deliberately does NOT call stop()/abort() (that breaks later sessions on iOS).
  function softFinish(reason) { finish(reason); }
  function stopListening() {
    log('tap to finish');
    if (userFinished && session) { finishTapGrace(); return; } // second tap: finish now
    userFinished = true;
    var r = current;
    var hasWords = !!joined(finalText, interimText);
    if (session && hasWords && r && !r.ended) {
      // Safari's text lags your voice by ~0.5 s: wait briefly for the last words.
      // The mic looks idle straight away, so a tap now starts the next recording.
      setListening(false);
      voiceStatus('Working', 'live');
      clearTimeout(timers.soft); clearTimeout(timers.deaf);
      later('tapGrace', TAP_GRACE, finishTapGrace);
      later('tapHard', TAP_GRACE_MAX, finishTapGrace);
      return;
    }
    finishTapGrace();
  }

  // End the recording after a tap. Never stop() Safari (that deafens the next
  // recording on iOS): leave it listening so the next tap can take it over.
  function finishTapGrace() {
    if (!session) return;
    clearTimeout(timers.tapGrace); clearTimeout(timers.tapHard);
    if (current && !current.ended) current.adoptable = true;
    softFinish('tap');
  }



  var ERROR_TEXT = {
    'no-speech': 'Didn’t hear anything. Tap the mic and try again.',
    'audio-capture': 'Couldn’t use the microphone. Tap to try again.',
    'not-allowed': 'Microphone access is blocked.',
    'service-not-allowed': 'Microphone access is blocked.',
    'network': 'Voice needs a connection.',
    'start-timeout': 'The mic didn’t start. Tap to try again.',
    'deaf': 'Safari’s mic isn’t hearing anything. Tap the mic to try again.',
    'aborted': 'Stopped. Tap the mic to try again.'
  };

  // Idempotent: ends the current session in the UI and processes the words.
  function finish(reason) {
    if (!session) return;
    log('finish: ' + reason);
    session = 0;
    clearTimers();
    setListening(false);

    var text = (finalText + ' ' + interimText).replace(/\s+/g, ' ').trim();
    if (text) {
      voiceStatus('Heard', 'done');
      showWords('“' + text + '”');
      showPreview('');
      handleCommand(text);
    } else {
      voiceStatus(ERROR_TEXT[lastError] || (lastError ? 'Voice error (' + lastError + '). Tap to try again.' : 'Didn’t hear anything. Tap the mic and try again.'), 'error');
      showWords('');
      showPreview('');
    }
  }

  // ---- mic in iframes: one fresh document per recording, no app refresh
  //
  // Safari allows one working dictation per document. Each recording runs in a
  // tiny invisible same-origin iframe (voice.html) laid over the mic button; the
  // tap lands inside it, it records once and posts the words here, and we
  // reload it in the background while the second iframe takes the next tap.
  // If iframes go deaf too (the bug would then be tab-wide), fall back to
  // refreshing the whole page after each recording.
  var FRAME_FAIL_KEY = 'liftlog.voiceFramesFailed';
  var frames = [];
  var framesActive = false;
  var activeFrame = null;
  var frameDeafRun = 0;

  function framesUsable() {
    if (!window.postMessage || location.protocol === 'file:') return false;
    // iPhone voice logs (v1.11) proved the limit is per tab, not per document:
    // iframes go deaf too. Use page refresh there from the start.
    if (appleTouch) return false;
    try { return localStorage.getItem(FRAME_FAIL_KEY) !== '1'; } catch (e) { return true; }
  }

  function setupFrames() {
    framesActive = true;
    var wrap = $('mic-wrap');
    $('mic').classList.add('mic-visual');
    $('mic').setAttribute('tabindex', '-1');
    $('mic').setAttribute('aria-hidden', 'true');
    ['a', 'b'].forEach(function (id) {
      var el = document.createElement('iframe');
      el.className = 'mic-frame';
      el.title = 'Microphone';
      el.setAttribute('allow', 'microphone');
      el.src = 'voice.html#' + id;
      wrap.appendChild(el);
      frames.push({ id: id, el: el, state: 'loading' });
    });
    window.addEventListener('message', onFrameMessage);
    // Only reachable when no iframe is ready yet (they cover the button otherwise).
    $('mic').addEventListener('click', function () {
      if (!framesActive) return;
      log('tap before a mic frame was ready');
      voiceStatus('Getting the mic ready… tap again in a moment.', 'live');
    });
    log('using iframe mic mode');
    // If neither frame reports ready (e.g. blocked), use the page-level mic instead.
    setTimeout(function () {
      if (!frames.some(function (f) { return f.state !== 'loading'; })) {
        log('mic frames never became ready; falling back');
        teardownFrames();
        $('mic').addEventListener('click', function () { if (listening) stopListening(); else startListening(); });
      }
    }, 8000);
  }

  function teardownFrames() {
    framesActive = false;
    frames.forEach(function (f) { f.el.remove(); });
    frames = []; activeFrame = null;
    window.removeEventListener('message', onFrameMessage);
    $('mic').classList.remove('mic-visual');
    $('mic').removeAttribute('tabindex');
    $('mic').removeAttribute('aria-hidden');
  }

  // Exactly one ready frame takes taps; the other is the spare (or reloading).
  function promoteFrame() {
    if (activeFrame && (activeFrame.state === 'ready' || activeFrame.state === 'active')) return;
    activeFrame = null;
    for (var i = 0; i < frames.length; i++) if (frames[i].state === 'ready') { activeFrame = frames[i]; break; }
    frames.forEach(function (f) { f.el.classList.toggle('on', f === activeFrame); });
    $('mic-wrap').classList.toggle('has-frame', !!activeFrame);
  }

  function retireFrame(f) {
    f.state = 'loading';
    f.el.classList.remove('on');
    if (activeFrame === f) activeFrame = null;
    promoteFrame();
    try { f.el.contentWindow.location.reload(); } catch (e) { f.el.src = 'voice.html#' + f.id; }
  }

  function onFrameMessage(ev) {
    var m = ev.data;
    if (ev.origin !== location.origin || !m || !m.liftVoice) return;
    var f = null;
    for (var i = 0; i < frames.length; i++) if (frames[i].id === m.frame) f = frames[i];
    if (!f) return;
    switch (m.type) {
      case 'log': log('[' + f.id + '] ' + m.msg); break;
      case 'ready': f.state = 'ready'; log('[' + f.id + '] ready'); promoteFrame(); break;
      case 'starting':
        f.state = 'active';
        setListening(true);
        voiceStatus('Starting mic', 'live');
        showWords('', true); showPreview('');
        break;
      case 'listening': voiceStatus('Listening', 'live'); break;
      case 'speech': voiceStatus('Hearing', 'live'); break;
      case 'words':
        voiceStatus('Hearing', 'live');
        showWords(m.text, true); showPreview(m.text);
        break;
      case 'stopping': voiceStatus('Working', 'live'); break;
      case 'end':
        log('[' + f.id + '] end: ' + m.reason + (m.error ? ' (' + m.error + ')' : '') + ' text="' + (m.text || '') + '"');
        setListening(false);
        retireFrame(f);
        if (m.text) {
          frameDeafRun = 0;
          voiceStatus('Heard', 'done');
          showWords('“' + m.text + '”'); showPreview('');
          handleCommand(m.text);
        } else {
          var deafish = !m.error || m.error === 'deaf' || m.error === 'no-speech' || m.error === 'aborted';
          if (deafish) frameDeafRun++;
          showWords(''); showPreview('');
          if (frameDeafRun >= 2) {
            // Fresh documents are deaf too, so the bug is tab-wide: switch to page refresh.
            log('two deaf iframe recordings in a row; switching to page-refresh mic mode');
            try { localStorage.setItem(FRAME_FAIL_KEY, '1'); } catch (e) { /* ignore */ }
            freshPage('iframes deaf', 'Switched to a more reliable mic mode. Tap to try again.');
            return;
          }
          voiceStatus(deafish ? 'Didn’t hear anything. Tap the mic and try again.' : (ERROR_TEXT[m.error] || 'Voice error (' + m.error + '). Tap to try again.'), 'error');
        }
        break;
    }
  }

  // ---- fresh page after each recording (one-shot mode)
  var RESTORE_KEY = 'liftlog.restore';

  function freshPageSoon(why) {
    if (refreshPending) return;
    // Don't yank the page while you're typing into the log card; refresh on your next mic tap instead.
    var el = document.activeElement;
    if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) { log('typing; will refresh on next tap (' + why + ')'); return; }
    setTimeout(function () {
      var el2 = document.activeElement;
      if (el2 && /^(INPUT|SELECT|TEXTAREA)$/.test(el2.tagName)) { log('typing; will refresh on next tap'); return; }
      freshPage(why);
    }, 150);
  }

  function freshPage(why, statusText) {
    if (refreshPending) return;
    refreshPending = true;
    log('fresh page for next recording (' + why + ')');
    snapshotUI(statusText);
    location.reload();
  }

  function snapshotUI(statusText) {
    var st = $('voice-status');
    var snap = {
      t: Date.now(), tab: currentTab, hist: historyExercise, y: $('views').scrollTop,
      confirm: $('confirm').hidden ? null : {
        ex: $('c-exercise').value, w: $('c-weight').value, r: $('c-reps').value, s: $('c-sets').value,
        unit: pending ? pending.unit : 'reps'
      },
      sheet: $('sheet').hidden || $('sheet').classList.contains('closing') ? null : { mode: sheetMode, ex: sheetExercise, scroll: $('sheet-body').scrollTop },
      status: statusText ? { text: statusText, cls: 'voice-status done' } : (st.hidden ? null : { text: st.textContent, cls: st.className }),
      words: $('transcript').textContent,
      preview: $('parse-preview').hidden ? '' : $('parse-preview').textContent,
      toast: $('toast').hidden ? null : $('toast').innerHTML
    };
    try { sessionStorage.setItem(RESTORE_KEY, JSON.stringify(snap)); } catch (e) { /* ignore */ }
  }

  function restoreUI() {
    var snap;
    try { snap = JSON.parse(sessionStorage.getItem(RESTORE_KEY)); sessionStorage.removeItem(RESTORE_KEY); } catch (e) { snap = null; }
    if (!snap || Date.now() - snap.t > 20000) return false;
    document.documentElement.classList.add('no-anim');
    if (snap.hist) historyExercise = snap.hist;
    showTab(snap.tab || 'log');
    if (snap.confirm) {
      openConfirm({
        exercise: snap.confirm.ex,
        weightKg: snap.confirm.w === '' ? null : parseFloat(snap.confirm.w),
        reps: snap.confirm.r === '' ? null : parseFloat(snap.confirm.r),
        sets: parseInt(snap.confirm.s, 10) || 1,
        unit: snap.confirm.unit
      });
      if (snap.tab && snap.tab !== 'log') showTab(snap.tab);
    }
    if (snap.sheet) {
      if (snap.sheet.mode === 'voicelog') openVoiceLog();
      else if (snap.sheet.ex) openTips(snap.sheet.ex);
      $('sheet-body').scrollTop = snap.sheet.scroll || 0;
    }
    if (snap.status) { var st = $('voice-status'); st.textContent = snap.status.text; st.className = snap.status.cls; st.hidden = false; }
    if (snap.words) showWords(snap.words);
    if (snap.preview) { $('parse-preview').textContent = snap.preview; $('parse-preview').hidden = false; }
    if (snap.toast) toast(snap.toast, 1800);
    $('views').scrollTop = snap.y || 0;
    setTimeout(function () { document.documentElement.classList.remove('no-anim'); }, 400);
    log('screen restored after fresh page');
    return true;
  }

  // ---- stop listening when the app goes to the background
  // (minimised, switched away from, or the phone locked): end the recording,
  // release the microphone and stop Safari's recognizer, so nothing keeps
  // recording while you're not looking at the app.
  function stopAllListening(why) {
    var wasLive = !!session;
    if (session) { userFinished = true; log('app hidden (' + why + '): finishing recording'); finish('hidden'); }
    releaseHeldStream();
    if (current && !current.ended) {
      try { current.r.abort(); log('recognizer aborted (' + why + ')'); } catch (e) { /* ignore */ }
    }
    if (tickCtx && tickCtx.state === 'running') { try { tickCtx.suspend(); } catch (e) { /* ignore */ } }
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    if (framesActive) frames.forEach(function (f) {
      try { f.el.contentWindow.postMessage({ liftVoiceCmd: 'finish' }, location.origin); } catch (e) { /* ignore */ }
    });
    return wasLive;
  }
  // iOS tears down the page's audio session in the background, so Safari's
  // recognizer is dead when you come back. If voice was used on this page, take
  // a fresh page right as you return (the screen is restored), so the next tap works.
  var leftWithVoiceUsed = false;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopAllListening('hidden');
      leftWithVoiceUsed = appleTouch && needsFreshPage;
    } else if (leftWithVoiceUsed) {
      leftWithVoiceUsed = false;
      log('back from background after using voice: fresh page');
      freshPage('returned to app');
    }
  });
  window.addEventListener('pagehide', function () { stopAllListening('pagehide'); });

  // Show the log in the bottom sheet, with a Copy button.
  function openVoiceLog() {
    sheetMode = 'voicelog';
    clearTimeout(sheetCloseTimer);
    var sheet = $('sheet');
    sheet.classList.remove('closing', 'dragging');
    $('sheet-panel').style.transform = '';
    $('sheet-group').textContent = 'Diagnostics';
    $('sheet-title').textContent = 'Voice log';
    $('sheet-body').innerHTML = '<p class="note">If voice misbehaves, try it, then copy this and send it to whoever is fixing the app.</p><pre class="vlog">' + esc(voiceLogText()) + '</pre>';
    $('sheet-log').textContent = 'Copy log';
    $('sheet-share').hidden = !navigator.share;
    sheet.hidden = false;
    $('sheet-body').scrollTop = 0;
    document.body.style.overflow = 'hidden';
  }

  function shareVoiceLog() {
    var text = voiceLogText();
    if (navigator.share) {
      navigator.share({ title: 'Lift Log voice log', text: text }).catch(function (err) {
        if (!err || err.name !== 'AbortError') copyVoiceLog();
      });
    } else {
      copyVoiceLog();
    }
  }

  function copyVoiceLog() {
    var text = voiceLogText();
    var done = function () { toast('Voice log copied. Paste it into your chat with Claude.', 3500); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    ta.remove();
  }

  // ---------------------------------------------------------------- render: Log

  var XICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

  var confirmingDelete = null; // id of the Today set showing "Delete this set?"
  function renderToday() {
    var tk = todayKey();
    var sets = state.sets.filter(function (s) { return dayKey(s.ts) === tk; }).sort(newestFirst);
    $('today-list').innerHTML = sets.map(function (s) {
      var time = new Date(s.ts).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
      var asking = s.id === confirmingDelete;
      return '<li class="set-item' + (asking ? ' asking' : '') + '">' +
        '<div class="set-main">' +
        '<span class="set-ex">' + esc(s.exercise) + '</span>' +
        '<span class="set-meta"><b>' + esc(setText(s)) + '</b> · ' + esc(time) + '</span></div>' +
        (asking
          ? '<button type="button" class="del-confirm" data-del="' + esc(s.id) + '">Delete</button>'
          : '<button type="button" class="del" data-ask="' + esc(s.id) + '" aria-label="Delete ' + esc(s.exercise) + ' ' + esc(setText(s)) + '">' + XICON + '</button>') +
        '</li>';
    }).join('');
    $('today-empty').hidden = sets.length > 0;
    $('today-label').textContent = '';
    if (typeof renderAccount === 'function' && $('account')) renderAccount();
    renderWeek();
  }

  // ---------------------------------------------------------------- week strip

  var weekdayFmt;
  try { weekdayFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short' }); }
  catch (e) { weekdayFmt = new Intl.DateTimeFormat('en-AU', { weekday: 'short' }); }
  var WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  function renderWeek() {
    var now = Date.now();
    var dow = WEEKDAYS.indexOf(weekdayFmt.format(new Date(now)).slice(0, 3)); // 0 = Monday
    if (dow < 0) dow = (new Date(now).getDay() + 6) % 7;
    var trained = {};
    state.sets.forEach(function (s) { trained[dayKey(s.ts)] = 1; });
    var count = 0, html = '';
    for (var i = 0; i < 7; i++) {
      // Noon-anchored so daylight-saving shifts never skip or repeat a day.
      var key = dayKey(now + (i - dow) * 864e5);
      var done = !!trained[key];
      if (done) count++;
      var cls = 'wd' + (done ? ' done' : '') + (i === dow ? ' today' : '') + (i > dow ? ' future' : '');
      html += '<span class="' + cls + '"><b>' + 'MTWTFSS'[i] + '</b><i></i></span>';
    }
    var label = count + (count === 1 ? ' training day' : ' training days') + ' this week';
    document.querySelectorAll('.week').forEach(function (el) {
      el.innerHTML = html;
      el.setAttribute('aria-label', label);
      el.title = label;
    });
  }

  // ---------------------------------------------------------------- render: History

  var historyExercise = null, historySuggestion = null;

  function openHistory(name) {
    if (name) historyExercise = name;
    closeTips(true);
    showTab('history');
  }

  function renderHistory() {
    var sel = $('h-exercise');
    fillExerciseSelect(sel, { grouped: true });
    if (!historyExercise) { var l = lastSet(); historyExercise = l ? l.exercise : DATA.exercises[0].name; }
    sel.value = historyExercise;
    if (sel.value !== historyExercise) { historyExercise = sel.options[0].value; sel.value = historyExercise; }

    var name = historyExercise;
    var all = setsFor(name);
    var kind = metricKind(name, all);
    var sessions = sessionsFor(name);
    var unitLabel = kind === 'weight' ? 'kg' : kind === 'sec' ? 's' : 'reps';

    // Stats
    var statsHtml = '';
    if (!sessions.length) {
      statsHtml = stat('Personal best', '—', '') + stat('Last session', '—', '') + stat('4 weeks', '—', '');
    } else {
      var pb;
      if (kind === 'weight') {
        pb = all.reduce(function (a, s) { return (s.weightKg > a.weightKg || (s.weightKg === a.weightKg && s.reps > a.reps)) ? s : a; });
        var bestE = all.reduce(function (m, s) { return Math.max(m, e1rm(s)); }, 0);
        statsHtml += stat('Personal best', fmtNum(pb.weightKg) + ' kg', '× ' + fmtNum(pb.reps) + ' · e1RM ' + fmtNum(Math.round(bestE * 10) / 10));
      } else {
        pb = all.reduce(function (a, s) { return s.reps > a.reps ? s : a; });
        statsHtml += stat('Personal best', fmtNum(pb.reps) + ' ' + unitLabel, shortDate(pb.ts));
      }
      var last = sessions[sessions.length - 1];
      var lb = sessionBest(last, kind);
      statsHtml += stat('Last session', fmtNum(lb.top) + ' ' + unitLabel, shortDate(last.ts) + ' · ' + last.sets.length + (last.sets.length === 1 ? ' set' : ' sets'));

      var cutoff = Date.now() - 28 * 864e5;
      var base = null;
      for (var i = sessions.length - 1; i >= 0; i--) { if (sessions[i].ts <= cutoff) { base = sessions[i]; break; } }
      if (!base) base = sessions.filter(function (s) { return s.ts > cutoff; })[0];
      if (base && base !== last) {
        var d = lb.top - sessionBest(base, kind).top;
        var sign = d > 0 ? '+' : d < 0 ? '−' : '±';
        statsHtml += stat('4 weeks', '<span class="' + (d > 0 ? 'up' : '') + '">' + sign + fmtNum(Math.abs(d)) + ' ' + unitLabel + '</span>', 'since ' + shortDate(base.ts));
      } else {
        statsHtml += stat('4 weeks', '—', 'needs 2 sessions');
      }
    }
    $('h-stats').innerHTML = statsHtml;

    // Next session suggestion
    var sug = sessions.length ? window.LiftProgress.suggestNext(name, sessions[sessions.length - 1].sets) : null;
    historySuggestion = sug;
    $('h-next').hidden = !sug;
    if (sug) {
      $('h-next-headline').textContent = sug.headline;
      $('h-next-reason').textContent = sug.reason;
    }

    // Chart
    var points = sessions.map(function (s) { var b = sessionBest(s, kind); return { t: s.ts, a: b.top, b: b.est }; });
    $('h-legend').innerHTML = kind === 'weight'
      ? '<span><i style="background:var(--accent)"></i>Top weight (kg)</span><span><i style="background:#9aa2b3"></i>Est. 1RM (kg)</span>'
      : '<span><i style="background:var(--accent)"></i>' + (kind === 'sec' ? 'Longest hold (s)' : 'Max reps') + '</span>';
    $('h-chart').innerHTML = lineChart(points, kind === 'weight');

    // Sessions
    $('h-sessions').innerHTML = sessions.slice().reverse().map(function (s) {
      return '<div class="session"><h3>' + esc(dayLabel(s.ts)) + '</h3><div class="chips">' +
        s.sets.map(function (x) {
          return '<span class="chip">' + esc(setText(x)) + '</span>';
        }).join('') + '</div></div>';
    }).join('');

    function stat(label, value, sub) {
      return '<div class="stat"><div class="stat-label">' + label + '</div><div class="stat-value">' + value + '</div><div class="stat-sub">' + esc(sub) + '</div></div>';
    }
  }

  // Small hand-rolled SVG line chart. points: [{t, a, b}]
  function lineChart(points, twoLines) {
    if (!points.length) return '<div class="chart-empty">No sets logged for this exercise yet.</div>';
    var W = 340, H = 200, L = 36, R = 34, T = 14, B = 26;
    var vals = [];
    points.forEach(function (p) { vals.push(p.a); if (twoLines) vals.push(p.b); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi === lo) { lo = Math.max(0, lo - 5); hi = hi + 5; }
    var pad = (hi - lo) * 0.1; lo = Math.max(0, lo - pad); hi = hi + pad;
    var step = niceStep((hi - lo) / 4);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;

    var t0 = points[0].t, t1 = points[points.length - 1].t;
    var x = function (t) { return points.length === 1 ? (L + (W - R)) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R); };
    var y = function (v) { return T + (1 - (v - lo) / (hi - lo)) * (H - T - B); };

    var g = '';
    for (var v = lo; v <= hi + 1e-9; v += step) {
      g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>';
      g += '<text class="axis" x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + fmtNum(Math.round(v * 10) / 10) + '</text>';
    }
    g += '<text class="axis" x="' + L + '" y="' + (H - 6) + '">' + esc(shortDate(t0)) + '</text>';
    if (points.length > 1) g += '<text class="axis" x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end">' + esc(shortDate(t1)) + '</text>';

    function path(key) {
      return points.map(function (p, i) { return (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p[key]).toFixed(1); }).join(' ');
    }
    var out = g;
    if (twoLines) {
      out += '<path class="line l2" d="' + path('b') + '"/>';
      points.forEach(function (p) { out += '<circle class="dot2" r="3.5" cx="' + x(p.t) + '" cy="' + y(p.b) + '"/>'; });
    }
    out += '<path class="line l1" d="' + path('a') + '"/>';
    points.forEach(function (p) { out += '<circle class="dot" r="4.5" cx="' + x(p.t) + '" cy="' + y(p.a) + '"/>'; });
    var lp = points[points.length - 1];
    out += '<text class="last" x="' + (x(lp.t) + 8) + '" y="' + (y(lp.a) + 4) + '">' + fmtNum(lp.a) + '</text>';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Progress chart">' + out + '</svg>';
  }
  function niceStep(raw) {
    if (!(raw > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(raw)));
    var f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }

  // ---------------------------------------------------------------- render: Plan

  var prefs = {};
  var TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

  function renderPlan() {
    var key = prefs.plan === 'ppl6' ? 'ppl6' : 'ul4';
    document.querySelectorAll('[data-plan]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.plan === key)); });
    var plan = DATA.plans[key];
    var tk = todayKey();
    var doneToday = {};
    state.sets.forEach(function (s) { if (dayKey(s.ts) === tk) doneToday[s.exercise] = 1; });

    $('plan-notes').innerHTML = plan.notes.map(function (n) { return '<p>' + esc(n) + '</p>'; }).join('');
    $('plan-days').innerHTML = plan.days.map(function (d) {
      return '<section class="card day"><div class="day-head"><h2>' + esc(d.name) + '</h2>' + (d.time ? '<span>' + esc(d.time) + '</span>' : '') + '</div><ul>' +
        d.exercises.map(function (x) {
          var done = !!doneToday[x];
          return '<li><button type="button" class="ex-row' + (done ? ' done' : '') + '" data-tips="' + esc(x) + '">' +
            '<span class="tick" aria-label="' + (done ? 'Logged today' : 'Not logged today') + '">' + (done ? TICK : '') + '</span>' +
            '<span class="name">' + esc(x) + '</span><span class="chev">' + CHEV + '</span></button></li>';
        }).join('') + '</ul></section>';
    }).join('');
  }

  function renderAll() {
    renderToday();
    if (currentTab === 'history') renderHistory();
    if (currentTab === 'plan') renderPlan();
  }

  // ---------------------------------------------------------------- backup

  function exportData() {
    var json = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), sets: state.sets }, null, 2);
    var name = 'liftlog-backup-' + todayKey() + '.json';
    var file;
    try { file = new File([json], name, { type: 'application/json' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Lift Log backup' }).catch(function (err) {
        if (err && err.name !== 'AbortError') download(json, name);
      });
    } else {
      download(json, name);
    }
  }
  function download(json, name) {
    var url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    toast('Backup downloaded');
  }

  function importFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        var incoming = Array.isArray(data) ? data : data && data.sets;
        if (!Array.isArray(incoming)) throw new Error('No sets found');
        var have = {};
        state.sets.forEach(function (s) { have[s.id] = 1; });
        var added = 0, skipped = 0;
        incoming.forEach(function (s) {
          if (!validSet(s)) { skipped++; return; }
          if (have[s.id]) return;
          have[s.id] = 1;
          delete state.deleted[s.id]; // an explicit restore wins over an old deletion
          state.sets.push({ id: s.id, exercise: s.exercise, weightKg: s.weightKg, reps: s.reps, unit: s.unit, ts: s.ts });
          added++;
        });
        save();
        renderAll();
        toast('Imported ' + added + ' new ' + (added === 1 ? 'set' : 'sets') + (skipped ? ' (' + skipped + ' invalid skipped)' : ''));
      } catch (e) {
        toast('That file isn’t a Lift Log backup', 3200);
      }
    };
    reader.onerror = function () { toast('Couldn’t read that file'); };
    reader.readAsText(file);
  }

  function clearAll() {
    if (!state.sets.length) return toast('Nothing to clear');
    var synced = !!(cloud.user);
    if (!confirm('Delete all ' + state.sets.length + ' sets from this phone' + (synced ? ' and from your account' : '') + '? Export a backup first if you want to keep them.')) return;
    var now = Date.now();
    state.sets.forEach(function (s) { state.deleted[s.id] = now; });
    state.sets = [];
    save();
    renderAll();
    toast('All data cleared');
  }

  // ---------------------------------------------------------------- account (Firebase, see cloud.js)

  var cloud = { state: 'starting', user: null };

  // Bridge used by cloud.js (an ES module that loads after this script).
  window.LiftApp = {
    getState: function () { return state; },
    // The account's sets are now the truth: replace ours (never calls save()).
    applyCloud: function (sets, opts) {
      var before = state.sets.map(function (s) { return s.id; }).sort().join('|');
      state.sets = sets;
      if (opts && opts.clearDeleted) state.deleted = {};
      saveLocal();
      if (sets.map(function (s) { return s.id; }).sort().join('|') !== before) renderAll();
    },
    onCloudStatus: function (st) {
      cloud = st;
      renderAccount();
    }
  };

  function renderAccount() {
    var st = cloud || {};
    var card = $('account');
    if (st.state === 'disabled') { card.hidden = true; $('signin-nudge').hidden = true; return; }
    card.hidden = false;
    var signedIn = !!st.user;
    $('account-out').hidden = signedIn;
    $('account-in').hidden = !signedIn;
    var msg = '';
    if (signedIn) {
      $('account-name').textContent = st.user.name || st.user.email;
      $('account-email').textContent = st.user.name ? st.user.email : '';
      var av = $('account-avatar');
      av.textContent = (st.user.name || st.user.email || '?').charAt(0).toUpperCase();
      msg = {
        syncing: 'Syncing…',
        saving: 'Saving to your account…',
        synced: 'All sets saved to your account',
        offline: 'Offline. Sets are saved on this phone and will sync when you’re back online.',
        error: st.message || 'Sync problem. Will retry.'
      }[st.state] || '';
    } else {
      msg = st.message || (st.state === 'signingIn' ? 'Waiting for Google…' : st.state === 'starting' ? '' : '');
    }
    $('account-status').textContent = msg;
    $('account-status').className = 'account-status ' + (st.state || '') + (st.message && !signedIn ? ' error' : '');
    $('local-note').textContent = signedIn
      ? 'Your sets are saved to your account and on this phone, so you can use Lift Log on any device.'
      : 'Your data lives only on this phone, in this browser. Sign in, or export a backup now and then.';
    // Gentle nudge on the Log tab once you've logged something while signed out.
    var nudgeOff = prefs.signinNudgeDismissed;
    $('signin-nudge').hidden = signedIn || nudgeOff || st.state === 'starting' || !state.sets.length;
  }

  function signIn() {
    if (!window.LiftCloud) { toast('Sign-in is still loading. Try again in a moment.'); return; }
    window.LiftCloud.signIn();
  }

    // ---------------------------------------------------------------- wiring

  function init() {
    load();
    prefs = loadPrefs();

    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { showTab(t.dataset.tab); });
    });

    $('fallback').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('fallback-input');
      var text = input.value;
      input.value = '';
      input.blur();
      showPreview('');
      if (text.trim()) showWords('“' + text.trim() + '”');
      handleCommand(text);
    });

    $('fallback-input').addEventListener('input', function () { showPreview(this.value.trim()); });

    $('confirm').addEventListener('submit', function (e) { e.preventDefault(); saveConfirm(); });
    $('c-cancel').addEventListener('click', closeConfirm);
    $('c-exercise').addEventListener('change', function () {
      var ex = EX_BY_NAME[this.value];
      setUnit(ex && ex.timed ? 'sec' : 'reps');
    });
    document.querySelectorAll('#confirm [data-unit]').forEach(function (b) {
      b.addEventListener('click', function () { setUnit(b.dataset.unit); });
    });

    $('sheet-close').addEventListener('click', closeTips);
    $('sheet-backdrop').addEventListener('click', closeTips);
    $('tips-recall').addEventListener('click', function () { if (prefs.lastTips) openTips(prefs.lastTips); });
    setupSheetDrag();
    $('sheet-log').addEventListener('click', function () {
      if (sheetMode === 'voicelog') { copyVoiceLog(); return; }
      var name = sheetExercise;
      closeTips(true);
      // Card already open for this exercise: keep what you'd entered.
      if (!$('confirm').hidden && $('c-exercise').value === name) {
        showTab('log');
        $('confirm').hidden = false;
        $('confirm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      var prev = setsFor(name).sort(newestFirst)[0];
      openConfirm({ exercise: name, weightKg: prev ? prev.weightKg : null, reps: prev ? prev.reps : null, unit: prev ? prev.unit : null, sets: 1 });
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('sheet').hidden) closeTips(); });

    // Delegated delete buttons (Today list and History chips)
    document.addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]');
      if (del) { confirmingDelete = null; deleteSet(del.dataset.del); return; }
      var ask = e.target.closest('[data-ask]');
      if (ask) {
        confirmingDelete = ask.dataset.ask; renderToday();
        // Change back to ✕ if not confirmed within a few seconds.
        clearTimeout(window.__delTimer);
        window.__delTimer = setTimeout(function () { if (confirmingDelete) { confirmingDelete = null; renderToday(); } }, 4000);
        return;
      }
      // Any other tap cancels a pending delete.
      if (confirmingDelete) { confirmingDelete = null; renderToday(); }
      var tip = e.target.closest('[data-tips]');
      if (tip) openTips(tip.dataset.tips);
    });

    $('voice-log-open').addEventListener('click', openVoiceLog);

    $('sheet-share').addEventListener('click', shareVoiceLog);
    $('h-next-tips').addEventListener('click', function () { openTips(historyExercise); });
    $('h-next-log').addEventListener('click', function () {
      var s = historySuggestion;
      openConfirm({ exercise: historyExercise, weightKg: s ? s.weightKg : null, reps: s ? s.repsLow : null, unit: s ? s.unit : null, sets: 1 });
    });
    $('h-exercise').addEventListener('change', function () { historyExercise = this.value; renderHistory(); });

    document.querySelectorAll('[data-plan]').forEach(function (b) {
      b.addEventListener('click', function () { prefs.plan = b.dataset.plan; savePrefs(prefs); renderPlan(); });
    });

    $('export').addEventListener('click', exportData);
    $('import').addEventListener('click', function () { $('import-file').click(); });
    $('import-file').addEventListener('change', function () {
      if (this.files && this.files[0]) importFile(this.files[0]);
      this.value = '';
    });
    $('clear').addEventListener('click', clearAll);

    // Re-render when returning to the app (date may have rolled over).
    document.addEventListener('visibilitychange', function () { if (!document.hidden) renderAll(); });

    $('account-signin').addEventListener('click', signIn);
    $('signin-nudge-go').addEventListener('click', signIn);
    $('signin-nudge-x').addEventListener('click', function () {
      prefs.signinNudgeDismissed = true; savePrefs(prefs); renderAccount();
    });
    $('account-signout').addEventListener('click', function () {
      if (confirm('Sign out? Your sets stay saved in your account, and this phone keeps its copy.')) window.LiftCloud.signOut();
    });

    setupVoice();
    renderAccount();
    updateRecall();
    showTab('log');
    renderToday();
    restoreUI();

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', function () {
        var hadController = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.register('sw.js').then(function (reg) { reg.update(); }).catch(function () { /* offline support unavailable */ });
        // A new version took over: reload once so the update shows straight away,
        // unless you're mid-log (it'll apply on the next launch instead).
        var reloaded = false;
        navigator.serviceWorker.addEventListener('controllerchange', function () {
          if (!hadController || reloaded || listening || !$('confirm').hidden) return;
          reloaded = true;
          location.reload();
        });
      });
    }
  }

  // After the iOS keyboard closes, iOS can leave the (non-scrolling) page shifted.
  // Snap it back so the layout and the nav bar line up with where you tap.
  function resetViewportShift() {
    setTimeout(function () { if (window.scrollY || window.scrollX) window.scrollTo(0, 0); }, 60);
  }
  document.addEventListener('focusout', function (e) {
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) resetViewportShift();
  });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resetViewportShift);

  init();
})();
