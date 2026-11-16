'use strict';
/*
 * EffectsFinder UI strings tests (js/strings.js, English-only).
 * Run: node tools/test-strings.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');
var EFStrings = require('../com.effectsfinder/js/strings.js');

var lib = require('./test-lib.js');
var ok = lib.ok;

console.log('substitution:');
ok(EFStrings.t('group_vfx') === 'Video effects', 'plain key');
ok(EFStrings.t('badResponse', ['xyz']) === 'Unrecognised reply from Premiere: xyz', 'one parameter', EFStrings.t('badResponse', ['xyz']));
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
/* Dynamic keys: group headers by kind. */
['vfx', 'afx', 'vtr', 'atr', 'cmd'].forEach(function (k) { used['group_' + k] = true; });

var missing = Object.keys(used).filter(function (key) { return EFStrings.STRINGS[key] === undefined; });
ok(missing.length === 0, 'no missing keys (' + Object.keys(used).length + ' used)', missing.join(', '));

lib.finish();
