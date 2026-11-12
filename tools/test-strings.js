'use strict';
/*
 * EffectsFinder UI strings tests (js/strings.js, English-only).
 * Run: node tools/test-strings.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');
var EFStrings = require('../com.effectsfinder/js/strings.js');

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

console.log('substitution:');
ok(EFStrings.t('group_vfx') === 'Video effects', 'plain key');
ok(EFStrings.t('statusApplied', ['Blur', 3]) === '\u2713 \u201cBlur\u201d \u2192 applied to 3 clip(s)', 'two parameters', EFStrings.t('statusApplied', ['Blur', 3]));
ok(EFStrings.t('statusDiag', ['26.2', 5, 'yes']) === 'Premiere 26.2 \u00b7 QE methods: 5 \u00b7 audio transitions: yes', 'three parameters');
ok(EFStrings.t('no-such-key') === 'no-such-key', 'unknown key returned as is');

console.log('every key used by the UI exists in the table:');
/* Static keys: t('key') in main.js and the panel.html inline script. */
var USE_RE = /\bt\('([A-Za-z_]+)'/g;
var sources = [
  path.join(__dirname, '..', 'com.effectsfinder', 'js', 'main.js'),
  path.join(__dirname, '..', 'com.effectsfinder', 'panel.html')
];
var used = {};
sources.forEach(function (file) {
  var text = fs.readFileSync(file, 'utf8');
  var m;
  while ((m = USE_RE.exec(text)) !== null) used[m[1]] = true;
});
delete used.group_; /* dynamic prefix: t('group_' + kind), covered below */
/* Dynamic keys: group headers by kind, favorite verbs, yes/no diag values. */
['vfx', 'afx', 'vtr', 'atr', 'cmd'].forEach(function (k) { used['group_' + k] = true; });
['favAdded', 'favRemoved', 'yes', 'no'].forEach(function (k) { used[k] = true; });

var missing = Object.keys(used).filter(function (key) { return EFStrings.STRINGS[key] === undefined; });
ok(missing.length === 0, 'no missing keys (' + Object.keys(used).length + ' used)', missing.join(', '));

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
