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
    notePressKeys: 'Enter Hotkey...',
    noteNeedModifier: 'Use Ctrl, Alt, Shift or Win.',
    loadingEffects: 'Loading effects…',

    /* Settings panel tooltips (native title, Docs Viewer / Notes Maker style) */
    tipHotkey: 'Click to change',
    tipHotkeyCommand: 'Click to change',
    tipQuick: 'On: also matches word initials; off: literal only',
    tipScale: 'Size of the search window',
    tipPosition: 'Where the search window opens',
    tipRefreshEffects: 'Reload the effect list',
    tipClearRecents: 'Clear recent effects and commands',

    /* Settings panel notices (the strip above the footer) */
    noticeHotkeySaved: 'Search hotkey saved — applies after a Premiere restart',
    noticeHotkeyCommandSaved: 'Command hotkey saved — applies after a Premiere restart',
    noticeHotkeyNotSaved: 'Hotkey not saved: {0}',
    noticeRecentsCleared: 'Recent effects and commands cleared',
    noticeEffectsRefreshed: 'Effects will be reloaded on the next search',
    noticeEffectsRefreshFailed: 'Effects not refreshed: {0}',
    noticeNotSaved: 'Could not save: {0}',
    noticePrefsNotLoaded: 'Settings not loaded: {0}',
    prefsCorrupt: 'prefs.json is corrupt',
    noticeHostUnavailable: 'Premiere is not responding — settings unavailable',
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
