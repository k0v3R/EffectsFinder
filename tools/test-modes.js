'use strict';
/*
 * EffectsFinder window mode state machine tests (js/modes.js).
 * Run: node tools/test-modes.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var EFModes = require('../com.effectsfinder/js/modes.js');
var MODES = EFModes.MODES;

var passed = 0;
var failed = 0;

function ok(cond, name, extra) {
  if (cond) {
    passed++;
    console.log('  \u2713 ' + name);
  } else {
    failed++;
    console.log('  \u2717 ' + name + (extra !== undefined ? ' \u2014 ' + extra : ''));
  }
}

console.log('mode constants:');
var values = [];
Object.keys(MODES).forEach(function (k) {
  values.push(MODES[k]);
  ok(typeof MODES[k] === 'string', 'MODES.' + k + ' is a string');
});
var seen = {};
var dup = [];
values.forEach(function (v) { if (seen[v]) dup.push(v); seen[v] = true; });
ok(values.length === 6, 'six modes defined', String(values.length));
ok(dup.length === 0, 'all mode values distinct', dup.join(', '));

console.log('isCmdFamily (the old state.cmdMode reads):');
Object.keys(MODES).forEach(function (k) {
  var expected = k === 'CMD' || k === 'CMD_FAV' || k === 'CMD_RECENT';
  ok(EFModes.isCmdFamily(MODES[k]) === expected, 'isCmdFamily(' + MODES[k] + ') === ' + expected);
});
ok(EFModes.isCmdFamily('nonsense') === false, 'unknown mode is not a command mode');

/* Full transition tables: 4 toggles x every mode. */
var TABLES = {
  nextFavToggle: { /* star click */
    search: 'fav', fav: 'search', recent: 'fav',
    cmd: 'cmdFav', cmdFav: 'cmd', cmdRecent: 'cmdFav'
  },
  nextRecentToggle: { /* double click on the empty input */
    search: 'recent', fav: 'recent', recent: 'search',
    cmd: 'cmdRecent', cmdFav: 'cmdRecent', cmdRecent: 'cmd'
  },
  nextCmdToggle: { /* lead icon / the ` key */
    search: 'cmd', fav: 'cmd', recent: 'cmd',
    cmd: 'search', cmdFav: 'search', cmdRecent: 'search'
  },
  parentOf: { /* Escape steps one level down; SEARCH itself hides the window */
    search: 'search', fav: 'search', recent: 'search',
    cmd: 'search', cmdFav: 'cmd', cmdRecent: 'cmd'
  }
};

Object.keys(TABLES).forEach(function (fn) {
  console.log(fn + ':');
  values.forEach(function (from) {
    var got = EFModes[fn](from);
    var want = TABLES[fn][from];
    ok(got === want, from + ' \u2192 ' + want, got);
  });
});

console.log('every transition lands on a valid mode:');
Object.keys(TABLES).forEach(function (fn) {
  values.forEach(function (from) {
    ok(seen[EFModes[fn](from)], fn + '(' + from + ') stays in the mode set', EFModes[fn](from));
  });
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
