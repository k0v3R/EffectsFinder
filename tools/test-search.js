'use strict';
/*
 * EffectsFinder search module tests.
 * Run: node tools/test-search.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 *
 * Note: the fixture DB keeps one Russian effect name ("Размытие по Гауссу") —
 * it emulates a Russian-locale Premiere and exercises the Cyrillic/layout paths.
 */

var EFSearch = require('../com.effectsfinder/js/search.js');

var lib = require('./test-lib.js');
var ok = lib.ok;

function names(results) {
  return results.map(function (r) { return r.item.n; });
}

var DB = [
  { k: 'vfx', n: 'Gaussian Blur' },
  { k: 'vfx', n: 'Glow' },
  { k: 'vfx', n: 'Black & White' },
  { k: 'vfx', n: 'Warp Stabilizer' },
  { k: 'vfx', n: 'Lumetri Color' },
  { k: 'vfx', n: 'Directional Blur' },
  { k: 'vfx', n: 'Размытие по Гауссу' },
  { k: 'afx', n: 'Dynamics' },
  { k: 'afx', n: 'Parametric Equalizer' },
  { k: 'vtr', n: 'Cross Dissolve' },
  { k: 'vtr', n: 'Film Dissolve' },
  { k: 'vtr', n: 'Dip to Black' },
  { k: 'atr', n: 'Constant Power' }
];

/* Pseudo-effects from QE lists that do not exist in the Effects panel. */
var PSEUDO = [
  { k: 'vfx', n: 'Sony RAW MXF Source Settings' },
  { k: 'vfx', n: 'Sony RAW Source Settings' },
  { k: 'vfx', n: 'PRORes RAW Settings' },
  { k: 'vfx', n: 'Blackmagic RAW' },
  { k: 'vfx', n: 'Canon Cinema RAW Light Source Settings' },
  { k: 'vfx', n: 'ARRIRAW Development Settings' },
  { k: 'vfx', n: 'MXF/ARRIRAW Development Settings' }
];
var DB_WITH_PSEUDO = DB.concat(PSEUDO);

console.log('normalize:');
ok(EFSearch.normalize('  Размытие  Ёлки ') === 'размытие елки', 'case, ё→е, space collapsing');
ok(EFSearch.normalize('Warp   Stabilizer') === 'warp stabilizer', 'multiple spaces → one');
ok(EFSearch.normalize('') === '', 'empty string');

console.log('idOf:');
ok(EFSearch.idOf({ k: 'vfx', n: 'X' }) === 'vfx\u0001X', 'id = kind + \\u0001 + name');

console.log('normalizeId (ids corrupted by the pre-fix EF_escapeJson):');
ok(EFSearch.normalizeId('vfx Warp Stabilizer') === 'vfx\u0001Warp Stabilizer', 'space after the kind becomes the separator');
ok(EFSearch.normalizeId('cmd Smart Bins') === 'cmd\u0001Smart Bins', 'command ids repair the same way');
ok(EFSearch.normalizeId('vfx\u0001Warp Stabilizer') === 'vfx\u0001Warp Stabilizer', 'a correct id passes through untouched');
ok(EFSearch.normalizeId('cmd cmd Run') === 'cmd\u0001cmd Run', 'a name starting with the kind word is split at the first space only');
ok(EFSearch.normalizeId('garbage no kind here') === 'garbage no kind here', 'a string with no known kind prefix is left alone');
ok(EFSearch.normalizeId('vfx') === 'vfx', 'a bare kind without a name is left alone');

console.log('matchTokenLiteral:');
ok(EFSearch.matchTokenLiteral('gb', 'gaussian blur') === null, '"gb" is not a substring of "gaussian blur" → null');
var ml = EFSearch.matchTokenLiteral('blur', 'gaussian blur');
ok(ml !== null && JSON.stringify(ml.indices) === '[9,10,11,12]', '"blur" → indices [9..12]', ml && JSON.stringify(ml.indices));
var ml2 = EFSearch.matchTokenLiteral('gaussian', 'gaussian blur');
ok(ml2 && ml2.score > 10, 'substring from the start scores high', ml2 && ml2.score);
ok(EFSearch.matchTokenLiteral('urbl', 'gaussian blur') === null, 'wrong letter order → null');

console.log('initialsOf:');
var ini1 = EFSearch.initialsOf('warp stabilizer');
ok(ini1.initials === 'ws' && JSON.stringify(ini1.positions) === '[0,5]', '"warp stabilizer" → ws [0,5]', JSON.stringify(ini1));
var ini2 = EFSearch.initialsOf('black & white');
ok(ini2.initials === 'bw' && JSON.stringify(ini2.positions) === '[0,8]', '"black & white" → bw (punctuation skipped)', JSON.stringify(ini2));
ok(EFSearch.initialsOf('color balance (rgb)').initials === 'cbr', '"color balance (rgb)" → cbr');
ok(EFSearch.initialsOf('размытие по гауссу').initials === 'рпг', 'Cyrillic produces initials too');

console.log('matchTokenInitials:');
var mi = EFSearch.matchTokenInitials('ws', ini1);
ok(mi !== null && JSON.stringify(mi.indices) === '[0,5]', '"ws" → initials of warp stabilizer', mi && JSON.stringify(mi.indices));
ok(EFSearch.matchTokenInitials('wstab', ini1) === null, 'longer than the initials → null');
ok(EFSearch.matchTokenInitials('sx', ini1) === null, 'not a prefix of the initials → null');

console.log('search quick (default):');
ok(names(EFSearch.search(DB, 'gb'))[0] === 'Gaussian Blur', '"gb" → Gaussian Blur (by initials)');
var wsRes = EFSearch.search(DB, 'ws');
ok(names(wsRes)[0] === 'Warp Stabilizer' && wsRes.length === 1, '"ws" → Warp Stabilizer (by initials)');
ok(names(EFSearch.search(DB, 'w s'))[0] === 'Warp Stabilizer', '"w s" → Warp Stabilizer (word initials)');
ok(names(EFSearch.search(DB, 'dtb'))[0] === 'Dip to Black', '"dtb" → Dip to Black (initials)');
ok(names(EFSearch.search(DB, 'bw'))[0] === 'Black & White', '"bw" → Black & White (initials)');
ok(names(EFSearch.search(DB, 'gaus'))[0] === 'Gaussian Blur', '"gaus" → substring');
ok(EFSearch.search(DB, 'zzzz').length === 0, 'no matches → empty');
ok(EFSearch.search(DB, 'urbl').length === 0, 'fuzzy subsequence search removed: "urbl" → empty');
ok(names(EFSearch.search(DB, 'гаус'))[0] === 'Размытие по Гауссу', 'search by the Russian name (with/without ё)');
ok(names(EFSearch.search(DB, 'cross'))[0] === 'Cross Dissolve' && EFSearch.search(DB, 'cross').length === 1, '"cross" → Cross Dissolve');
ok(names(EFSearch.search(DB, ''))[0] === 'Black & White', 'empty query → alphabetical order');
ok(EFSearch.search(DB, '').length === DB.length, 'empty query returns all items');

console.log('search strict:');
ok(EFSearch.search(DB, 'gb', { strict: true }).length === 0, 'strict: "gb" does not find Gaussian Blur (no substring)');
ok(EFSearch.search(DB, 'ws', { strict: true }).length === 0, 'strict: "ws" does not search by initials');
var strictBlur = EFSearch.search(DB, 'blur', { strict: true });
ok(strictBlur.length > 0 && names(strictBlur).every(function (n) { return n.toLowerCase().indexOf('blur') !== -1; }),
  'strict: "blur" → only names containing the substring', names(strictBlur).join(','));
var strictCase = EFSearch.search(DB, 'BLUR', { strict: true });
ok(strictCase.length === strictBlur.length, 'strict: case does not matter');
ok(EFSearch.search(DB, 'urbl', { strict: true }).length === 0, 'strict: wrong letter order → empty');
ok(EFSearch.search(DB, 'w s', { strict: true }).length === 0, 'strict: "w s" does not match w and s separately');
var strictWarp = EFSearch.search(DB, 'warp st', { strict: true });
ok(strictWarp.length === 1 && strictWarp[0].item.n === 'Warp Stabilizer', 'strict: "warp st" → Warp Stabilizer (literal, with the space)');

console.log('keyboard layout:');
ok(EFSearch.toEnLayout('цфкз') === 'warp', '"цфкз" → "warp"', EFSearch.toEnLayout('цфкз'));
ok(EFSearch.toRuLayout('warp') === 'цфкз', '"warp" → "цфкз"', EFSearch.toRuLayout('warp'));
ok(EFSearch.toEnLayout('ЦФКЗ') === 'WARP', 'upper case preserved');
var byLayout = EFSearch.search(DB, 'цфкз');
ok(byLayout.length > 0 && byLayout[0].item.n === 'Warp Stabilizer', '"цфкз" finds Warp Stabilizer (quick)', names(byLayout)[0]);
var byLayoutStrict = EFSearch.search(DB, 'цфкз', { strict: true });
ok(byLayoutStrict.length > 0 && byLayoutStrict[0].item.n === 'Warp Stabilizer', '"цфкз" finds Warp Stabilizer (strict, via the layout variant)', names(byLayoutStrict)[0]);
var byLayoutRu = EFSearch.search(DB, 'hfpv');
ok(byLayoutRu.length > 0 && byLayoutRu[0].item.n.indexOf('Размытие') === 0, '"hfpv" finds the Russian "Размытие…"', names(byLayoutRu)[0]);
var byLayoutIni = EFSearch.search(DB, 'цы');
ok(byLayoutIni.length > 0 && byLayoutIni[0].item.n === 'Warp Stabilizer', '"цы" → ws → Warp Stabilizer (initials via layout)', names(byLayoutIni)[0]);

console.log('filters and ranking:');
var onlyTr = EFSearch.search(DB, '', { kinds: { vfx: false, afx: false, vtr: true, atr: true } });
ok(onlyTr.length === 4, 'kind filter: transitions only (4)', 'got ' + onlyTr.length);
var favBoost = EFSearch.search(DB, 'dissolve', { favorites: ['vtr\u0001Film Dissolve'] });
ok(favBoost.length > 0 && favBoost[0].item.n === 'Film Dissolve', 'favorites rank higher on equal score', names(favBoost)[0]);
var onlyFav = EFSearch.search(DB, '', { onlyFavorites: true, favorites: ['vfx\u0001Glow', 'atr\u0001Constant Power'] });
ok(names(onlyFav).join(',') === 'Constant Power,Glow', 'favorites only, alphabetical', names(onlyFav).join(','));
var onlyRec = EFSearch.search(DB, 'd', { onlyRecents: true, recents: ['vfx\u0001Glow', 'afx\u0001Dynamics', 'vtr\u0001Dip to Black'] });
ok(onlyRec.length === 2, 'search inside recents: "d" → 2 of 3', 'got ' + onlyRec.length);
ok(names(onlyRec).join(',') === 'Dynamics,Dip to Black', 'recents boost: the newer one ranks higher on equal score', names(onlyRec).join(','));
var limited = EFSearch.search(DB, '', { limit: 3 });
ok(limited.length === 3, 'limit option');

console.log('hidden pseudo-effects:');
ok(EFSearch.isHiddenEffectName('Sony RAW MXF Source Settings'), 'Source Settings → hidden');
ok(EFSearch.isHiddenEffectName('ARRIRAW Development Settings'), 'Development Settings → hidden');
ok(EFSearch.isHiddenEffectName('MXF/ARRIRAW Development Settings'), 'MXF/ARRIRAW Development Settings → hidden');
ok(EFSearch.isHiddenEffectName('PRORes RAW Settings'), 'RAW Settings → hidden');
ok(EFSearch.isHiddenEffectName('Blackmagic RAW'), 'exact name Blackmagic RAW → hidden');
ok(!EFSearch.isHiddenEffectName('Blackmagic RAW Stabilizer'), 'similar but not exact name → not hidden');
ok(!EFSearch.isHiddenEffectName('Gaussian Blur'), 'ordinary effect → not hidden');
var filtered = EFSearch.filterHidden(DB_WITH_PSEUDO);
ok(filtered.length === DB.length, 'filterHidden removes all pseudo-effects', 'left ' + filtered.length);
ok(filtered.every(function (it) { return !EFSearch.isHiddenEffectName(it.n); }), 'no pseudo-effects left in the filtered list');
var rawAll = EFSearch.search(DB_WITH_PSEUDO, 'raw');
ok(rawAll.length > 0 && rawAll.every(function (r) { return EFSearch.isHiddenEffectName(r.item.n); }),
  'without the filter "raw" finds only pseudo-effects — the filter runs before search', names(rawAll).join(','));
var rawFiltered = EFSearch.search(EFSearch.filterHidden(DB_WITH_PSEUDO), 'raw');
ok(rawFiltered.length === 0, 'after the filter "raw" finds nothing');
var srcSearch = EFSearch.search(EFSearch.filterHidden(DB_WITH_PSEUDO), 'source');
ok(srcSearch.length === 0, 'after the filter "source" finds nothing');
ok(EFSearch.filterHidden(null).length === 0, 'filterHidden(null) → empty list');

console.log('highlight:');
var h1 = EFSearch.highlight('Gaussian Blur', [0, 1, 9]);
ok(h1 === '<b>Ga</b>ussian <b>B</b>lur', 'highlight of matched characters (original case)', h1);
var h2 = EFSearch.highlight('A & B <i>', []);
ok(h2 === 'A &amp; B &lt;i&gt;', 'HTML escaping', h2);
var h3 = EFSearch.highlight('Размытие по Гауссу', EFSearch.search(DB, 'гаус')[0].indices);
ok(h3.indexOf('<b>Гаус') !== -1, 'indices in original-string coordinates (case preserved)', h3);
var wsEntry = EFSearch.search(DB, 'ws')[0];
var h4 = EFSearch.highlight('Warp Stabilizer', wsEntry.indices);
ok(h4 === '<b>W</b>arp <b>S</b>tabilizer', 'initials highlighting', h4);

console.log('grouping:');
var mixed = EFSearch.search(DB, '', { limit: 50 });
var groups = EFSearch.groupByKind(mixed);
ok(groups.length === 4, 'four kind groups', 'groups: ' + groups.length);
ok(groups[0].kind === 'vfx' && groups[1].kind === 'vtr' && groups[2].kind === 'afx' && groups[3].kind === 'atr',
  'group order VFX → VTR → AFX → ATR', groups.map(function (g) { return g.kind; }).join(','));
var total = groups.reduce(function (acc, g) { return acc + g.entries.length; }, 0);
ok(total === mixed.length, 'grouping keeps all items', total + ' of ' + mixed.length);
var vfxOnly = EFSearch.groupByKind(EFSearch.search(DB, 'blur'));
ok(vfxOnly.length === 1 && vfxOnly[0].kind === 'vfx', 'one group when the kind is single');
ok(EFSearch.groupByKind([]).length === 0, 'empty list → no groups');

lib.finish();
