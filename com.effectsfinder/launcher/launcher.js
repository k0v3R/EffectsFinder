/*
 * EffectsFinder — invisible launcher bridge (CEP).
 *
 * Architecture:
 *  - the search window is a native frameless process (hotkey/EffectsFinderShell.exe),
 *    the frame cannot be removed in CEP;
 *  - this invisible page lives for the whole Premiere session (StartOn
 *    ApplicationActivate), launches the shell and acts as its "hands" inside:
 *    the shell drops req-<id>.json {id, script}, the launcher runs the
 *    ExtendScript and writes res-<id>.json {id, result, ok[, error]}.
 *
 * Why a file mailbox instead of TCP: no ports and no firewall prompts.
 * Why nothing is written into the extension folder: Premiere checks the ZXP
 * signature on every start, and any write into the bundle breaks the signature.
 *
 * The module does not depend on the DOM: in Node tools/test-launcher.js runs it
 * with mocks.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api; /* Node: tests */
  }
  root.EFLauncher = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PUMP_MS = 50;

  function create(opts) {
    var fs = opts.fs;
    var cep = opts.cep;
    var log = opts.log || function () {};
    var setTimer = opts.setTimeout || function (fn, ms) { return setTimeout(fn, ms); };

    var dataDir = opts.userDataPath + '/EffectsFinder';
    var bridgeDir = dataDir + '/bridge';
    var alivePath = dataDir + '/launcher-alive.txt';
    var shellPath = opts.extPath + (opts.isMac ? '/hotkey/EffectsFinderShell' : '/hotkey/EffectsFinderShell.exe');

    var state = {
      started: false,
      spawned: false,
      spawnAttempts: 0,
      ticks: 0,
      handled: 0,
      evals: 0,
      errors: 0,
      swept: 0
    };

    function ok(r) { return !!r && r.err === 0; }

    function ensureDirs() {
      try { if (!ok(fs.stat(dataDir))) fs.makedir(dataDir); } catch (e) { /* ignore */ }
      try { if (!ok(fs.stat(bridgeDir))) fs.makedir(bridgeDir); } catch (e) { /* ignore */ }
    }

    function writeFile(path, text) {
      try { fs.writeFile(path, text); } catch (e) { /* ignore */ }
    }

    /* Launch the shell. Retried up to 5 times: on Premiere startup createProcess
       sometimes fires before the system is ready. */
    function spawnShell() {
      if (state.spawned || state.spawnAttempts >= 5) return state.spawned;
      state.spawnAttempts++;
      try {
        if (!ok(fs.stat(shellPath))) {
          log('shell not found: ' + shellPath);
          return false;
        }
      } catch (e) {
        log('shell stat: ' + e);
        return false;
      }
      try {
        opts.createProcess(shellPath, dataDir, opts.extPath);
        state.spawned = true;
        log('shell launched: ' + shellPath);
      } catch (e) {
        log('createProcess: ' + e);
      }
      return state.spawned;
    }

    /* Reply envelope: {id, result, ok} (+ error when ok=false). The shell reads
       "result" only — ok/error are additive for programmatic mailbox clients
       (tools/mcp-server.js, probes). "EvalScript error." is what CEP returns for
       a thrown/failed script (and what the shell's 180 s timeout writes back).

       Published atomically: write to res-<id>.json.tmp — a name none of the
       res-*.json readers scan (the shell's PumpResponses does
       Exists→ReadAllText→Delete, so a torn file used to come back null, get
       deleted and destroy the result) — then rename. */
    function writeResult(id, result) {
      var text = result === undefined || result === null ? '' : String(result);
      var bad = text.lastIndexOf('EvalScript error', 0) === 0;
      var msg = { id: id, result: text, ok: !bad };
      if (bad) msg.error = text;
      var out = JSON.stringify(msg);
      var resPath = bridgeDir + '/res-' + id + '.json';
      try {
        var tmpPath = resPath + '.tmp';
        fs.writeFile(tmpPath, out);
        var moved = fs.rename ? fs.rename(tmpPath, resPath) : null;
        if (!ok(moved)) writeFile(resPath, out); /* old-style fallback */
      } catch (e) {
        writeFile(resPath, out);
      }
    }

    /* Stale mailbox files: requests nobody will execute again (a leftover req
       would be EXECUTED on the next session start) and responses nobody waits
       for. The shell does its own res-*.json cleanup (>10 min) on its start;
       the startup pass here is unconditional (no shell is running yet), the
       periodic pass is age-gated (mtime in seconds, per cep.fs.stat). */
    var SWEEP_EVERY_TICKS = 200; /* 50 ms pump → about every 10 s */
    var SWEEP_AGE_SECONDS = 600; /* 10 min, same threshold as the shell */

    function isMailboxFile(name) {
      return (name.indexOf('req-') === 0 || name.indexOf('res-') === 0) && name.slice(-5) === '.json';
    }

    function sweepStale(nowMs, ageGated) {
      var list = null;
      try { list = fs.readdir(bridgeDir); } catch (e) { return 0; }
      if (!ok(list) || !list.data) return 0;
      var swept = 0;
      for (var i = 0; i < list.data.length; i++) {
        var name = String(list.data[i]);
        if (!isMailboxFile(name)) continue;
        if (ageGated) {
          var st = null;
          try { st = fs.stat(bridgeDir + '/' + name); } catch (e) { st = null; }
          var mtime = st && ok(st) && st.data ? Number(st.data.mtime) || 0 : 0;
          if (!mtime || (nowMs / 1000 - mtime) < SWEEP_AGE_SECONDS) continue;
        }
        try { fs.deleteFile(bridgeDir + '/' + name); swept++; } catch (e) { /* ignore */ }
      }
      return swept;
    }

    function handleRequest(name) {
      var reqPath = bridgeDir + '/' + name;
      var r = null;
      try { r = fs.readFile(reqPath); } catch (e) { r = null; }
      /* Deleted before execution so the request is never run twice. */
      try { fs.deleteFile(reqPath); } catch (e) { /* ignore */ }
      if (!ok(r) || !r.data) return;

      var msg = null;
      try { msg = JSON.parse(r.data); } catch (e) {
        /* With atomic req writes this means real corruption, not a torn read. */
        log('bad request JSON, dropped: ' + name);
        return;
      }
      if (!msg) return;

      var id = msg.id ? String(msg.id) : '';
      if (!id) return;

      if (typeof msg.script !== 'string') {
        /* Not our protocol — answer with an empty result so the window does not wait. */
        writeResult(id, '');
        state.handled++;
        return;
      }

      state.evals++;
      try {
        cep.evalScript(msg.script, function (result) {
          writeResult(id, result);
          state.handled++;
        });
      } catch (e) {
        state.errors++;
        log('evalScript: ' + e);
        writeResult(id, 'EvalScript error.');
        state.handled++;
      }
    }

    /* One pass: heartbeat + mailbox processing. Never throws. */
    function pumpOnce() {
      try {
        ensureDirs();
        writeFile(alivePath, String(new Date().getTime()));
        var list = null;
        try { list = fs.readdir(bridgeDir); } catch (e) { list = null; }
        if (ok(list) && list.data) {
          for (var i = 0; i < list.data.length; i++) {
            var name = String(list.data[i]);
            if (name.indexOf('req-') !== 0 || name.slice(-5) !== '.json') continue;
            try {
              handleRequest(name);
            } catch (e) {
              state.errors++;
              log('handle ' + name + ': ' + e);
            }
          }
        }
        if (state.ticks > 0 && state.ticks % SWEEP_EVERY_TICKS === 0) {
          state.swept += sweepStale(new Date().getTime(), true);
        }
        if (!state.spawned && state.ticks > 0 && state.ticks % 100 === 0) spawnShell();
      } catch (e) {
        state.errors++;
        log('pump: ' + e);
      }
      state.ticks++;
    }

    function tick() {
      pumpOnce();
      setTimer(tick, PUMP_MS);
    }

    function start() {
      if (state.started) return;
      state.started = true;
      ensureDirs();
      state.swept += sweepStale(new Date().getTime(), false); /* strays from the previous session */
      pumpOnce();      /* first pass right away: alive file and mailbox processing */
      spawnShell();
      setTimer(tick, PUMP_MS);
    }

    return {
      start: start,
      pumpOnce: pumpOnce,
      spawnShell: spawnShell,
      state: state,
      paths: {
        dataDir: dataDir,
        bridgeDir: bridgeDir,
        alivePath: alivePath,
        shellPath: shellPath
      }
    };
  }

  return {
    create: create,
    PUMP_MS: PUMP_MS
  };
});
