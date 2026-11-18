'use strict';
/*
 * EffectsFinder MCP server (stdio, zero-dependency).
 *
 * Exposes the extension's file mailbox (%APPDATA%\EffectsFinder\bridge) as an
 * MCP tool set, so an MCP client (ZCode, Claude Desktop, ...) can probe and
 * drive the running Premiere Pro the same way the manual probe workflow does:
 * drop req-<id>.json {id, script}, poll res-<id>.json {id, result, ok[, error]}.
 *
 * The invisible CEP launcher must be alive (Premiere running) — its heartbeat
 * file launcher-alive.txt is checked before every command.
 *
 * Tools:
 *   ef_state       — read-only snapshot (app version, project, active sequence);
 *   ef_effects     — effect/transition names for a kind (vfx/afx/vtr/atr) via
 *                    $._EFF_.listKind (a cold-cache QE run can take ~60 s; the
 *   ef_run_command — run a command by name via $._EFF_.runCommand (MUTATING);
 *   ef_probe       — run arbitrary ES3 ExtendScript in Premiere (MUTATING,
 *                    use the probed-recipe discipline).
 *
 * Guards (adopted from IsaiahDupree/premiere-pro-mcp): 500 KB script cap and a
 * System.callSystem block; a 30 s response timeout with a structured error.
 *
 * Run:  with a node.exe bundled with an Adobe app (it is not on PATH), e.g.:
 *       "<Adobe app folder>\node.exe" tools\mcp-server.js
 * Env:  EF_BRIDGE_DIR (override the bridge folder), EF_TIMEOUT_MS (default 30000).
 * The server never writes to stdout except MCP responses; logs go to stderr.
 */

var fs = require('fs');
var path = require('path');

var MAX_SCRIPT_SIZE = 500 * 1024;
var DEFAULT_TIMEOUT_MS = 30000;
/* Cold-cache QE enumeration can take ~60 s (README); the shell's own
   per-request ceiling is 180 s (EffectsFinderShell.cs PumpResponses) — that
   is the natural cap for ef_effects. */
var EFFECTS_TIMEOUT_MS = 180000;
var HEARTBEAT_MAX_AGE_MS = 5 * 60 * 1000;
var POLL_MS = 100;
var SERVER_INFO = { name: 'effectsfinder-mcp', version: '1.0.0' };
/* Protocol versions this server speaks. The stdio base protocol subset it
   implements (initialize / tools / ping over newline-delimited JSON-RPC) is
   identical across these revisions, so all three are declared supported.
   initialize echoes the client's version when it is in the list and
   otherwise answers with the newest supported one (the MCP handshake rule)
   — never a blind echo of an unknown version. */
var SUPPORTED_PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18'];
var LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[SUPPORTED_PROTOCOL_VERSIONS.length - 1];

/* ---------- bridge client ---------- */

function bridgePaths(opts) {
  var dir = opts && opts.bridgeDir;
  if (!dir) {
    var base = process.env.EF_BRIDGE_DIR;
    if (!base) {
      var appData = process.env.APPDATA || path.join(process.env.HOME || process.env.USERPROFILE || '', 'AppData', 'Roaming');
      base = path.join(appData, 'EffectsFinder', 'bridge');
    }
    dir = base;
  }
  return { bridgeDir: dir, alivePath: path.join(path.dirname(dir), 'launcher-alive.txt') };
}

function makeBridgeClient(opts) {
  opts = opts || {};
  var f = opts.fs || fs;
  var pollMs = opts.pollMs || POLL_MS;
  var timeoutMs = opts.timeoutMs ? Number(opts.timeoutMs) : (process.env.EF_TIMEOUT_MS ? Number(process.env.EF_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS);
  var paths = bridgePaths(opts);
  var counter = 0;

  function checkAlive() {
    try {
      var st = f.statSync(paths.alivePath);
      var age = Date.now() - st.mtimeMs;
      if (age > HEARTBEAT_MAX_AGE_MS) {
        return { alive: false, reason: 'launcher heartbeat is stale (' + Math.round(age / 1000) + ' s old) — Premiere or the launcher is frozen' };
      }
      return { alive: true, reason: '' };
    } catch (e) {
      return { alive: false, reason: 'launcher heartbeat not found (' + paths.alivePath + ') — is Premiere running with the EffectsFinder extension loaded?' };
    }
  }

  function guard(script) {
    if (typeof script !== 'string' || script.length === 0) return 'script is required';
    if (script.length > MAX_SCRIPT_SIZE) return 'script exceeds ' + MAX_SCRIPT_SIZE + ' bytes size limit';
    if (/System\s*\.\s*callSystem/.test(script)) return 'System.callSystem is blocked';
    return null;
  }

  function stripBom(text) {
    if (text.charCodeAt(0) === 0xFEFF) return text.substring(1);
    return text;
  }

  function cleanup(name) {
    try { f.unlinkSync(paths.bridgeDir + '/' + name); } catch (e) { /* nothing to clean */ }
  }

  /* Runs the script through the mailbox; resolves with
     {ok, result, error} — never rejects. callOpts.timeoutMs overrides the
     client default for a single call (ef_effects needs the long ceiling). */
  function sendCommand(script, callOpts) {
    return new Promise(function (resolve) {
      var bad = guard(script);
      if (bad) return resolve({ ok: false, result: '', error: bad });

      var alive = checkAlive();
      if (!alive.alive) return resolve({ ok: false, result: '', error: alive.reason });

      var effTimeout = callOpts && callOpts.timeoutMs ? Number(callOpts.timeoutMs) : timeoutMs;
      counter++;
      var id = 'mcp' + Date.now() + '-' + counter;
      var reqName = 'req-' + id + '.json';
      var resName = 'res-' + id + '.json';

      /* Publish atomically, the same way the shell writes req (temp + move):
         the launcher's 50 ms pump could otherwise catch a just-created,
         half-flushed file, fail to parse it and DELETE the request. The
         .tmp name matches neither the req-*.json pump glob nor the res
         scans. */
      var reqPath = paths.bridgeDir + '/' + reqName;
      var reqTmp = reqPath + '.tmp';
      try {
        f.writeFileSync(reqTmp, JSON.stringify({ id: id, script: script }));
        try { f.unlinkSync(reqPath); } catch (eDel) { /* not there */ }
        f.renameSync(reqTmp, reqPath);
      } catch (e) {
        try { f.unlinkSync(reqTmp); } catch (e2) { /* nothing to clean */ }
        return resolve({ ok: false, result: '', error: 'cannot write the request file: ' + e.message });
      }

      var deadline = Date.now() + effTimeout;
      var lastParseError = '';
      function poll() {
        var text = null;
        try { text = f.readFileSync(paths.bridgeDir + '/' + resName, 'utf8'); } catch (e) { text = null; }
        if (text === null) {
          if (Date.now() >= deadline) {
            cleanup(reqName);
            return resolve({ ok: false, result: '', error: 'timeout after ' + effTimeout + ' ms waiting for the launcher response — is the EffectsFinder launcher alive in Premiere?' });
          }
          return setTimeout(poll, pollMs);
        }
        var msg = null;
        try { msg = JSON.parse(stripBom(text)); } catch (e) {
          /* A torn response file: not fatal — the next tick re-reads it.
             Only give up at the deadline. */
          lastParseError = e.message;
          if (Date.now() >= deadline) {
            cleanup(reqName);
            cleanup(resName);
            return resolve({ ok: false, result: '', error: 'malformed response JSON: ' + lastParseError });
          }
          return setTimeout(poll, pollMs);
        }
        cleanup(reqName);
        cleanup(resName);
        var result = msg && msg.result !== undefined && msg.result !== null ? String(msg.result) : '';
        var okFlag = msg && msg.ok !== undefined ? !!msg.ok : result.lastIndexOf('EvalScript error', 0) !== 0;
        resolve({ ok: okFlag, result: result, error: okFlag ? '' : (msg && msg.error ? String(msg.error) : result || 'unknown error') });
      }
      setTimeout(poll, pollMs);
    });
  }

  return {
    sendCommand: sendCommand,
    checkAlive: checkAlive,
    paths: paths,
    timeoutMs: timeoutMs
  };
}

/* ---------- ES3 script builders (run inside Premiere) ---------- */

function es3Escape(s) {
  s = String(s);
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (c === '"') out += '\\"';
    else if (c === '\\') out += '\\\\';
    else if (c === '\n') out += '\\n';
    else if (c === '\r') out += '\\r';
    else if (c === '\t') out += '\\t';
    else out += c;
  }
  return out;
}

/* Read-only snapshot. Standalone ES3 (does not rely on $._EFF_): hand-built
   JSON, ES3 has no JSON.stringify. */

function buildStateScript() {
  return [
    '(function () {',
    '  function esc(s) {',
    '    s = String(s); var out = "";',
    '    for (var i = 0; i < s.length; i++) {',
    '      var c = s.charAt(i);',
    '      if (c === \'"\') out += \'\\\\"\';',
    '      else if (c === \'\\\\\') out += \'\\\\\\\\\';',
    '      else if (c === \'\\n\') out += \'\\\\n\';',
    '      else if (c === \'\\r\') out += \'\\\\r\';',
    '      else if (c === \'\\t\') out += \'\\\\t\';',
    '      else out += c;',
    '    }',
    '    return out;',
    '  }',
    '  var p = [];',
    '  try { p.push(\'"app":"\' + esc(app.version) + \'"\'); } catch (e0) { p.push(\'"app":"?"\'); }',
    '  try { p.push(\'"project":"\' + esc(app.project.name) + \'"\'); } catch (e1) { p.push(\'"project":null\'); }',
    '  try {',
    '    var seq = app.project.activeSequence;',
    '    if (seq) {',
    '      var ps = 0;',
    '      try { ps = Number(seq.time.seconds); if (!isFinite(ps)) ps = 0; } catch (eT) { ps = 0; }',
    '      var sel = 0;',
    '      /* seq.selection READ throws TypeError on 26.2.2 — count per clip. */',
    '      try {',
    '        for (var vi = 0; vi < seq.videoTracks.numTracks; vi++) {',
    '          var vtr = seq.videoTracks[vi];',
    '          for (var ci = 0; ci < vtr.clips.numItems; ci++) {',
    '            try { if (vtr.clips[ci].isSelected() === true) sel++; } catch (eC) {}',
    '          }',
    '        }',
    '        for (var ai = 0; ai < seq.audioTracks.numTracks; ai++) {',
    '          var atr = seq.audioTracks[ai];',
    '          for (var ci2 = 0; ci2 < atr.clips.numItems; ci2++) {',
    '            try { if (atr.clips[ci2].isSelected() === true) sel++; } catch (eC2) {}',
    '          }',
    '        }',
    '      } catch (eS) { sel = 0; }',
    '      p.push(\'"sequence":{"name":"\' + esc(seq.name) + \'","videoTracks":\' + seq.videoTracks.numTracks + \',"audioTracks":\' + seq.audioTracks.numTracks + \',"selection":\' + sel + \',"playheadSeconds":\' + ps + \'}\');',
    '    } else {',
    '      p.push(\'"sequence":null\');',
    '    }',
    '  } catch (e2) { p.push(\'"sequence":null\'); }',
    '  try { p.push(\'"projectSelection":\' + app.project.selection.length); } catch (e3) { p.push(\'"projectSelection":0\'); }',
    '  return \'{"ok":true,"data":{\' + p.join(",") + \'}}\';',
    '})()'
  ].join('\n');
}

function buildListKindScript(kind) {
  return '$._EFF_.listKind("' + es3Escape(kind) + '")';
}

function buildRunCommandScript(name) {
  return '$._EFF_.runCommand("' + es3Escape(name) + '")';
}

/* Parses a host reply ("{\"ok\":true,\"data\":...}" JSON, or a raw string)
   into {ok, data?, error?, raw}. */
function parseHostReply(result) {
  var text = result === undefined || result === null ? '' : String(result);
  if (text.charAt(0) === '{') {
    try {
      var msg = JSON.parse(text);
      if (msg && typeof msg.ok === 'boolean') {
        return { ok: msg.ok, data: msg.data, error: msg.error, raw: text };
      }
    } catch (e) { /* fall through to raw */ }
  }
  /* A non-JSON reply is a legitimate plain-string result, except the CEP
     sentinel that marks a thrown/failed script. */
  var bad = text.lastIndexOf('EvalScript error', 0) === 0;
  return { ok: !bad, data: undefined, error: bad ? text : '', raw: text };
}

/* ---------- MCP surface ---------- */

var TOOLS = [
  {
    name: 'ef_state',
    description: 'Read-only snapshot of the running Premiere Pro: app version, project name, active sequence (name, track counts, timeline selection count, playhead). Fails with a structured error when Premiere or the EffectsFinder launcher is not running.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'ef_effects',
    description: 'List the effect/transition names installed in this Premiere for one kind, exactly as the UI names them (locale-correct). Kinds: vfx = video effects, afx = audio effects, vtr = video transitions, atr = audio transitions. The first call with a cold cache enumerates through QE and can take tens of seconds; later calls are instant (per-kind file cache). A cold run waits up to ~3 minutes (the shell request ceiling).',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['vfx', 'afx', 'vtr', 'atr'] } },
      required: ['kind'],
      additionalProperties: false
    }
  },
  {
    name: 'ef_run_command',
    description: 'Run a built-in or user EffectsFinder command by its exact name (e.g. "Smart Bins", "Auto Bins", "Smart Nest", "Remove Transitions") inside the running Premiere. MUTATING: this edits the real project; the user runs commands from the UI themselves, so ask before using. Errors come back as ok:false with a message.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        operationId: { type: 'string', description: 'Optional idempotency key: repeating a call with the same key returns the stored result (replayed:true) without executing again — use it to retry safely after a timeout.' },
        expectSequence: { type: 'string', description: 'Optional exact active-sequence name; the call refuses without dispatching when the active sequence differs.' }
      },
      required: ['name'],
      additionalProperties: false
    }
  },
  {
    name: 'ef_probe',
    description: 'Run an ES3-compatible ExtendScript snippet inside the running Premiere Pro (the project-scripting engine: app, app.project, QE DOM via app.enableQE()). Can be MUTATING. Rules: ES3 only (var, no arrow functions, no JSON.stringify, reserved words are deadly), verify the active sequence before touching it, prefer reads over writes. Results should be returned as a JSON string built by hand. Supports an optional operationId (idempotent retry) and expectSequence (refuses without dispatching when the active sequence differs).',
    inputSchema: {
      type: 'object',
      properties: {
        script: { type: 'string' },
        operationId: { type: 'string', description: 'Optional idempotency key: repeating a call with the same key returns the stored result (replayed:true) without executing again — use it to retry safely after a timeout.' },
        expectSequence: { type: 'string', description: 'Optional exact active-sequence name; the call refuses without dispatching when the active sequence differs.' }
      },
      required: ['script'],
      additionalProperties: false
    }
  }
];

/* Handles one parsed JSON-RPC message; resolves to the response object, or
   null when nothing should be sent (notifications, malformed input). */
function createServer(bridge) {
  /* Idempotency replay (adopted from leancoderkavy/premiere-pro-mcp):
     mutating tools accept an optional operationId; completed results are kept
     in an LRU cache (cap 256, their constant) and a repeat call returns the
     stored result with replayed:true instead of dispatching again — a
     timeout+retry can no longer execute a mutation twice. Pre-dispatch
     refusals (expected_sequence guard, state-probe failures) are NOT cached:
     they must re-evaluate on every retry. */
  var REPLAY_MAX = 256;
  var replayMap = {};
  var replayOrder = [];

  function replayGet(key) {
    if (!Object.prototype.hasOwnProperty.call(replayMap, key)) return null;
    var idx = replayOrder.indexOf(key);
    if (idx !== -1) {
      replayOrder.splice(idx, 1);
      replayOrder.push(key);
    }
    return replayMap[key];
  }

  function replayPut(key, entry) {
    if (Object.prototype.hasOwnProperty.call(replayMap, key)) return;
    replayMap[key] = entry;
    replayOrder.push(key);
    while (replayOrder.length > REPLAY_MAX) {
      var oldest = replayOrder.shift();
      delete replayMap[oldest];
    }
  }

  function toolText(value, isError) {
    var body = { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
    if (isError) body.isError = true;
    return body;
  }

  function dispatchTool(name, args) {
    args = args || {};
    if (name === 'ef_probe') {
      return bridge.sendCommand(String(args.script || '')).then(function (r) {
        var host = parseHostReply(r.result);
        var ok = r.ok && host.ok;
        return toolText({
          ok: ok,
          data: ok ? host.data : undefined,
          error: ok ? undefined : (r.error || host.error || 'unknown error'),
          raw: host.raw
        }, !ok);
      });
    }
    if (name === 'ef_state') {
      return bridge.sendCommand(buildStateScript()).then(function (r) {
        var host = parseHostReply(r.result);
        var ok = r.ok && host.ok;
        return toolText(ok ? { ok: true, data: host.data } : { ok: false, error: r.error || host.error }, !ok);
      });
    }
    if (name === 'ef_effects') {
      var kind = String(args.kind || '');
      if (['vfx', 'afx', 'vtr', 'atr'].indexOf(kind) === -1) {
        return Promise.resolve(toolText({ ok: false, error: 'kind must be one of vfx, afx, vtr, atr' }, true));
      }
      return bridge.sendCommand(buildListKindScript(kind), { timeoutMs: EFFECTS_TIMEOUT_MS }).then(function (r) {
        var host = parseHostReply(r.result);
        if (!r.ok || !host.ok) {
          return toolText({ ok: false, error: r.error || host.error }, true);
        }
        var d = host.data || {};
        var names = d.names;
        if (!names && d.namesJson) {
          try { names = JSON.parse(d.namesJson); } catch (e) { names = null; }
        }
        return toolText({ ok: true, kind: kind, count: names ? names.length : 0, names: names || [], cached: !!d.cached });
      });
    }
    if (name === 'ef_run_command') {
      var cmdName = String(args.name || '').trim();
      if (!cmdName) return Promise.resolve(toolText({ ok: false, error: 'name is required' }, true));
      return bridge.sendCommand(buildRunCommandScript(cmdName)).then(function (r) {
        var host = parseHostReply(r.result);
        var ok = r.ok && host.ok;
        var d = host.data || {};
        return toolText({
          ok: ok,
          message: d.message !== undefined ? d.message : (ok ? 'command ran' : (r.error || host.error || 'command failed')),
          raw: host.raw
        }, !ok);
      });
    }
    return Promise.resolve({ error: { code: -32602, message: 'Unknown tool: ' + name } });
  }

  /* Mutating tools (ef_probe / ef_run_command) go through the idempotency
     replay and the optional expected_sequence guard; read-only tools pass
     straight through. */
  function runTool(name, args) {
    args = args || {};
    var mutating = name === 'ef_probe' || name === 'ef_run_command';
    var opKey = mutating && typeof args.operationId === 'string' && args.operationId.trim() !== '' ? args.operationId.trim() : null;
    if (opKey) {
      var hit = replayGet(opKey);
      if (hit) {
        hit.payload.replayed = true;
        return Promise.resolve(toolText(hit.payload, hit.isError));
      }
    }
    var expectSeq = mutating && typeof args.expectSequence === 'string' && args.expectSequence.trim() !== '' ? args.expectSequence.trim() : null;
    var cacheable = true;
    var run = function () { return dispatchTool(name, args); };
    if (expectSeq) {
      run = function () {
        return bridge.sendCommand(buildStateScript()).then(function (sr) {
          var sh = parseHostReply(sr.result);
          var active = sh.ok && sh.data && sh.data.sequence ? String(sh.data.sequence.name || '') : null;
          if (!sh.ok || active === null) {
            cacheable = false;
            return toolText({ ok: false, error: 'cannot verify expected_sequence: ' + (sr.error || sh.error || 'state probe failed') }, true);
          }
          if (active !== expectSeq) {
            cacheable = false;
            return toolText({ ok: false, error: 'expected_sequence mismatch: active sequence is "' + active + '", expected "' + expectSeq + '" — nothing was dispatched' }, true);
          }
          return dispatchTool(name, args);
        });
      };
    }
    return run().then(function (res) {
      if (opKey && cacheable && res && res.content) {
        try {
          replayPut(opKey, { payload: JSON.parse(res.content[0].text), isError: !!res.isError });
        } catch (e) { /* an unparseable result is not cached */ }
      }
      return res;
    });
  }

  function handle(msg) {
    if (!msg || typeof msg !== 'object') return Promise.resolve(null);
    var isRequest = msg.id !== undefined && msg.id !== null;
    var respond = function (result) {
      return isRequest ? { jsonrpc: '2.0', id: msg.id, result: result } : null;
    };
    var fail = function (code, message) {
      return isRequest ? { jsonrpc: '2.0', id: msg.id, error: { code: code, message: message } } : null;
    };

    switch (msg.method) {
      case 'initialize':
        var requested = msg.params && msg.params.protocolVersion ? String(msg.params.protocolVersion) : LATEST_PROTOCOL_VERSION;
        return Promise.resolve(respond({
          protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.indexOf(requested) !== -1 ? requested : LATEST_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO
        }));
      case 'ping':
        return Promise.resolve(respond({}));
      case 'tools/list':
        return Promise.resolve(respond({ tools: TOOLS }));
      case 'tools/call':
        var params = msg.params || {};
        return runTool(String(params.name || ''), params.arguments).then(function (body) {
          if (body && body.error) return fail(body.error.code, body.error.message);
          return respond(body);
        });
      default:
        /* Unknown notifications are ignored; unknown requests get a method error. */
        return Promise.resolve(fail(-32601, 'Method not found: ' + String(msg.method)));
    }
  }

  return {
    handle: handle,
    tools: TOOLS
  };
}

/* ---------- stdio main ---------- */

function main() {
  var bridge = makeBridgeClient({});
  var server = createServer(bridge);
  var queue = Promise.resolve();

  function log(m) {
    try { process.stderr.write('[effectsfinder-mcp] ' + m + '\n'); } catch (e) { /* ignore */ }
  }

  var buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', function (chunk) {
    buffer += chunk;
    var idx = buffer.indexOf('\n');
    while (idx !== -1) {
      var line = buffer.substring(0, idx).trim();
      buffer = buffer.substring(idx + 1);
      if (line) {
        var msg = null;
        try { msg = JSON.parse(line); } catch (e) {
          log('malformed JSON-RPC line ignored: ' + e.message);
          msg = null;
        }
        if (msg) {
          (function (current) {
            queue = queue.then(function () {
              return server.handle(current);
            }).then(function (response) {
              if (response) process.stdout.write(JSON.stringify(response) + '\n');
            }).catch(function (e) {
              log('handler error: ' + (e && e.message ? e.message : e));
              if (current && current.id !== undefined && current.id !== null) {
                process.stdout.write(JSON.stringify({
                  jsonrpc: '2.0',
                  id: current.id,
                  error: { code: -32603, message: 'Internal error: ' + String(e && e.message ? e.message : e) }
                }) + '\n');
              }
            });
          })(msg);
        }
      }
      idx = buffer.indexOf('\n');
    }
  });
  process.stdin.on('end', function () {
    log('stdin closed, exiting');
  });

  log('started; bridge dir: ' + bridge.paths.bridgeDir + ' (timeout ' + bridge.timeoutMs + ' ms)');
}

module.exports = {
  makeBridgeClient: makeBridgeClient,
  createServer: createServer,
  parseHostReply: parseHostReply,
  es3Escape: es3Escape,
  buildStateScript: buildStateScript,
  buildListKindScript: buildListKindScript,
  buildRunCommandScript: buildRunCommandScript,
  TOOLS: TOOLS,
  bridgePaths: bridgePaths
};

if (require.main === module) main();
