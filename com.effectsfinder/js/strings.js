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
    appName: 'EffectsFinder',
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
    searchMode: 'Search',
    searchQuick: 'Quick',
    searchStrict: 'Strict',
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
    noteEscCancel: 'Esc to cancel.',
    noteNeedModifier: 'Use Ctrl, Alt, Shift or Win.',
    noteChecking: 'Checking…',
    noteSaved: 'Saved and active.',
    noteSavedRestart: 'Saved. Takes effect after Premiere restarts.',
    noteBusy: 'That combination is used by another app.',
    noteBadCombo: 'Could not assign the combination.',
    noteRecentsCleared: 'Recent cleared.',
    noteCacheCleared: 'Cache cleared. The search window re-reads effects on next open.',
    noteRefreshing: 'Re-reading effects…',
    refreshEffects: 'Refresh Effects',
    loadingEffects: 'Loading effects…',
    clearRecents: 'Clear Recent',
    statusApplied: '✓ “{0}” → applied to {1} clip(s)',
    statusAppliedEdit: '✓ “{0}” → applied to {1} edit point(s)',
    statusAppliedSelection: '✓ “{0}” → applied to {1} edit point(s) of the selection',
    statusLockedSkipped: ', locked track(s) skipped: {0}',
    statusAppliedFailed: ', failed: {0}',
    statusUnverified: ' (unverified)',
    statusDurationUnknown: ', duration: Premiere prefs unreadable',
    statusDurationClamped: ', duration clamped by clips ({0} frames)',
    statusFavorite: 'Favorite: “{0}” {1}',
    favAdded: 'added',
    favRemoved: 'removed',
    statusLoading: 'Reading effects from Premiere…',
    statusDiag: 'Premiere {0} · QE methods: {1} · audio transitions: {2}',
    yes: 'yes',
    no: 'no',
    statusHostMissing: 'Host script failed to load. Restart Premiere Pro.',
    statusBusy: 'Applying “{0}”…',
    statusError: '✗ {0}',
    unknownError: 'Unknown error',
    emptyResponse: 'Empty reply from Premiere.',
    evalError: 'Script error in Premiere (EvalScript error).',
    badResponse: 'Unrecognised reply from Premiere: {0}',
    notSetHotkey: 'Not Set'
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
