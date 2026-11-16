/*
 * EffectsFinder — UI strings (English only).
 * Usage: EFStrings.t('key', [values]) — {0}, {1}, … are substituted.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; /* Node: tests */
  root.EFStrings = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STRINGS = {
    searchPlaceholder: 'Search effects…',
    favPlaceholder: 'Search favorites…',
    group_vfx: 'Video effects',
    group_afx: 'Audio effects',
    group_vtr: 'Video transitions',
    group_atr: 'Audio transitions',
    nothingFound: 'Nothing found',
    favoritesEmpty: 'No favorites yet',
    noDatabase: 'Effects are not loaded — see shell.log',

    settingsHotkey: 'Search Hotkey',
    settingsHotkeyCommand: 'Command Hotkey',
    settingsQuick: 'Quick Search',
    settingsScale: 'Scale',
    settingsPosition: 'Position',
    posCursor: 'At Cursor',
    posCenter: 'Center',
    posCustom: 'Custom',
    group_cmd: 'Commands',
    commandPlaceholder: 'Search commands…',
    cmdFavPlaceholder: 'Search favorite commands…',
    cmdRecentPlaceholder: 'Recent commands',
    cmdFavoritesEmpty: 'No favorite commands yet',
    cmdRecentEmpty: 'No recent commands yet',
    loadingCommands: 'Loading commands…',
    recentTitle: 'Recent',
    recentPlaceholder: 'Recent effects',
    recentEmpty: 'No recent effects yet',
    notSet: 'Not Set',
    notePressKeys: 'Press a key combination…',
    noteNeedModifier: 'Use Ctrl, Alt, Shift or Win.',
    refreshEffects: 'Refresh Effects',
    loadingEffects: 'Loading effects…',
    clearRecents: 'Clear Recent',
    emptyResponse: 'Empty reply from Premiere.',
    evalError: 'Script error in Premiere (EvalScript error).',
    badResponse: 'Unrecognised reply from Premiere: {0}'
  };

  function t(key, params) {
    var text = STRINGS[key];
    if (text === undefined) return key;

    if (params && params.length) {
      for (var i = 0; i < params.length; i++) {
        text = text.split('{' + i + '}').join(String(params[i]));
      }
    }
    return text;
  }

  return {
    t: t,
    STRINGS: STRINGS
  };
});
