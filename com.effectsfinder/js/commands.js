/*
 * EffectsFinder — command-mode helpers (pure, Node-tested like search.js).
 *
 * A command query starts with the backtick "`" — the key that produces "ё"
 * on a Russian layout, so "ё" (mapped through EFSearch.toEnLayout) counts
 * as the same prefix. The rest of the query filters the command list; the
 * keyword "all" lists every command. The prefix itself now only arrives
 * through the paste fallback (the live mode is toggled by the lead icon,
 * the ` key or the second hotkey) — without it nothing command-related
 * shows up in the effect search.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; /* Node: tests */
  root.EFCommands = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PREFIX = '`';

  /* The scope EFSearch lives on: window/self in the browser, global in Node. */
  function globalScope() {
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return root;
  }

  /* The layout mapper: EFSearch must already be loaded (it is listed before
     this file in index.html); Node tests set global.EFSearch themselves. */
  function toEn() {
    var scope = globalScope();
    if (scope.EFSearch && typeof scope.EFSearch.toEnLayout === 'function') {
      return scope.EFSearch.toEnLayout;
    }
    return function (ch) { return ch; };
  }

  function isCommandQuery(query) {
    var q = String(query == null ? '' : query);
    var ch = q.charAt(0);
    if (!ch) return false;
    if (ch === PREFIX) return true;
    return toEn()(ch) === PREFIX;
  }

  /* The query without the command prefix; null when it is not one. */
  function restOfQuery(query) {
    var q = String(query == null ? '' : query);
    if (!isCommandQuery(q)) return null;
    return q.slice(1);
  }

  /* The show-all keyword: the trimmed query "all" (any case, any layout —
     "фдд" is what "all" looks like on a Russian keyboard) makes the command
     list show every command instead of filtering. */
  function isShowAllQuery(query) {
    var q = String(query == null ? '' : query).replace(/^\s+|\s+$/g, '').toLowerCase();
    if (!q || q === 'all') return q === 'all';
    var mapped = '';
    var toEnFn = toEn();
    for (var i = 0; i < q.length; i++) mapped += toEnFn(q.charAt(i));
    return mapped === 'all';
  }

  return {
    PREFIX: PREFIX,
    isCommandQuery: isCommandQuery,
    restOfQuery: restOfQuery,
    isShowAllQuery: isShowAllQuery
  };
});
