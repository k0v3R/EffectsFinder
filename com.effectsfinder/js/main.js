/*
 * EffectsFinder — window/panel logic.
 * Dependencies: js/bridge.js (transport), js/strings.js (strings), js/search.js (search).
 *
 * Window: a 300×45 bar that expands into a list grouped by effect kind while
 * typing; the window itself has no settings — they live in the dockable CEP
 * panel (hotkey, scale, position). The window closes on an outside
 * click (the native shell does it on focus loss).
 */
(function () {
  'use strict';

  var KINDS = ['vfx', 'vtr', 'afx', 'atr'];
  var RECENTS_MAX = 3;
  var BAR_HEIGHT = 45;
  var BASE_WIDTH = 300;
  var LIST_MAX = 360;

  var LS_KEYS = { favs: 'eff_favs', recents: 'eff_recents', cmdFavs: 'eff_cmdfavs', cmdRecents: 'eff_cmdrecents', kinds: 'eff_kinds', scale: 'eff_scale', strict: 'eff_strict', position: 'eff_position' };

  /* Demo database used outside Premiere (interface preview). */
  var MOCK_DB = [
    { k: 'vfx', n: 'Lumetri Color' },
    { k: 'vfx', n: 'Gaussian Blur' },
    { k: 'vfx', n: 'Directional Blur' },
    { k: 'vfx', n: 'Radial Blur' },
    { k: 'vfx', n: 'Camera Blur' },
    { k: 'vfx', n: 'Sharpen' },
    { k: 'vfx', n: 'Crop' },
    { k: 'vfx', n: 'Black & White' },
    { k: 'vfx', n: 'Color Balance (RGB)' },
    { k: 'vfx', n: 'Invert' },
    { k: 'vfx', n: 'Posterize' },
    { k: 'vfx', n: 'Tint' },
    { k: 'vfx', n: 'Vibrance' },
    { k: 'vfx', n: 'Mirror' },
    { k: 'vfx', n: 'Lens Distortion' },
    { k: 'vfx', n: 'Twirl' },
    { k: 'vfx', n: 'Warp Stabilizer' },
    { k: 'vfx', n: 'Transform' },
    { k: 'afx', n: 'Dynamics' },
    { k: 'afx', n: 'Parametric Equalizer' },
    { k: 'afx', n: 'DeNoise' },
    { k: 'afx', n: 'Reverb' },
    { k: 'afx', n: 'Bass' },
    { k: 'afx', n: 'Treble' },
    { k: 'afx', n: 'Volume' },
    { k: 'vtr', n: 'Cross Dissolve' },
    { k: 'vtr', n: 'Film Dissolve' },
    { k: 'vtr', n: 'Dip to Black' },
    { k: 'vtr', n: 'Dip to White' },
    { k: 'vtr', n: 'Push' },
    { k: 'vtr', n: 'Slide' },
    { k: 'vtr', n: 'Wipe' },
    { k: 'vtr', n: 'Iris' },
    { k: 'atr', n: 'Constant Power' },
    { k: 'atr', n: 'Constant Gain' },
    { k: 'atr', n: 'Exponential Fade' }
  ];

  var state = {
    items: [],
    counts: { vfx: 0, afx: 0, vtr: 0, atr: 0 },
    dbError: null,
    favs: [],
    recents: [],
    cmdFavs: [],                     // favorite commands (id = 'cmd\u0001name')
    cmdRecents: [],                  // recent commands (same id format)
    kinds: { vfx: true, afx: true, vtr: true, atr: true },
    query: '',
    favMode: false,
    recentMode: false,
    cmdMode: false,                  // command mode: lupa click / ` key toggle
    cmdFavMode: false,               // command favorites (star in command mode)
    cmdRecentMode: false,            // command recents (dblclick in command mode)
    searchStrict: false,
    position: 'cursor',
    commandsList: null,
    commandsLoading: false,
    visible: [],
    highlighted: 0,
    busy: false,
    mock: false,
    shell: false,
    scale: 1,
    loading: false,
    parts: { vfx: [], afx: [], vtr: [], atr: [] }
  };

  var els = {};

  function t(key, params) { return window.EFStrings ? EFStrings.t(key, params) : key; }

  /* ---------- localStorage ---------- */

  function lsGet(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return (v === null || v === undefined) ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function lsSet(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }

  /* ---------- transport to Premiere ---------- */

  function evalHost(expr, cb) {
    if (state.mock) { cb(''); return; }
    EFBridge.evalScript(expr, cb);
  }

  function parseHostResult(res) {
    var s = (res === undefined || res === null) ? '' : String(res);
    if (s === '') return { ok: false, error: t('emptyResponse') };
    if (s === 'EvalScript error.') return { ok: false, error: t('evalError') };
    try {
      return JSON.parse(s);
    } catch (e) {
      return { ok: false, error: t('badResponse', [s.substring(0, 160)]) };
    }
  }

  function hostCall(name, args, cb) {
    if (state.mock) { mockCall(name, args, cb); return; }
    var literal = '';
    for (var i = 0; i < args.length; i++) {
      if (i) literal += ',';
      literal += JSON.stringify(args[i] === undefined ? null : args[i]);
    }
    evalHost('$._EFF_.' + name + '(' + literal + ')', function (res) {
      cb(parseHostResult(res));
    });
  }

  function mockCall(name, args, cb) {
    window.setTimeout(function () {
      if (name === 'getDatabase') {
        cb({ ok: true, data: { items: MOCK_DB, notes: [] } });
      } else if (name === 'apply') {
        cb({ ok: true, data: { applied: 1, failed: 0, name: args[1], kind: args[0], verified: false } });
      } else if (name === 'listCommands') {
        cb({ ok: true, data: { commands: [
          { name: 'Smart Bins', source: 'builtin', desc: 'Sort project sources into category bins' },
          { name: 'Auto Bins', source: 'builtin', desc: 'Sort project sources by file extensions' },
          { name: 'Demo Command', source: 'user', desc: 'Example user command' }
        ] } });
      } else if (name === 'runCommand') {
        cb({ ok: true, data: { name: args[0], message: 'mock: finished' } });
      } else if (name === 'diagnostics') {
        cb({ ok: true, data: { appVersion: 'demo', qeProjectMethods: [] } });
      } else {
        cb({ ok: true, data: {} });
      }
    }, 120);
  }

  function ensureHostLoaded(cb) {
    evalHost('typeof $._EFF_', function (r) {
      if (String(r) === 'object') { cb(true); return; }
      if (state.shell) { cb(false); return; }
      var extPath = '';
      try { extPath = new CSInterface().getSystemPath(SystemPath.EXTENSION); } catch (e) { extPath = ''; }
      if (!extPath) { cb(false); return; }
      extPath = String(extPath).replace(/\\/g, '/');
      evalHost('try { $.evalFile("' + extPath + '/jsx/ppro.jsx"); } catch (eLoad) {}', function () {
        evalHost('typeof $._EFF_', function (r2) { cb(String(r2) === 'object'); });
      });
    });
  }

  /* ---------- favorites and recents ---------- */

  function idOf(item) { return item.k + '\u0001' + item.n; }

  function isFav(item) {
    var id = idOf(item);
    for (var i = 0; i < state.favs.length; i++) {
      if (state.favs[i] === id) return true;
    }
    return false;
  }

  function toggleFav(item) {
    var id = idOf(item);
    var idx = state.favs.indexOf(id);
    if (idx >= 0) state.favs.splice(idx, 1);
    else state.favs.push(id);
    persistPrefs();
  }

  /* Command favorites/recents use the same id format ('cmd\u0001name') —
     EFSearch accepts them as favorites/recents for command items. */
  function isCmdFav(item) {
    var id = idOf(item);
    for (var i = 0; i < state.cmdFavs.length; i++) {
      if (state.cmdFavs[i] === id) return true;
    }
    return false;
  }

  function toggleCmdFav(item) {
    var id = idOf(item);
    var idx = state.cmdFavs.indexOf(id);
    if (idx >= 0) state.cmdFavs.splice(idx, 1);
    else state.cmdFavs.push(id);
    persistPrefs();
  }

  function pushRecent(item) {
    var id = idOf(item);
    var idx = state.recents.indexOf(id);
    if (idx >= 0) state.recents.splice(idx, 1);
    state.recents.unshift(id);
    if (state.recents.length > RECENTS_MAX) state.recents.length = RECENTS_MAX;
    persistPrefs();
  }

  function pushCmdRecent(item) {
    var id = idOf(item);
    var idx = state.cmdRecents.indexOf(id);
    if (idx >= 0) state.cmdRecents.splice(idx, 1);
    state.cmdRecents.unshift(id);
    if (state.cmdRecents.length > RECENTS_MAX) state.cmdRecents.length = RECENTS_MAX;
    persistPrefs();
  }

  function itemById(id) {
    for (var i = 0; i < state.items.length; i++) {
      if (idOf(state.items[i]) === id) return state.items[i];
    }
    return null;
  }

  /* ---------- settings ---------- */

  function loadLocalPrefs() {
    return {
      favs: lsGet(LS_KEYS.favs, []),
      recents: lsGet(LS_KEYS.recents, []),
      cmdFavs: lsGet(LS_KEYS.cmdFavs, []),
      cmdRecents: lsGet(LS_KEYS.cmdRecents, []),
      kinds: lsGet(LS_KEYS.kinds, null),
      scale: lsGet(LS_KEYS.scale, null),
      searchStrict: lsGet(LS_KEYS.strict, null),
      position: lsGet(LS_KEYS.position, null)
    };
  }

  /* String-array prefs (favs/recents for effects and commands). */
  function applyIdList(p, field, target, cap) {
    if (!(p[field] instanceof Array)) return;
    state[target] = [];
    for (var i = 0; i < p[field].length; i++) {
      if (typeof p[field][i] === 'string') state[target].push(p[field][i]);
    }
    if (cap && state[target].length > cap) state[target].length = cap;
  }

  function applyPrefs(p, skipRender) {
    if (!p || typeof p !== 'object') return;
    applyIdList(p, 'favs', 'favs');
    applyIdList(p, 'recents', 'recents', RECENTS_MAX);
    applyIdList(p, 'cmdFavs', 'cmdFavs');
    applyIdList(p, 'cmdRecents', 'cmdRecents', RECENTS_MAX);
    if (p.kinds && typeof p.kinds === 'object') {
      for (var k = 0; k < KINDS.length; k++) {
        if (typeof p.kinds[KINDS[k]] === 'boolean') state.kinds[KINDS[k]] = p.kinds[KINDS[k]];
      }
    }
    if (typeof p.scale === 'number' && p.scale >= 0.8 && p.scale <= 2) state.scale = p.scale;
    if (typeof p.searchStrict === 'boolean') state.searchStrict = p.searchStrict;
    if (p.position === 'cursor' || p.position === 'center' || p.position === 'custom') state.position = p.position;

    if (!skipRender) render();
  }

  /* The window owns only favorites and recents in prefs.json: scale, position
     and the search mode belong to the panel, and a full-state write would
     silently revert the panel's changes made since this window's last refresh
     (the "settings don't stick" report). Merge into the current file instead
     of replacing it. */
  function persistPrefs() {
    lsSet(LS_KEYS.favs, state.favs);
    lsSet(LS_KEYS.recents, state.recents);
    lsSet(LS_KEYS.cmdFavs, state.cmdFavs);
    lsSet(LS_KEYS.cmdRecents, state.cmdRecents);
    lsSet(LS_KEYS.kinds, state.kinds);
    lsSet(LS_KEYS.scale, state.scale);
    lsSet(LS_KEYS.strict, state.searchStrict);
    lsSet(LS_KEYS.position, state.position);
    if (state.mock) return;
    hostCall('loadPrefs', [], function (res) {
      var prefs = { v: 2 };
      if (res && res.ok && res.data && typeof res.data.json === 'string' && res.data.json) {
        try { prefs = JSON.parse(res.data.json) || { v: 2 }; } catch (e) { prefs = { v: 2 }; }
      }
      prefs.favs = state.favs;
      prefs.recents = state.recents;
      prefs.cmdFavs = state.cmdFavs;
      prefs.cmdRecents = state.cmdRecents;
      hostCall('savePrefs', [JSON.stringify(prefs)], function () {});
    });
  }

  /* Settings live in the dockable panel: they are re-read on every window
     show, so scale/position/search mode apply without a Premiere restart. */
  function refreshPrefs() {
    if (state.mock) return;
    /* The command list is re-read on every show: the user folder may have
       changed since the last time. */
    state.commandsList = null;
    state.commandsLoading = false;
    hostCall('loadPrefs', [], function (res) {
      if (res && res.ok && res.data && typeof res.data.json === 'string' && res.data.json) {
        try { applyPrefs(JSON.parse(res.data.json), true); } catch (e) { /* ignore */ }
      }
      if (state.shell) {
        if (EFBridge.position) EFBridge.position(state.position);
        applyWindowSize();
      }
      render();
    });
  }

  /* Placeholder follows the mode: command favorites/recents > command query >
     favorites > recents > search. */
  function syncPlaceholder() {
    if (!els.search) return;
    if (state.cmdMode) {
      if (state.cmdFavMode) { els.search.placeholder = t('cmdFavPlaceholder'); return; }
      if (state.cmdRecentMode) { els.search.placeholder = t('cmdRecentPlaceholder'); return; }
      els.search.placeholder = t('commandPlaceholder');
      return;
    }
    if (window.EFCommands && EFCommands.isCommandQuery(els.search.value)) {
      els.search.placeholder = t('commandPlaceholder');
      return;
    }
    if (state.favMode) { els.search.placeholder = t('favPlaceholder'); return; }
    if (state.recentMode) { els.search.placeholder = t('recentPlaceholder'); return; }
    els.search.placeholder = t('searchPlaceholder');
  }

  /* Mode-dependent texts: the search bar placeholder. */
  function applyStaticTexts() {
    syncPlaceholder();
  }

  /* ---------- window size ---------- */

  /* List content height: children + paddings + BORDER (otherwise the window
     ends up 1px too short, the list overflows and a scrollbar appears —
     the window "breathes" on every keystroke). */
  function contentHeight(el) {
    if (!el || !el.children || !el.children.length) return 0;
    var first = el.children[0];
    var last = el.children[el.children.length - 1];
    var boxFirst = first.getBoundingClientRect();
    var boxLast = last.getBoundingClientRect();
    var style = window.getComputedStyle(el);
    var padTop = parseFloat(style.paddingTop) || 0;
    var padBottom = parseFloat(style.paddingBottom) || 0;
    var border = (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
    return Math.ceil(boxLast.bottom - boxFirst.top + padTop + padBottom + border);
  }

  /* #app container border: in the shell it has a 1px outline at the top and
     bottom (body.shell #app { border }) which also takes window height.
     Without it the window is 2px shorter than its content every time. */
  function appChromeHeight() {
    if (!els.app) return 0;
    var style = window.getComputedStyle(els.app);
    return (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
  }

  function logicalHeight() {
    var height = BAR_HEIGHT + appChromeHeight();
    if (!els.list.hidden) height += Math.min(LIST_MAX, contentHeight(els.list));
    return height;
  }

  function applyWindowSize() {
    if (!state.shell) return;
    var factor = state.scale;
    EFBridge.zoom(factor);
    /* Height is rounded up: with a fractional scale the window could end up
       a fraction of a pixel shorter than the content and show a scrollbar. */
    EFBridge.size(Math.round(BASE_WIDTH * factor), Math.ceil(logicalHeight() * factor));
  }

  /* ---------- rendering ---------- */

  function setStatus(text, cls) {
    /* The window itself never shows status plates. */
    if (state.shell) return;
    if (!els.status) return;
    if (!text) {
      els.status.hidden = true;
      els.status.textContent = '';
      return;
    }
    els.status.hidden = false;
    els.status.textContent = text;
    els.status.className = 'status' + (cls ? ' ' + cls : '');
  }

  function rowHtml(entry, index) {
    var item = entry.item;
    if (item.k === 'cmd') {
      /* Command rows: no descriptions — the name plus the command-favorite star. */
      var cmdFav = isCmdFav(item);
      return '<div class="row' + (index === state.highlighted ? ' hl' : '') + '" data-idx="' + index + '">' +
        '<span class="name">' + EFSearch.highlight(item.n, entry.indices) + '</span>' +
        '<span class="star' + (cmdFav ? ' on' : '') + '">' + (cmdFav ? '★' : '☆') + '</span>' +
        '</div>';
    }
    var fav = isFav(item);
    /* Favorite star on the right; kind badges (vfx/vtr/…) are not shown. */
    return '<div class="row' + (index === state.highlighted ? ' hl' : '') + '" data-idx="' + index + '">' +
      '<span class="name">' + EFSearch.highlight(item.n, entry.indices) + '</span>' +
      '<span class="star' + (fav ? ' on' : '') + '">' + (fav ? '★' : '☆') + '</span>' +
      '</div>';
  }

  function showList(visible) {
    els.list.hidden = !visible;
    if (!visible) els.list.innerHTML = '';
  }

  function renderResults(entries) {
    var groups = EFSearch.groupByKind(entries);
    state.visible = [];
    var html = '';

    for (var g = 0; g < groups.length; g++) {
      var group = groups[g];
      html += '<div class="group"><div class="ghead">' +
        EFSearch.escapeHtml(t('group_' + group.kind)) +
        '<span class="gcount">' + group.entries.length + '</span></div>';
      for (var e = 0; e < group.entries.length; e++) {
        var index = state.visible.length;
        state.visible.push(group.entries[e]);
        html += rowHtml(group.entries[e], index);
      }
      html += '</div>';
    }

    if (!state.visible.length) {
      html = '<div class="empty">' + EFSearch.escapeHtml(t('nothingFound')) + '</div>';
    }

    els.list.innerHTML = html;
    showList(true);
    if (state.highlighted >= state.visible.length) state.highlighted = 0;
    updateHighlightClasses();
    applyWindowSize();
  }

  /* Recent list (double click on the input): flat list, up to 3 items. */
  function renderRecentList(entries) {
    state.visible = [];
    var html = '<div class="group"><div class="ghead">' +
      EFSearch.escapeHtml(t('recentTitle')) + '<span class="gcount">' + entries.length + '</span></div>';
    for (var i = 0; i < entries.length; i++) {
      state.visible.push(entries[i]);
      html += rowHtml(entries[i], i);
    }
    html += '</div>';

    els.list.innerHTML = html;
    showList(true);
    if (state.highlighted >= state.visible.length) state.highlighted = 0;
    updateHighlightClasses();
    applyWindowSize();
  }

  /*
   * Command mode (lead icon / ` key / the command hotkey): the list comes
   * from the host ($._EFF_.listCommands — built-in + user .jsx files) and is
   * filtered by the query through the same engine as effects, so layout
   * tolerance ("щкп" → Organize) works here too. The keyword "all" lists
   * every command; an empty query keeps the bar collapsed.
   */
  function renderCommands() {
    /* In the mode there is no ` prefix in the input — the whole query filters. */
    var rest = state.cmdMode ? state.query : (EFCommands.restOfQuery(state.query) || '');
    rest = rest.replace(/^\s+|\s+$/g, '');
    /* "all" (any case, any keyboard layout) is the show-all keyword: it
       empties the query for the engine — no token matching, the wide
       limit — while the non-empty input keeps the list open. In the
       favorites / recents sub-modes it shows that whole sub-list. */
    var q = EFCommands.isShowAllQuery(rest) ? '' : rest;

    function draw(list) {
      /* Command recents: the dblclick sub-mode on an empty query. */
      if (state.cmdMode && state.cmdRecentMode && !q) {
        var recentEntries = [];
        for (var ri = 0; ri < state.cmdRecents.length && recentEntries.length < RECENTS_MAX; ri++) {
          for (var ci = 0; ci < list.length; ci++) {
            if (idOf({ k: 'cmd', n: list[ci].name }) === state.cmdRecents[ri]) {
              recentEntries.push({ item: { k: 'cmd', n: list[ci].name }, score: 0, indices: [] });
              break;
            }
          }
        }
        if (!recentEntries.length) {
          els.list.innerHTML = '<div class="empty">' + EFSearch.escapeHtml(t('cmdRecentEmpty')) + '</div>';
          showList(true);
          state.visible = [];
          applyWindowSize();
          return;
        }
        renderRecentList(recentEntries);
        return;
      }

      var items = [];
      for (var i = 0; i < list.length; i++) {
        items.push({ k: 'cmd', n: list[i].name, desc: list[i].desc || '', source: list[i].source || '' });
      }
      /* Command favorites/recents double as ranking boosts in the engine. */
      var results = EFSearch.search(items, q, {
        kinds: { cmd: true },
        favorites: state.cmdFavs,
        recents: state.cmdRecents,
        onlyFavorites: state.cmdFavMode,
        limit: q ? 50 : 500
      });
      if (!results.length && state.cmdFavMode && !q) {
        els.list.innerHTML = '<div class="empty">' + EFSearch.escapeHtml(t('cmdFavoritesEmpty')) + '</div>';
        showList(true);
        state.visible = [];
        applyWindowSize();
        return;
      }
      renderResults(results);
    }

    if (state.commandsList) { draw(state.commandsList); return; }

    els.list.innerHTML = '<div class="empty">' + EFSearch.escapeHtml(t('loadingCommands')) + '</div>';
    showList(true);
    state.visible = [];
    applyWindowSize();
    if (state.commandsLoading) return;

    state.commandsLoading = true;
    hostCall('listCommands', [], function (res) {
      state.commandsLoading = false;
      if (res && res.ok && res.data && res.data.commands instanceof Array) {
        state.commandsList = res.data.commands;
      } else {
        state.commandsList = [];
        setStatus(t('statusError', [res && res.error ? res.error : t('unknownError')]), 'err');
      }
      /* The query may have changed while the list was loading. */
      if (state.cmdMode || EFCommands.isCommandQuery(state.query)) renderCommands();
    });
  }

  function render() {
    var query = state.query;
    var empty = (query.length === 0);

    /* Empty query opens the list only in a list mode; a bare command mode
       (like the bare search) keeps the bar collapsed. */
    if (empty && !state.favMode && !state.recentMode &&
        !(state.cmdMode && (state.cmdFavMode || state.cmdRecentMode))) {
      /* Window: empty query — just the search bar. */
      state.visible = [];
      showList(false);
      applyWindowSize();
      return;
    }

    /* Command mode: entered by clicking the lead icon or by the ` key
       (the character itself never lands in the input). Effects are not
       searched in this mode, and the effect database is not required. */
    if (state.cmdMode || (window.EFCommands && EFCommands.isCommandQuery(query))) {
      renderCommands();
      return;
    }

    if (empty && state.recentMode) {
      var recentList = [];
      for (var ri = 0; ri < state.recents.length && recentList.length < RECENTS_MAX; ri++) {
        var recentEntry = itemById(state.recents[ri]);
        if (!recentEntry || !state.kinds[recentEntry.k]) continue;
        recentList.push({ item: recentEntry, score: 0, indices: [] });
      }
      if (!recentList.length) {
        els.list.innerHTML = '<div class="empty">' + EFSearch.escapeHtml(t('recentEmpty')) + '</div>';
        showList(true);
        state.visible = [];
        applyWindowSize();
        return;
      }
      renderRecentList(recentList);
      return;
    }

    if (state.loading && !state.items.length) {
      els.list.innerHTML = '<div class="empty">' + EFSearch.escapeHtml(t('loadingEffects')) + '</div>';
      showList(true);
      state.visible = [];
      applyWindowSize();
      return;
    }

    if (!state.items.length && !state.mock) {
      els.list.innerHTML = '<div class="empty">' + EFSearch.escapeHtml(t('noDatabase')) + '</div>';
      showList(true);
      state.visible = [];
      applyWindowSize();
      return;
    }

    var results;
    if (empty) {
      results = EFSearch.search(state.items, '', {
        kinds: state.kinds, favorites: state.favs, onlyFavorites: true, limit: 500
      });
      if (!results.length) {
        els.list.innerHTML = '<div class="empty">' + EFSearch.escapeHtml(t('favoritesEmpty')) + '</div>';
        showList(true);
        state.visible = [];
        applyWindowSize();
        return;
      }
    } else {
      results = EFSearch.search(state.items, query, {
        kinds: state.kinds,
        favorites: state.favs,
        recents: state.recents,
        onlyFavorites: state.favMode,
        strict: state.searchStrict,
        limit: 200
      });
    }

    renderResults(results);
  }

  function updateHighlightClasses() {
    var rows = els.list.querySelectorAll('.row');
    for (var i = 0; i < rows.length; i++) {
      var idx = parseInt(rows[i].getAttribute('data-idx'), 10);
      if (idx === state.highlighted) rows[i].classList.add('hl');
      else rows[i].classList.remove('hl');
    }
  }

  function setHighlighted(index) {
    if (!state.visible.length) return;
    if (index < 0) index = state.visible.length - 1;
    if (index >= state.visible.length) index = 0;
    state.highlighted = index;
    updateHighlightClasses();
    var row = els.list.querySelector('.row.hl');
    if (row && row.scrollIntoView) {
      try { row.scrollIntoView({ block: 'nearest' }); } catch (e) { /* old CEF */ }
    }
  }

  function move(delta) { setHighlighted(state.highlighted + delta); }

  /* While the input has text, a clear (×) icon replaces the favorite star. */
  function syncTypingState() {
    if (!els.app) return;
    var typing = !!(els.search && els.search.value.length);
    if (typing) els.app.classList.add('typing');
    else els.app.classList.remove('typing');
  }

  function focusSearch() {
    if (!els.search) return;
    els.search.focus();
    try { els.search.select(); } catch (e) { /* ignore */ }
  }

  /* ---------- apply ---------- */

  function applyEntry(atStart) {
    if (state.busy) return;
    var entry = state.visible[state.highlighted];
    if (!entry) return;
    var item = entry.item;
    if (item.k === 'cmd') { runCommand(item); return; }
    state.busy = true;
    setStatus(t('statusBusy', [item.n]), 'busy');

    hostCall('apply', [item.k, item.n, !!atStart], function (res) {
      state.busy = false;
      if (res && res.ok) {
        var d = res.data || {};
        pushRecent(item);
        state.query = '';
        if (els.search) els.search.value = '';
        state.highlighted = 0;
        syncTypingState();
        render();
        var msg = (d.mode === 'edit')
          ? t('statusAppliedEdit', [d.name || item.n, d.applied])
          : (d.mode === 'selection')
            ? t('statusAppliedSelection', [d.name || item.n, d.applied])
            : t('statusApplied', [d.name || item.n, d.applied]);
        if (d.skippedLocked) msg += t('statusLockedSkipped', [d.skippedLocked]);
        if (item.k === 'vtr' || item.k === 'atr') {
          if (d.durationFrames === null || d.durationFrames === undefined) msg += t('statusDurationUnknown');
          else if (d.durationMatched === false) msg += t('statusDurationClamped', [d.durationFrames]);
        }
        if (d.failed) msg += t('statusAppliedFailed', [d.failed]);
        if (d.verified === false) msg += t('statusUnverified');
        setStatus(msg, 'ok');
        if (state.shell) EFBridge.hide();
        else focusSearch();
      } else {
        setStatus(t('statusError', [res && res.error ? res.error : t('unknownError')]), 'err');
        focusSearch();
      }
    });
  }

  /* Running a command records it to the command recents; the run itself
     still shows no status messages (user decision). On success the window
     hides itself (like apply); on failure it stays open with the query
     intact. */
  function runCommand(item) {
    if (state.busy) return;
    state.busy = true;
    hostCall('runCommand', [item.n], function (res) {
      state.busy = false;
      if (res && res.ok) {
        pushCmdRecent(item);
        state.query = '';
        if (els.search) els.search.value = '';
        state.highlighted = 0;
        syncTypingState();
        render();
        if (state.shell) EFBridge.hide();
        else focusSearch();
      } else {
        focusSearch();
      }
    });
  }

  function toggleFavAt(index) {
    var entry = state.visible[index];
    if (!entry) return;
    toggleFav(entry.item);
    render();
    setStatus(t('statusFavorite', [entry.item.n, t(isFav(entry.item) ? 'favAdded' : 'favRemoved')]));
    focusSearch();
  }

  function toggleCmdFavAt(index) {
    var entry = state.visible[index];
    if (!entry) return;
    toggleCmdFav(entry.item);
    render();
    setStatus(t('statusFavorite', [entry.item.n, t(isCmdFav(entry.item) ? 'favAdded' : 'favRemoved')]));
    focusSearch();
  }

  /* ---------- keyboard ---------- */

  function onKey(e) {
    if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
      e.preventDefault();
      focusSearch();
      return;
    }

    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); return; }
    if (e.key === 'Enter') {
      var tag = e.target && e.target.tagName ? e.target.tagName : '';
      if (tag === 'BUTTON') return;
      e.preventDefault();
      applyEntry(e.shiftKey);
      return;
    }
    if (e.key === 'Escape') {
      if (els.search && els.search.value) {
        state.query = '';
        els.search.value = '';
        state.highlighted = 0;
        syncTypingState();
        syncPlaceholder();
        render();
        focusSearch();
      } else if (state.cmdFavMode) {
        toggleCmdFavMode(false);
      } else if (state.cmdRecentMode) {
        toggleCmdRecentMode(false);
      } else if (state.recentMode) {
        toggleRecentMode(false);
      } else if (state.favMode) {
        toggleFavMode(false);
      } else if (state.cmdMode) {
        toggleCmdMode(false);
      } else if (state.shell) {
        EFBridge.hide();
      } else if (els.search) {
        els.search.blur();
      }
    }
  }

  /* ---------- session reset ---------- */

  /* Closing the window (Esc, outside click, hotkey, apply) or showing it
     again always starts from a clean bar: query and modes are reset. */
  function resetSession() {
    state.query = '';
    state.favMode = false;
    state.recentMode = false;
    state.cmdMode = false;
    state.cmdFavMode = false;
    state.cmdRecentMode = false;
    state.highlighted = 0;
    if (els.search) {
      els.search.value = '';
      els.search.placeholder = t('searchPlaceholder');
    }
    syncTypingState();
    syncCmdState();
    syncFavBtn();
    applyStaticTexts();
    render();
  }

  /* ---------- modes ---------- */

  /* The lead icon reflects the command mode: magnifier ↔ backtick. */
  function syncCmdState() {
    if (els.app) els.app.classList.toggle('cmdmode', !!state.cmdMode);
  }

  /* The star button is lit in the effect favorites mode and, inside the
     command mode, in the command favorites mode. */
  function syncFavBtn() {
    if (els.favBtn) {
      els.favBtn.classList.toggle('on', state.favMode || (state.cmdMode && state.cmdFavMode));
    }
  }

  function toggleFavMode(force) {
    if (state.cmdMode) { toggleCmdFavMode(force); return; }
    state.favMode = (force === undefined) ? !state.favMode : !!force;
    if (state.favMode) {
      state.recentMode = false;
      state.cmdMode = false;
      syncCmdState();
    }
    state.highlighted = 0;
    syncFavBtn();
    syncPlaceholder();
    render();
    focusSearch();
  }

  /* Double click on the empty input — show/hide recents. */
  function toggleRecentMode(force) {
    state.recentMode = (force === undefined) ? !state.recentMode : !!force;
    if (state.recentMode) {
      state.favMode = false;
      state.cmdMode = false;
      syncCmdState();
    }
    state.highlighted = 0;
    syncFavBtn();
    syncPlaceholder();
    render();
  }

  /* Command mode: by clicking the lead icon (magnifier ↔ backtick) or by
     the ` key — the character itself never lands in the input. */
  function toggleCmdMode(force) {
    state.cmdMode = (force === undefined) ? !state.cmdMode : !!force;
    if (state.cmdMode) {
      state.favMode = false;
      state.recentMode = false;
    } else {
      state.cmdFavMode = false;
      state.cmdRecentMode = false;
    }
    syncCmdState();
    state.highlighted = 0;
    syncFavBtn();
    syncPlaceholder();
    render();
    focusSearch();
  }

  /* Sub-modes of the command mode, mirroring the effect favorites and
     recents: the star button and the double click on the empty input. */
  function toggleCmdFavMode(force) {
    state.cmdFavMode = (force === undefined) ? !state.cmdFavMode : !!force;
    if (state.cmdFavMode) {
      state.cmdRecentMode = false;
      state.favMode = false;
      state.recentMode = false;
    }
    state.highlighted = 0;
    syncFavBtn();
    syncPlaceholder();
    render();
    focusSearch();
  }

  function toggleCmdRecentMode(force) {
    state.cmdRecentMode = (force === undefined) ? !state.cmdRecentMode : !!force;
    if (state.cmdRecentMode) {
      state.cmdFavMode = false;
      state.favMode = false;
      state.recentMode = false;
    }
    state.highlighted = 0;
    syncFavBtn();
    syncPlaceholder();
    render();
  }

  /* ---------- database ---------- */

  function applyDb(data) {
    /* Hide pseudo-effects that are absent from the Effects panel (see search.js). */
    state.items = EFSearch.filterHidden(data.items || []);
    state.counts = { vfx: 0, afx: 0, vtr: 0, atr: 0 };
    for (var i = 0; i < state.items.length; i++) {
      var k = state.items[i].k;
      if (Object.prototype.hasOwnProperty.call(state.counts, k)) state.counts[k]++;
    }
    state.dbError = null;
    if (state.shell) {
      EFBridge.log('db: ' + state.items.length + ' (' + state.counts.vfx + 'vfx/' + state.counts.afx + 'afx/' +
        state.counts.vtr + 'vtr/' + state.counts.atr + 'atr)');
    }
    render();
  }

  function flattenParts() {
    var items = [];
    for (var k = 0; k < KINDS.length; k++) {
      var kind = KINDS[k];
      var names = state.parts[kind] || [];
      for (var i = 0; i < names.length; i++) items.push({ k: kind, n: names[i] });
    }
    return items;
  }

  function applyPartial() {
    /* Hide pseudo-effects that are absent from the Effects panel (see search.js). */
    state.items = EFSearch.filterHidden(flattenParts());
    state.counts = { vfx: 0, afx: 0, vtr: 0, atr: 0 };
    for (var i = 0; i < state.items.length; i++) {
      var k = state.items[i].k;
      if (Object.prototype.hasOwnProperty.call(state.counts, k)) state.counts[k]++;
    }
    render();
  }

  function finishLoading() {
    state.loading = false;
    applyPartial();
    if (state.shell) {
      EFBridge.log('db: ' + state.items.length + ' (' + state.counts.vfx + 'vfx/' + state.counts.afx + 'afx/' +
        state.counts.vtr + 'vtr/' + state.counts.atr + 'atr)');
    }
  }

  /*
   * Effects database: cache first (instant). A cache left from a previous
   * Premiere version is also shown right away and silently rebuilt in the
   * background. With no cache all kinds are requested at once (the host
   * runs them sequentially) and results appear as they become ready;
   * listKind answers cached kinds instantly and enumerates through QE
   * only the missing ones.
   */
  function loadDatabase(force) {
    if (state.mock) { applyDb({ items: MOCK_DB, notes: [] }); return; }

    state.loading = true;
    state.highlighted = 0;
    setStatus(t('statusLoading'), 'busy');
    if (state.shell) EFBridge.log('db: start' + (force ? ' (refresh)' : ''));
    render();

    /* quiet=true — background rebuild for a stale cache: the already shown
       list is kept and the loading indicator is untouched. */
    function loadParts(quiet) {
      if (!quiet) state.parts = { vfx: [], afx: [], vtr: [], atr: [] };
      var remaining = KINDS.length;

      function accept(kind, res) {
        if (res && res.ok && res.data) {
          if (res.data.names instanceof Array) {
            state.parts[kind] = res.data.names;
          } else if (typeof res.data.namesJson === 'string') {
            try {
              var cached = JSON.parse(res.data.namesJson);
              if (cached instanceof Array) state.parts[kind] = cached;
            } catch (eParse) {
              if (state.shell) EFBridge.log('db cache (' + kind + '): ' + eParse);
            }
          }
        } else if (state.shell) {
          EFBridge.log('db error (' + kind + '): ' + ((res && res.error) ? res.error : 'empty'));
        }
        remaining--;
        if (remaining === 0) {
          if (quiet) {
            applyPartial();
            if (state.shell) EFBridge.log('db: background rebuild done');
          } else {
            finishLoading();
          }
        } else {
          applyPartial();
        }
      }

      for (var i = 0; i < KINDS.length; i++) {
        (function (kind) {
          if (state.shell) EFBridge.log('db: request ' + kind);
          hostCall('listKind', [kind], function (res) { accept(kind, res); });
        })(KINDS[i]);
      }
    }

    function readCache() {
      hostCall('getDatabase', [], function (res) {
        var payload = null;
        var stale = false;
        if (res && res.ok && res.data && typeof res.data.json === 'string') {
          stale = res.data.stale === true;
          try { payload = JSON.parse(res.data.json); } catch (e) { payload = null; }
        }
        if (payload && payload.kinds) {
          state.parts = { vfx: [], afx: [], vtr: [], atr: [] };
          for (var k = 0; k < KINDS.length; k++) {
            var kind = KINDS[k];
            if (payload.kinds[kind] instanceof Array) state.parts[kind] = payload.kinds[kind];
          }
          finishLoading();
          if (stale && !force) {
            /* Premiere version changed: the old list is already shown,
               silently rebuild the database — it is replaced as kinds
               become ready. */
            if (state.shell) EFBridge.log('db: cache from a previous version — rebuilding in background');
            loadParts(true);
          }
          return;
        }
        loadParts(false);
      });
    }

    if (force) hostCall('resetCache', [], function () { readCache(); });
    else readCache();
  }
  function runDiagnostics() {
    setStatus('…', 'busy');
    hostCall('diagnostics', [], function (res) {
      if (res && res.ok) {
        var d = res.data || {};
        var methods = d.qeProjectMethods || [];
        setStatus(t('statusDiag', [d.appVersion, methods.length, t(d.hasGetAudioTransitionList ? 'yes' : 'no')]), 'demo');
      } else {
        setStatus(t('statusError', [res && res.error ? res.error : t('unknownError')]), 'err');
      }
    });
  }

  /* ---------- init ---------- */

  function init() {
    els.search = document.getElementById('search');
    els.list = document.getElementById('list');
    els.status = document.getElementById('status');
    els.bar = document.getElementById('bar');
    els.lead = document.getElementById('lead');
    els.favBtn = document.getElementById('favBtn');
    els.clearInput = document.getElementById('clearInputBtn');
    els.app = document.getElementById('app');

    state.shell = !!(window.EFBridge && EFBridge.isShell);
    state.mock = !state.shell && !window.__adobe_cep__;
    if (state.shell) document.body.classList.add('shell');

    /* Default strings are English. */
    applyPrefs(loadLocalPrefs(), true);
    if (state.shell && EFBridge.position) EFBridge.position(state.position);
    document.title = 'Effects Finder';

    /* --- events --- */

    if (els.search) {
      els.search.addEventListener('input', function () {
        /* ` never lands in the input (the keydown handler catches it); this
           is the paste fallback: it toggles the mode and is removed. */
        var v = els.search.value;
        var toggle = false;
        if (v.indexOf('`') !== -1) {
          v = v.split('`').join('');
          toggle = true;
        }
        if (!state.cmdMode && v && EFCommands.isCommandQuery(v)) {
          v = EFCommands.restOfQuery(v);
          toggle = true;
        }
        if (toggle) {
          els.search.value = v;
          state.query = v;
          toggleCmdMode();
          return;
        }
        state.query = els.search.value;
        state.highlighted = 0;
        syncTypingState();
        syncPlaceholder();
        if (state.query === '?diag') { runDiagnostics(); return; }
        render();
      });

      /* ` — the physical key (it produces ё on a Russian layout) — toggles
         the command mode; the character itself never lands in the input. */
      els.search.addEventListener('keydown', function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.code === 'Backquote' || e.key === '`') {
          e.preventDefault();
          if (!e.repeat) toggleCmdMode();
        }
      });

      /* Double click on the empty input — recents (up to 3 items). */
      els.search.addEventListener('dblclick', function () {
        if (els.search.value) return;
        if (state.cmdMode) toggleCmdRecentMode();
        else toggleRecentMode();
      });
    }

    document.addEventListener('keydown', onKey);

    window.addEventListener('focus', function () {
      window.setTimeout(function () { focusSearch(); }, 0);
    });

    if (els.list) {
      els.list.addEventListener('click', function (e) {
        var row = e.target;
        while (row && row !== els.list && !(row.classList && row.classList.contains('row'))) {
          row = row.parentNode;
        }
        if (!row || row === els.list) return;
        var idx = parseInt(row.getAttribute('data-idx'), 10);
        if (isNaN(idx)) return;
        state.highlighted = idx;
        if (e.target.classList && e.target.classList.contains('star')) {
          var clicked = state.visible[idx];
          if (clicked && clicked.item && clicked.item.k === 'cmd') toggleCmdFavAt(idx);
          else toggleFavAt(idx);
        }
        else applyEntry(false);
      });
    }

    /* Dragging — by the empty part of the search bar. */
    if (state.shell && els.bar) {
      els.bar.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        var target = e.target;
        if (!target) return;
        /* A click on a button or its SVG icon is a click, not a drag. */
        if (target.closest && target.closest('button')) return;
        /* The lead icon toggles the mode on click; its drag starts from the
           mousemove handler below once the cursor actually moves. */
        if (target.closest && target.closest('#lead')) return;
        if (target === els.search || (target.closest && target.closest('input'))) return;
        e.preventDefault();
        EFBridge.drag();
      });
    }

    /* Lead icon: a click toggles the command mode; if the cursor moves while
       the button is held, it is a window drag instead of a toggle. */
    if (els.lead) {
      var leadDown = null;
      els.lead.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault(); /* keep the focus in the input */
        leadDown = { x: e.clientX, y: e.clientY, dragged: false };
      });
      if (state.shell) {
        document.addEventListener('mousemove', function (e) {
          if (!leadDown || leadDown.dragged) return;
          if (!(e.buttons & 1)) return;
          if (Math.abs(e.clientX - leadDown.x) + Math.abs(e.clientY - leadDown.y) <= 4) return;
          leadDown.dragged = true;
          EFBridge.drag();
        });
      }
      els.lead.addEventListener('click', function () {
        var down = leadDown;
        leadDown = null;
        if (down && down.dragged) return;
        toggleCmdMode();
      });
    }

    if (els.favBtn) {
      els.favBtn.addEventListener('click', function () { toggleFavMode(); });
    }
    if (els.clearInput) {
      els.clearInput.addEventListener('click', function () {
        /* Clear the input only — the window stays open. */
        state.query = '';
        if (els.search) els.search.value = '';
        state.highlighted = 0;
        syncTypingState();
        syncPlaceholder();
        render();
        focusSearch();
      });
    }

    /* Shell messages: re-read settings on show (they are changed in the panel). */
    if (state.shell && EFBridge.onMessage) {
      EFBridge.onMessage(function (msg) {
        if (msg.type === 'hello') {
          /* the current combo is read by the settings panel */
        } else if (msg.type === 'shown') {
          resetSession();
          if (msg.cmd) toggleCmdMode(true); /* opened by the command hotkey */
          focusSearch();
          EFBridge.log('shown, items=' + state.items.length);
          refreshPrefs();
        } else if (msg.type === 'hidden') {
          resetSession();
        }
      });
    }

    /* --- start --- */

    if (state.mock) {
      loadDatabase();
    } else {
      var persistent = state.shell
        ? function (next) { next(); }
        : function (next) {
            evalHost("app.setExtensionPersistent && app.setExtensionPersistent('com.effectsfinder.panel', 1)", next);
          };
      persistent(function () {
        ensureHostLoaded(function (okHost) {
          if (!okHost) {
            state.dbError = t('statusHostMissing');
            render();
            return;
          }
          hostCall('loadPrefs', [], function (res) {
            var loaded = false;
            if (res && res.ok && res.data && typeof res.data.json === 'string' && res.data.json) {
              try { applyPrefs(JSON.parse(res.data.json), true); loaded = true; } catch (e) { loaded = false; }
            }
            /* The shell localStorage mirrors the real settings (they are
               changed in the panel): sync the cache so the page does not send
               the shell a stale position. Only when the round trip actually
               succeeded — persisting the (possibly default) localStorage
               state after a failed loadPrefs would clobber the user's saved
               settings (e.g. position); the shell re-reads prefs.json on
               every show anyway. */
            if (state.shell) {
              if (loaded) {
                persistPrefs();
                if (EFBridge.position) EFBridge.position(state.position);
              }
              applyWindowSize();
            } else if (!loaded) {
              persistPrefs();
            }
            loadDatabase();
          });
        });
      });
    }

    applyStaticTexts();
    render();
    applyWindowSize();
    focusSearch();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

