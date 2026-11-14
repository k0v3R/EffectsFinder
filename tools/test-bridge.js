'use strict';
/*
 * EffectsFinder transport tests (com.effectsfinder/js/bridge.js, the shell
 * branch). Run: node tools/test-bridge.js
 *
 * Verified against the mailbox facts (AUDIT §2.2):
 *  - the safety-net timeout stays above the shell's 180 s mailbox ceiling
 *    (a cold QE enumeration runs ~60 s — a 25 s net used to deliver a
 *    synthetic "EvalScript error." and drop the late real result, losing
 *    kinds 3–4 of the first database load);
 *  - a delivered reply clears the safety timer (no dead timers accumulate);
 *  - the reply wins: the timeout never double-calls after a delivery;
 *  - a never-answered eval still resolves with the synthetic error, and a
 *    result arriving after that is ignored.
 */

var fs = require('fs');
var path = require('path');

var src = fs.readFileSync(
  path.join(__dirname, '..', 'com.effectsfinder', 'js', 'bridge.js'),
  'utf8').replace(/^\uFEFF/, '');

var passed = 0;
var failed = 0;

function ok(cond, name, extra) {
  if (cond) {
    passed++;
    console.log('  \u2713 ' + name);
  } else {
    failed++;
    console.log('  \u2717 ' + name + (extra ? ' \u2014 ' + extra : ''));
  }
}

/* ---------- fake window: manual timer clock + captured postMessage ---------- */

function makeWindow() {
  var timers = {};
  var seqT = 0;
  var listeners = [];
  var cleared = [];
  var win = {
    timers: timers,
    cleared: cleared,
    setTimeout: function (fn, ms) {
      var id = ++seqT;
      timers[id] = { fn: fn, ms: ms };
      return id;
    },
    clearTimeout: function (id) {
      cleared.push(id);
      delete timers[id];
    },
    fireAll: function () {
      var ids = Object.keys(timers);
      for (var i = 0; i < ids.length; i++) {
        var t = timers[ids[i]];
        if (!t) continue;
        delete timers[ids[i]];
        t.fn();
      }
    },
    emit: function (msg) {
      for (var i = 0; i < listeners.length; i++) listeners[i]({ data: msg });
    },
    chrome: {
      webview: {
        posted: [],
        postMessage: function (m) { win.chrome.webview.posted.push(m); },
        addEventListener: function (type, fn) { listeners.push(fn); }
      }
    }
  };
  return win;
}

function loadBridge(win) {
  var root = {};
  /* bridge.js is an IIFE over (typeof self !== 'undefined' ? self : this):
     hand it the root and the fake window explicitly. */
  new Function('self', 'window', src)(root, win);
  return root.EFBridge;
}

console.log('safety timeout:');
var winA = makeWindow();
var EFB = loadBridge(winA);
ok(!!EFB, 'bridge.js loads against a WebView2-like window');
ok(typeof EFB.SHELL_EVAL_TIMEOUT_MS === 'number' && EFB.SHELL_EVAL_TIMEOUT_MS >= 180000,
  'the safety timeout covers the shell 180 s ceiling (HANDOFF §2.13)',
  String(EFB.SHELL_EVAL_TIMEOUT_MS));

console.log('reply clears the timer:');
var winB = makeWindow();
var EFB2 = loadBridge(winB);
var results = [];
EFB2.evalScript('1+1', function (r) { results.push(r); });
var timerIds = Object.keys(winB.timers);
ok(timerIds.length === 1 && winB.timers[timerIds[0]].ms === EFB2.SHELL_EVAL_TIMEOUT_MS,
  'one safety timer registered at the documented ceiling');
var postedId = winB.chrome.webview.posted[0] && winB.chrome.webview.posted[0].id;
ok(!!postedId, 'the eval went out over postMessage with an id');
winB.emit({ type: 'evalResult', id: postedId, result: '42' });
ok(results.length === 1 && results[0] === '42', 'the real result is delivered');
ok(winB.cleared.length === 1 && Object.keys(winB.timers).length === 0,
  'the safety timer is cleared with the reply (no dead timers)');
winB.fireAll();
ok(results.length === 1, 'no synthetic error after a delivered reply');

console.log('never-answered eval:');
var winC = makeWindow();
var EFB3 = loadBridge(winC);
var results2 = [];
EFB3.evalScript('1+1', function (r) { results2.push(r); });
winC.fireAll();
ok(results2.length === 1 && results2[0] === 'EvalScript error.',
  'a lost eval resolves with the synthetic error instead of hanging');
winC.emit({ type: 'evalResult', id: winC.chrome.webview.posted[0].id, result: 'late' });
ok(results2.length === 1, 'a result arriving after the timeout is ignored');

console.log('');
if (failed) {
  console.log('FAILED: ' + failed + ', passed: ' + passed);
  process.exit(1);
}
console.log('All tests passed: ' + passed);
