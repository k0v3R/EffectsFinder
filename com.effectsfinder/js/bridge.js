/*
 * EffectsFinder — transport to Premiere for two environments:
 *  - CEP panel (dockable): plain window.__adobe_cep__.evalScript;
 *  - native frameless window (WebView2): messages to the shell, which puts
 *    the ExtendScript into the CEP launcher file mailbox and returns the result.
 *
 * The interface is the same: EFBridge.evalScript(script, callback).
 *
 * Also hosts the shared call stack both frontends use: t(), parseHostResult(),
 * hostCall(), ensureHostLoaded() — with a pluggable mock hook for demo mode.
 */
(function (root) {
  'use strict';

  var isShell = false;
  try {
    isShell = !!(window.chrome && window.chrome.webview && window.chrome.webview.postMessage);
  } catch (e) { /* not WebView2 */ }
  if (!isShell && typeof location !== 'undefined' && /[?&]shell=1/.test(location.search)) {
    isShell = true;
  }

  var seq = 0;
  var pending = {};
  var extraHandler = null;
  var api;

  /* Safety-net timeout for shell evals. Must stay ABOVE the shell's own 180 s
     mailbox ceiling (EffectsFinderShell.cs — HANDOFF §2.13): a cold QE
     enumeration runs ~60 s, and a shorter net delivers a synthetic
     "EvalScript error." while the real result is still on its way. */
  var SHELL_EVAL_TIMEOUT_MS = 200000;

  function post(message) {
    try { window.chrome.webview.postMessage(message); } catch (e) { /* ignore */ }
  }

  if (isShell) {
    try {
      window.chrome.webview.addEventListener('message', function (event) {
        var msg = event.data || {};
        if (msg.type === 'evalResult') {
          var entry = pending[msg.id];
          if (!entry) return;
          delete pending[msg.id];
          window.clearTimeout(entry.timer);
          entry.cb(msg.result === undefined || msg.result === null ? '' : String(msg.result));
          return;
        }
        if (typeof extraHandler === 'function') {
          try { extraHandler(msg); } catch (e) { /* ignore */ }
        }
      });
    } catch (e) { /* ignore */ }
  }

  /* ---------- shared transport (window and panel both use this) ---------- */

  function t(key, params) {
    return (root.EFStrings) ? root.EFStrings.t(key, params) : key;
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
    if (api.mock && typeof api.mockCall === 'function') { api.mockCall(name, args, cb); return; }
    var literal = '';
    for (var i = 0; i < args.length; i++) {
      if (i) literal += ',';
      /* JSON.stringify leaves U+2028/U+2029 raw (they are valid JSON), but the
         ExtendScript (ES3) parser treats them as line terminators inside
         string literals — a name with either would break the call with
         "EvalScript error.". Escape them. */
      literal += JSON.stringify(args[i] === undefined ? null : args[i])
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
    }
    api.evalScript('$._EFF_.' + name + '(' + literal + ')', function (res) {
      cb(parseHostResult(res));
    });
  }

  /* CEP system path: URL-decode, drop "file://", fix the Windows drive letter
     ("/C:/..." -> "C:/..."). Twin of sysPath() in launcher/index.html — keep
     both in sync. */
  function cepSystemPath(kind) {
    return decodeURI(window.__adobe_cep__.getSystemPath(kind))
      .replace(/^file:\/\//, '')
      .replace(/^\/([A-Za-z]:)/, '$1');
  }

  function ensureHostLoaded(cb) {
    if (api.mock) { cb(true); return; }
    api.evalScript('typeof $._EFF_', function (r) {
      if (String(r) === 'object') { cb(true); return; }
      if (isShell) { cb(false); return; }
      var extPath = '';
      try { extPath = cepSystemPath('extension'); } catch (e) { extPath = ''; }
      if (!extPath) { cb(false); return; }
      extPath = String(extPath).replace(/\\/g, '/');
      api.evalScript('try { $.evalFile("' + extPath + '/jsx/ppro.jsx"); } catch (eLoad) {}', function () {
        api.evalScript('typeof $._EFF_', function (r2) { cb(String(r2) === 'object'); });
      });
    });
  }

  root.EFBridge = api = {
    isShell: isShell,

    /* The shell-eval safety net (see the constant above); testable. */
    SHELL_EVAL_TIMEOUT_MS: SHELL_EVAL_TIMEOUT_MS,

    /* Demo mode: the frontend sets .mock = true and registers .mockCall
       (the window and the panel mock different host methods). */
    mock: false,
    mockCall: null,

    /* Localized string; an unknown key is returned as is. */
    t: t,

    /* Shared transport: parse a host reply, call a $._EFF_ method,
       make sure jsx/ppro.jsx is loaded. */
    parseHostResult: parseHostResult,
    hostCall: hostCall,
    ensureHostLoaded: ensureHostLoaded,

    /* CEP extension folder path (empty outside CEP); panel uses it to read
       CSXS/manifest.xml without a sync XHR. */
    cepSystemPath: function (kind) {
      try {
        if (!window.__adobe_cep__ || typeof window.__adobe_cep__.getSystemPath !== 'function') return '';
        return cepSystemPath(kind);
      } catch (e) {
        return '';
      }
    },

    /* Run ExtendScript. Outside a host returns an empty string (demo mode). */
    evalScript: function (script, callback) {
      var cb = (typeof callback === 'function') ? callback : function () {};

      if (isShell) {
        var id = 'j' + (++seq) + '-' + (new Date()).getTime();
        var timer = window.setTimeout(function () {
          var late = pending[id];
          if (!late) return;
          delete pending[id];
          late.cb('EvalScript error.');
        }, SHELL_EVAL_TIMEOUT_MS);
        pending[id] = { cb: cb, timer: timer };
        post({ type: 'eval', id: id, script: String(script) });
        return;
      }

      try {
        if (window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === 'function') {
          window.__adobe_cep__.evalScript(script, cb);
          return;
        }
      } catch (e) { /* ignore */ }

      cb('');
    },

    /* Hide the window (shell only). */
    hide: function () {
      if (isShell) post({ type: 'hide' });
    },

    /* Start dragging the window (shell only). */
    drag: function () {
      if (isShell) post({ type: 'drag' });
    },

    /* Where to show the window: 'cursor' — at the cursor, 'center' — screen center. */
    position: function (mode) {
      if (isShell) post({ type: 'position', mode: String(mode) });
    },

    /* Request window height: search bar ↔ expanded list ↔ settings. */
    size: function (width, height) {
      if (isShell) post({ type: 'size', w: String(Math.round(width)), h: String(Math.round(height)) });
    },

    /* UI scale (WebView2 ZoomFactor). */
    zoom: function (factor) {
      if (isShell) post({ type: 'zoom', factor: String(factor) });
    },

    /* Messages the window handles: shown, hidden. */
    onMessage: function (handler) {
      extraHandler = handler;
    },

    log: function (text) {
      if (isShell) post({ type: 'log', text: String(text) });
    }
  };
})(typeof self !== 'undefined' ? self : this);
