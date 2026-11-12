'use strict';
/*
 * EffectsFinder command-mode tests (js/commands.js + command filtering).
 * Run: node tools/test-commands.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

global.EFSearch = require('../com.effectsfinder/js/search.js');
var EFCommands = require('../com.effectsfinder/js/commands.js');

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

console.log('isCommandQuery:');
ok(EFCommands.isCommandQuery('`') === true, 'bare backtick');
ok(EFCommands.isCommandQuery('`Clear') === true, 'backtick + name');
ok(EFCommands.isCommandQuery('ё') === true, 'ё (wrong-layout backtick)');
ok(EFCommands.isCommandQuery('Ёмкость') === true, 'Ё uppercase also maps to backtick');
ok(EFCommands.isCommandQuery('ёль') === true, 'ё prefix in a longer query');
ok(EFCommands.isCommandQuery('clear') === false, 'plain name is not a command query');
ok(EFCommands.isCommandQuery('') === false, 'empty query');
ok(EFCommands.isCommandQuery('a`') === false, 'backtick not at position 0');
ok(EFCommands.isCommandQuery(' тест') === false, 'space first — ordinary search');
ok(EFCommands.isCommandQuery('цфкз') === false, 'russian letters map to words, not backtick');

console.log('restOfQuery:');
ok(EFCommands.restOfQuery('`') === '', 'bare backtick → empty rest');
ok(EFCommands.restOfQuery('`Org') === 'Org', 'prefix stripped');
ok(EFCommands.restOfQuery('ёOrg') === 'Org', 'ё prefix stripped too');
ok(EFCommands.restOfQuery('` org') === ' org', 'rest keeps inner spacing (trimmed later by the caller)');
ok(EFCommands.restOfQuery('abc') === null, 'non-command query → null');

console.log('isShowAllQuery (the "all" keyword shows every command):');
ok(EFCommands.isShowAllQuery('all') === true, 'the keyword itself');
ok(EFCommands.isShowAllQuery('ALL') === true, 'any case');
ok(EFCommands.isShowAllQuery('  all ') === true, 'surrounding spaces trimmed');
/* "all" typed on a Russian layout produces "фдд" (a→ф, l→д) — layout
   tolerance must work here too. */
ok(EFCommands.isShowAllQuery('фдд') === true, 'RU-layout "фдд" → all');
ok(EFCommands.isShowAllQuery('ФДД') === true, 'RU-layout, uppercase');
ok(EFCommands.isShowAllQuery('allx') === false, 'a longer word filters normally');
ok(EFCommands.isShowAllQuery('al') === false, 'a prefix is not enough');
ok(EFCommands.isShowAllQuery('select all') === false, 'a phrase containing "all" is ordinary search');
ok(EFCommands.isShowAllQuery('') === false, 'empty query');
ok(EFCommands.isShowAllQuery(null) === false, 'null');

console.log('command filtering (EFSearch over {k:"cmd", n:name}):');
var CMD_ITEMS = [
  { k: 'cmd', n: 'Organize', desc: 'Sort project sources into category bins' },
  { k: 'cmd', n: 'Clear', desc: 'Remove transitions' },
  { k: 'cmd', n: 'Demo Command', desc: 'Example user command' }
];

function names(results) { return results.map(function (r) { return r.item.n; }); }

var all = EFSearch.search(CMD_ITEMS, '', { kinds: { cmd: true }, limit: 50 });
ok(names(all).length === 3, 'empty rest lists every command', JSON.stringify(names(all)));

/* The wiring contract renderCommands() relies on: an "all" query is fed to
   the engine as an empty one, which lists everything (limit is the wide one). */
var showAllItems = EFSearch.search(CMD_ITEMS, EFCommands.isShowAllQuery('all') ? '' : 'all', { kinds: { cmd: true }, limit: 500 });
ok(names(showAllItems).length === 3, '"all" → engine query "" → every command', JSON.stringify(names(showAllItems)));

var org = EFSearch.search(CMD_ITEMS, 'org', { kinds: { cmd: true }, limit: 50 });
ok(names(org).indexOf('Organize') === 0 && org.length === 1, '"org" → Organize only', JSON.stringify(names(org)));

var cle = EFSearch.search(CMD_ITEMS, 'clear', { kinds: { cmd: true }, limit: 50 });
ok(names(cle).length === 1 && names(cle)[0] === 'Clear', '"clear" → Clear only');

/* "org" typed on a Russian layout produces "щкп" (o→щ, r→к, g→п) —
   layout tolerance must work. */
var layout = EFSearch.search(CMD_ITEMS, 'щкп', { kinds: { cmd: true }, limit: 50 });
ok(names(layout).length === 1 && names(layout)[0] === 'Organize', 'RU-layout "щкп" → Organize', JSON.stringify(names(layout)));

/* Initials work in quick mode (the window default). */
var ini = EFSearch.search(CMD_ITEMS, 'dc', { kinds: { cmd: true }, limit: 50 });
ok(names(ini).length === 1 && names(ini)[0] === 'Demo Command', 'initials "dc" find Demo Command', JSON.stringify(names(ini)));

/* Kind filter: the cmd pseudo-kind must be filterable exactly like vfx/afx. */
var kindsOff = EFSearch.search(CMD_ITEMS, 'org', { kinds: {}, limit: 50 });
ok(kindsOff.length === 0, 'cmd kind off → nothing (the effect list is untouched)');

/* The commands must never appear in an ordinary effect search. */
var EFFECTS = [{ k: 'vfx', n: 'Gaussian Blur' }, { k: 'vfx', n: 'Clear Sky' }];
var eff = EFSearch.search(EFFECTS, 'clear', { kinds: { vfx: true }, limit: 50 });
ok(names(eff).indexOf('Organize') === -1 && names(eff).indexOf('Clear') === -1, 'no cmd items among effects');
var eff2 = EFSearch.search(EFFECTS.concat(CMD_ITEMS), 'clear', { kinds: { vfx: true }, limit: 50 });
ok(names(eff2).join(',') === 'Clear Sky', 'cmd kind filtered out of the effect kind set', JSON.stringify(names(eff2)));

console.log('');
console.log('passed: ' + passed + ', failed: ' + failed);
process.exit(failed ? 1 : 0);
