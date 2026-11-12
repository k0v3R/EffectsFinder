/*
 * EffectsFinder — transport to Premiere for two environments:
 *  - CEP panel (dockable): plain CSInterface.evalScript;
 *  - native frameless window (WebView2): messages to the shell, which puts
 *    the ExtendScript into the CEP launcher file mailbox and returns the result.
 *
 * The interface is the same: EFBridge.evalScript(script, callback) — like CSInterface.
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

  function post(message) {
    try { window.chrome.webview.postMessage(message); } catch (e) { /* ignore */ }
  }

  if (isShell) {
    try {
      window.chrome.webview.addEventListener('message', function (event) {
        var msg = event.data || {};
        if (msg.type === 'evalResult') {
          var cb = pending[msg.id];
          if (!cb) return;
          delete pending[msg.id];
          cb(msg.result === undefined || msg.result === null ? '' : String(msg.result));
          return;
        }
        if (typeof extraHandler === 'function') {
          try { extraHandler(msg); } catch (e) { /* ignore */ }
        }
      });
    } catch (e) { /* ignore */ }
  }

  root.EFBridge = {
    isShell: isShell,

    /* Run ExtendScript. Outside a host returns an empty string (demo mode). */
    evalScript: function (script, callback) {
      var cb = (typeof callback === 'function') ? callback : function () {};

      if (isShell) {
        var id = 'j' + (++seq) + '-' + (new Date()).getTime();
        pending[id] = cb;
        post({ type: 'eval', id: id, script: String(script) });
        /* Safety net in case the shell/launcher never replied. */
        window.setTimeout(function () {
          if (pending[id]) {
            delete pending[id];
            cb('EvalScript error.');
          }
        }, 25000);
        return;
      }

      try {
        if (typeof CSInterface === 'function') {
          new CSInterface().evalScript(script, cb);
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

    /* Start resizing the window by its corner (shell only). */
    resize: function () {
      if (isShell) post({ type: 'resize' });
    },

    /* Request window height: search bar ↔ expanded list ↔ settings. */
    size: function (width, height) {
      if (isShell) post({ type: 'size', w: String(Math.round(width)), h: String(Math.round(height)) });
    },

    /* UI scale (WebView2 ZoomFactor). */
    zoom: function (factor) {
      if (isShell) post({ type: 'zoom', factor: String(factor) });
    },

    /* New key combo: modifiers (WinAPI bits), virtual key code, label. */
    setHotkey: function (mods, vk, label) {
      if (isShell) post({ type: 'hotkey', mods: String(mods), vk: String(vk), label: String(label) });
    },


    /* Messages the window handles: hello, hotkeyResult. */
    onMessage: function (handler) {
      extraHandler = handler;
    },

    log: function (text) {
      if (isShell) post({ type: 'log', text: String(text) });
    }
  };
})(typeof self !== 'undefined' ? self : this);
