/*
 * EffectsFinder — window mode state machine (pure, Node-tested like
 * search.js/commands.js).
 *
 * The search window is always in exactly one of six modes; the single
 * state.mode string replaces the old five mutually exclusive booleans, so
 * an invalid flag combination is structurally impossible. The tables below
 * encode every user-driven transition: what the star button, the double
 * click on the empty input, the lead icon / the ` key and Escape do in
 * each mode. main.js owns the side effects (setMode is the single writer
 * of state.mode); this file knows nothing about the DOM.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; /* Node: tests */
  root.EFModes = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MODES = {
    SEARCH: 'search',       /* effect search (default) */
    FAV: 'fav',             /* effect favorites (star, empty query) */
    RECENT: 'recent',       /* effect recents (double click, empty query) */
    CMD: 'cmd',             /* command mode (lead icon / ` key) */
    CMD_FAV: 'cmdFav',      /* command favorites (star in command mode) */
    CMD_RECENT: 'cmdRecent' /* command recents (double click in command mode) */
  };

  /* The command modes form a family: any of them changes the input
     semantics (placeholder, lead icon, query parsing) — the old
     state.cmdMode reads. */
  function isCmdFamily(mode) {
    return mode === MODES.CMD || mode === MODES.CMD_FAV || mode === MODES.CMD_RECENT;
  }

  /* Escape steps one level down: a command sub-mode back to the bare
     command mode, every other mode back to the plain search. SEARCH has
     no parent — the caller hides the window / blurs the input instead. */
  function parentOf(mode) {
    if (mode === MODES.CMD_FAV || mode === MODES.CMD_RECENT) return MODES.CMD;
    return MODES.SEARCH;
  }

  /* Star click: toggles favorites inside the current family. */
  function nextFavToggle(mode) {
    if (isCmdFamily(mode)) return mode === MODES.CMD_FAV ? MODES.CMD : MODES.CMD_FAV;
    return mode === MODES.FAV ? MODES.SEARCH : MODES.FAV;
  }

  /* Double click on the empty input: toggles recents inside the current
     family. */
  function nextRecentToggle(mode) {
    if (isCmdFamily(mode)) return mode === MODES.CMD_RECENT ? MODES.CMD : MODES.CMD_RECENT;
    return mode === MODES.RECENT ? MODES.SEARCH : MODES.RECENT;
  }

  /* Lead icon click / the ` key: toggles the command mode as a whole. */
  function nextCmdToggle(mode) {
    return isCmdFamily(mode) ? MODES.SEARCH : MODES.CMD;
  }

  return {
    MODES: MODES,
    isCmdFamily: isCmdFamily,
    parentOf: parentOf,
    nextFavToggle: nextFavToggle,
    nextRecentToggle: nextRecentToggle,
    nextCmdToggle: nextCmdToggle
  };
});
