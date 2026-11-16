'use strict';
/*
 * Shared primitives for the tools/test-*.js suites. The per-suite copies of
 * ok/eq and the Premiere timeline constants had already drifted apart (audit
 * 2026-11-16), so the common primitives live here once; the specialized
 * mocks (MockClip/MockTrack/MockSeq/MockProjectItem/…) stay in the suites —
 * each of them encodes the concrete API facts that suite verifies.
 *
 * Usage:  var lib = require('./test-lib.js');
 *         var ok = lib.ok; var eq = lib.eq; var TPS = lib.TPS; ...
 * The suite tail reads lib.stats() for its summary and exit code.
 */

/* Ticks per second (Premiere's internal timebase). */
var TPS = 254016000000;

var stats = { passed: 0, failed: 0 };

function ok(cond, name, extra) {
  if (cond) {
    stats.passed++;
    console.log('  \u2713 ' + name);
  } else {
    stats.failed++;
    console.log('  \u2717 ' + name + (extra !== undefined ? ' \u2014 ' + extra : ''));
  }
}

function eq(a, b, name) {
  ok(a === b, name, 'got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
}

function ticksOfSec(s) { return Math.round(s * TPS); }

function TimeObj(ticks) {
  return { ticks: String(ticks), seconds: Number(ticks) / TPS };
}

/* Attach the Premiere collection getters to an array: numItems everywhere,
   plus the numTracks/numSequences pair the sequence-collection mocks use.
   configurable — some suites refine numTracks afterwards (e.g. MockSeq). */
function mkCollection(arr) {
  Object.defineProperty(arr, 'numItems', { get: function () { return arr.length; }, configurable: true });
  Object.defineProperty(arr, 'numTracks', { get: function () { return arr.length; }, configurable: true });
  Object.defineProperty(arr, 'numSequences', { get: function () { return arr.length; }, configurable: true });
  return arr;
}

/* Snapshot for a custom suite tail (summary + exit code). */
function statsNow() {
  return { passed: stats.passed, failed: stats.failed };
}

/* Canonical suite tail: summary + exit code. */
function finish() {
  console.log('');
  if (stats.failed) {
    console.log('FAILED: ' + stats.failed + ', passed: ' + stats.passed);
    process.exit(1);
  }
  console.log('All tests passed: ' + stats.passed);
}

module.exports = {
  ok: ok,
  eq: eq,
  TPS: TPS,
  ticksOfSec: ticksOfSec,
  TimeObj: TimeObj,
  mkCollection: mkCollection,
  stats: statsNow,
  finish: finish
};
