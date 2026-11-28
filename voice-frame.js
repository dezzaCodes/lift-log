/* Lift Log: one dictation per document.

   iOS Safari 27 (iOS 18.7) only lets a document do ONE working speech
   recognition; later ones hear nothing until the document is reloaded (seen
   in voice logs). So each recording happens inside a tiny invisible iframe
   (this page) that sits on top of the app's mic button. You tap the button
   in here, so Safari sees a real tap in this document. It does exactly one
   recording, sends the words to the app, and is then reloaded by the app in
   the background while a second, spare iframe takes the next tap. The app
   itself never reloads.

   Messages to the parent: {liftVoice: true, frame, type, ...}
     ready | starting | listening | speech | words{text} | stopping |
     end{text, error, reason} | log{msg}                                       */
(function () {
  'use strict';
  var FRAME = (location.hash || '#?').slice(1);
  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var btn = document.getElementById('b');

  var START_TIMEOUT = 4000;  // no onstart by then → report and give up
  var DEAF = 7000;           // started but no words by then → report deaf
  var PAUSE = 1500;          // no new words for this long → stop() for the final result
  var STOP_GRACE = 1500;     // after stop(), wait this long for onend
  var MAX = 15000;           // hard cap

  var rec = null, state = 'idle', fin = '', inter = '', err = '', sent = false, stopping = false;
  var timers = {};
  function later(n, ms, fn) { clearTimeout(timers[n]); timers[n] = setTimeout(fn, ms); }
  function clearAll() { Object.keys(timers).forEach(function (k) { clearTimeout(timers[k]); }); }

  function post(type, extra) {
    var m = { liftVoice: true, frame: FRAME, type: type };
    if (extra) for (var k in extra) m[k] = extra[k];
    try { parent.postMessage(m, location.origin); } catch (e) { /* ignore */ }
  }
  function log(msg) { post('log', { msg: msg }); }

  function text() { return (fin + ' ' + inter).replace(/\s+/g, ' ').trim(); }

  function finishNow(reason) {
    if (!rec || stopping || sent) return;
    stopping = true;
    clearTimeout(timers.pause); clearTimeout(timers.deaf);
    post('stopping');
    // This document is single-use, so stop() is safe here: it makes Safari
    // deliver the final words right away instead of waiting for silence.
    try { rec.stop(); log('stop() (' + reason + ')'); } catch (e) { log('stop() threw ' + (e && e.name)); }
    later('grace', STOP_GRACE, function () { log('no onend after stop()'); sendEnd('stop-timeout'); });
  }

  function sendEnd(reason) {
    if (sent) return;
    sent = true;
    clearAll();
    state = 'used';
    btn.disabled = true;
    post('end', { text: text(), error: err, reason: reason });
  }

  function start() {
    if (!Recognition) { post('end', { text: '', error: 'unsupported', reason: 'no API' }); return; }
    state = 'active';
    btn.setAttribute('aria-label', 'Stop listening');
    try {
      rec = new Recognition();
    } catch (e) { err = (e && e.name) || 'constructor'; sendEnd('constructor threw'); return; }
    rec.lang = 'en-AU';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onstart = function () {
      log('onstart'); clearTimeout(timers.start); post('listening');
      later('deaf', DEAF, function () {
        if (!text()) { log('nothing heard after ' + DEAF + 'ms'); err = err || 'deaf'; finishNow('deaf'); }
      });
      later('max', MAX, function () { log('max length'); finishNow('max'); });
    };
    rec.onaudiostart = function () { log('onaudiostart'); };
    rec.onspeechstart = function () { log('onspeechstart'); post('speech'); };
    rec.onaudioend = function () { log('onaudioend'); };
    rec.onresult = function (ev) {
      var f = '', i2 = '';
      for (var i = 0; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (r.isFinal) f += r[0].transcript + ' '; else i2 += r[0].transcript + ' ';
      }
      fin = f; inter = i2;
      log('onresult final="' + f.trim() + '" interim="' + i2.trim() + '"');
      var t = text();
      if (t) {
        clearTimeout(timers.deaf);
        post('words', { text: t });
        later('pause', PAUSE, function () { finishNow('pause'); });
      }
    };
    rec.onspeechend = function () { log('onspeechend'); if (text()) finishNow('speechend'); };
    rec.onerror = function (ev) {
      log('onerror ' + (ev && ev.error) + (ev && ev.message ? ' (' + ev.message + ')' : ''));
      if (!err || err === 'deaf') err = (ev && ev.error) || 'unknown';
      if (err === 'aborted' && !text() && stopping) err = 'deaf';
    };
    rec.onend = function () { log('onend'); sendEnd('end'); };

    post('starting');
    later('start', START_TIMEOUT, function () { log('no onstart'); err = 'start-timeout'; sendEnd('start-timeout'); });
    try { rec.start(); log('start() ok'); }
    catch (e) { log('start() threw ' + (e && e.name)); err = (e && e.name) || 'start-failed'; sendEnd('start threw'); }
  }

  btn.addEventListener('click', function () {
    if (state === 'idle') { log('tap: start'); start(); }
    else if (state === 'active') { log('tap: finish'); finishNow('tap'); }
  });

  // The app can ask us to finish (e.g. it lost focus) without a tap.
  window.addEventListener('message', function (ev) {
    if (ev.origin !== location.origin || !ev.data || ev.data.liftVoiceCmd !== 'finish') return;
    finishNow('app');
  });

  post('ready');
})();
