'use strict';
/*
 * EffectsFinder MCP server tests (tools/mcp-server.js).
 * Run: node tools/test-mcp-server.js
 *
 * The file bridge is a mock (req/res files in memory, the "launcher" answers
 * after a short delay), the MCP surface is verified as pure logic: guards,
 * heartbeat checks, req/res protocol, timeout cleanup, JSON-RPC handling.
 */

var MCP = require('./mcp-server.js');

var passed = 0;
var failed = 0;

function ok(cond, name, extra) {
  if (cond) {
    passed++;
    console.log('  \u2713 ' + name);
  } else {
    failed++;
    console.log('  \u2717 ' + name + (extra ? ' \u2014 ' + extra : ''));
  }
}

/* ---------- mocks ---------- */

var ALIVE = '/userdata/EffectsFinder/launcher-alive.txt';
var BRIDGE = '/userdata/EffectsFinder/bridge';

function makeMockFs(opts) {
  opts = opts || {};
  var files = {};
  function norm(p) { return String(p).replace(/\\/g, '/'); }
  return {
    files: files,
    statSync: function (p) {
      if (norm(p) === ALIVE) {
        if (opts.noHeartbeat) throw new Error('missing');
        return { mtimeMs: opts.heartbeatAgeMs ? Date.now() - opts.heartbeatAgeMs : Date.now() };
      }
      throw new Error('missing');
    },
    writeFileSync: function (p, data) {
      files[p] = String(data);
    },
    renameSync: function (a, b) {
      if (!(a in files)) throw new Error('missing');
      files[b] = files[a];
      delete files[a];
      /* Simulate the launcher: a published request gets its response after a
         configurable delay (default 20 ms). */
      var pub = norm(b);
      if (!opts.silentLauncher && pub.indexOf('/req-') !== -1 && pub.slice(-5) === '.json') {
        var id = pub.substring(pub.indexOf('/req-') + 5, pub.length - '.json'.length);
        var resPath = BRIDGE + '/res-' + id + '.json';
        setTimeout(function () {
          if (opts.malformedFirst) {
            /* A torn write first: the client must re-poll, not give up. */
            files[resPath] = '{ partial';
            setTimeout(function () {
              files[resPath] = JSON.stringify({ id: id, result: 'ok', ok: true });
            }, 15);
            return;
          }
          files[resPath] = opts.launcherReply
            ? opts.launcherReply(id)
            : JSON.stringify({ id: id, result: 'ok', ok: true });
        }, opts.launcherDelayMs || 20);
      }
    },
    readFileSync: function (p) {
      if (!(p in files)) throw new Error('missing');
      return files[p];
    },
    unlinkSync: function (p) {
      if (!(p in files)) throw new Error('missing');
      delete files[p];
    }
  };
}

function makeBridge(opts) {
  var mockFs = makeMockFs(opts);
  var client = MCP.makeBridgeClient({
    fs: mockFs,
    bridgeDir: BRIDGE,
    pollMs: 5,
    timeoutMs: opts && opts.timeoutMs ? opts.timeoutMs : 300
  });
  client.files = mockFs.files;
  client.mockFs = mockFs;
  return client;
}

function makeFakeBridge() {
  var captured = [];
  return {
    captured: captured,
    sendCommand: function (script) {
      captured.push(script);
      return Promise.resolve({ ok: true, result: '{"ok":true,"data":{"message":"done"}}' });
    }
  };
}

function parseText(response) {
  return JSON.parse(response.result.content[0].text);
}

/* ---------- bridge client ---------- */

var clientTests = (async function () {
  console.log('guards:');
  var b1 = makeBridge();
  var r = await b1.sendCommand('System.callSystem("cmd")');
  ok(r.ok === false && r.error.indexOf('callSystem') !== -1, 'System.callSystem is blocked', r.error);
  r = await b1.sendCommand('');
  ok(r.ok === false && r.error.indexOf('required') !== -1, 'an empty script is rejected');
  r = await b1.sendCommand(new Array(500 * 1024 + 10).join('x'));
  ok(r.ok === false && r.error.indexOf('size limit') !== -1, 'the 500 KB size cap holds');
  ok(Object.keys(b1.paths) && b1.paths.bridgeDir === BRIDGE, 'bridge dir is taken from options');

  console.log('heartbeat:');
  var b2 = makeBridge({ noHeartbeat: true });
  r = await b2.sendCommand('1+1');
  ok(r.ok === false && r.error.indexOf('Premiere') !== -1, 'missing heartbeat → structured error', r.error);
  var b3 = makeBridge({ heartbeatAgeMs: 10 * 60 * 1000 });
  r = await b3.sendCommand('1+1');
  ok(r.ok === false && r.error.indexOf('stale') !== -1, 'stale heartbeat → structured error', r.error);

  console.log('mailbox protocol:');
  var b4 = makeBridge();
  r = await b4.sendCommand('typeof $._EFF_');
  ok(r.ok === true && r.result === 'ok', 'the launcher answer comes back as the result', JSON.stringify(r));
  var leftover = Object.keys(b4.files).filter(function (p) { return p.indexOf('/req-') !== -1 || p.indexOf('/res-') !== -1; });
  ok(leftover.length === 0, 'request and response files are cleaned up after success', leftover.join(','));
  r = await makeBridge({ launcherReply: function () { return '{"id":"x","result":"EvalScript error.","ok":false,"error":"EvalScript error."}'; } })
    .sendCommand('syntax (');
  ok(r.ok === false && r.error === 'EvalScript error.', 'ok:false envelope → error surfaced', JSON.stringify(r));
  r = await makeBridge({ launcherReply: function (id) { return '{ broken'; } }).sendCommand('1+1');
  ok(r.ok === false && r.error.indexOf('malformed') !== -1, 'malformed response JSON → structured error', r.error);

  console.log('atomic request publish:');
  var b6 = makeBridge();
  var directReqWrites = [];
  var origSync = b6.mockFs.writeFileSync;
  b6.mockFs.writeFileSync = function (p, d) {
    if (/\/req-[^/]+\.json$/.test(String(p).replace(/\\/g, '/'))) directReqWrites.push(p);
    return origSync(p, d);
  };
  r = await b6.sendCommand('typeof $._EFF_');
  ok(r.ok === true && r.result === 'ok', 'a published request is still answered', JSON.stringify(r));
  ok(directReqWrites.length === 0, 'the request is never written directly under its final name', directReqWrites.join(','));
  ok(Object.keys(b6.files).every(function (p) { return p.slice(-4) !== '.tmp'; }),
    'no tmp files survive the round trip', Object.keys(b6.files).join(','));

  console.log('torn response retry:');
  var b7 = makeBridge({ malformedFirst: true });
  r = await b7.sendCommand('1+1');
  ok(r.ok === true && r.result === 'ok', 'a torn response is re-polled until the full one lands', JSON.stringify(r));

  console.log('timeout:');
  var b5 = makeBridge({ silentLauncher: true, timeoutMs: 60 });
  var started = Date.now();
  r = await b5.sendCommand('1+1');
  var waited = Date.now() - started;
  ok(r.ok === false && r.error.indexOf('timeout') !== -1, 'timeout → structured error', JSON.stringify(r));
  ok(waited >= 50 && waited < 1000, 'timeout waits the configured time', String(waited));

  console.log('per-call timeout override:');
  var t1 = makeBridge({ launcherDelayMs: 80, timeoutMs: 50 });
  var rt = await t1.sendCommand('1+1', { timeoutMs: 500 });
  ok(rt.ok === true && rt.result === 'ok', 'a per-call override outlives a slow launcher', JSON.stringify(rt));
  var rt2 = await t1.sendCommand('1+1');
  ok(rt2.ok === false && rt2.error.indexOf('timeout after 50 ms') !== -1, 'without the override the client default applies', rt2.error);
})();

/* ---------- JSON-RPC surface ---------- */

var rpcTests = (async function () {
  console.log('json-rpc surface:');
  var fake = makeFakeBridge();
  var server = MCP.createServer(fake);

  var resp = await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  ok(resp && resp.result && resp.result.protocolVersion === '2025-06-18', 'initialize echoes the requested protocol version', JSON.stringify(resp));
  ok(resp.result.serverInfo && resp.result.serverInfo.name === 'effectsfinder-mcp', 'serverInfo present');
  ok(resp.result.capabilities && resp.result.capabilities.tools, 'tools capability declared');

  resp = await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  var names = resp.result.tools.map(function (t) { return t.name; });
  ok(names.join(',') === 'ef_state,ef_effects,ef_run_command,ef_probe', 'four tools listed in order', names.join(','));

  resp = await server.handle({ jsonrpc: '2.0', id: 3, method: 'ping' });
  ok(resp && resp.result && Object.keys(resp.result).length === 0, 'ping answers with an empty result');

  resp = await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  ok(resp === null, 'notifications produce no response');

  resp = await server.handle(null);
  ok(resp === null, 'a garbage message produces no response');

  resp = await server.handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  ok(resp && resp.error && resp.error.code === -32602, 'unknown tool → -32602', JSON.stringify(resp));

  console.log('tool calls:');
  resp = await server.handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ef_state', arguments: {} } });
  var body = parseText(resp);
  ok(body.ok === true && body.data && body.data.app === undefined, 'ef_state returns the parsed host envelope', resp.result.content[0].text);
  ok(fake.captured.length === 1 && fake.captured[0].indexOf('"app"') !== -1, 'ef_state sends the built-in snapshot script');

  resp = await server.handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ef_effects', arguments: { kind: 'bogus' } } });
  ok(resp.result.isError === true, 'ef_effects rejects an unknown kind');

  var listFake = makeFakeBridge();
  listFake.sendCommand = function () {
    return Promise.resolve({ ok: true, result: '{"ok":true,"data":{"kind":"vfx","namesJson":"[\\"Warp Stabilizer\\",\\"Gaussian Blur\\"]","cached":true}}' });
  };
  resp = await MCP.createServer(listFake).handle({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'ef_effects', arguments: { kind: 'vfx' } } });
  body = parseText(resp);
  ok(body.ok === true && body.count === 2 && body.names[0] === 'Warp Stabilizer', 'ef_effects parses namesJson from the cache', resp.result.content[0].text);

  resp = await server.handle({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'Smart Bins' } } });
  body = parseText(resp);
  ok(body.ok === true && body.message === 'done', 'ef_run_command surfaces the command message', resp.result.content[0].text);
  ok(fake.captured[fake.captured.length - 1] === '$._EFF_.runCommand("Smart Bins")', 'ef_run_command builds the host call');

  resp = await server.handle({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: '' } } });
  ok(resp.result.isError === true, 'ef_run_command requires a name');

  var probeFake = makeFakeBridge();
  probeFake.sendCommand = function (script) {
    return Promise.resolve({ ok: true, result: 'EvalScript error.' });
  };
  resp = await MCP.createServer(probeFake).handle({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'ef_probe', arguments: { script: 'syntax (' } } });
  ok(resp.result.isError === true, 'ef_probe flags an EvalScript error as a tool error', resp.result.content[0].text);

  resp = await server.handle({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'ef_probe', arguments: { script: '1+1' } } });
  ok(fake.captured[fake.captured.length - 1] === '1+1', 'ef_probe passes the script through verbatim');

  /* A bridge that answers the state script (used by the expected_sequence
     guard) and counts command dispatches separately. */
  function makeStateAwareBridge(seqName, opts) {
    opts = opts || {};
    var calls = { state: 0, command: 0 };
    return {
      calls: calls,
      sendCommand: function (script) {
        if (script.indexOf('"app"') !== -1) { /* the built-in snapshot script */
          calls.state++;
          return Promise.resolve({ ok: true, result: '{"ok":true,"data":{"app":"26.2.2","sequence":{"name":"' + seqName + '"}}}' });
        }
        calls.command++;
        if (opts.commandError) return Promise.resolve({ ok: false, result: 'EvalScript error.', error: 'EvalScript error.' });
        return Promise.resolve({ ok: true, result: '{"ok":true,"data":{"message":"done"}}' });
      }
    };
  }

  console.log('idempotency replay:');
  var rb = makeStateAwareBridge('Temp 1');
  var rs = MCP.createServer(rb);
  var callWith = function (id, opId, extra) {
    var args = { name: 'Smart Bins' };
    if (opId) args.operationId = opId;
    if (extra) for (var k in extra) args[k] = extra[k];
    return rs.handle({ jsonrpc: '2.0', id: id, method: 'tools/call', params: { name: 'ef_run_command', arguments: args } });
  };
  resp = await callWith(20, 'op-1');
  body = parseText(resp);
  ok(body.ok === true && body.message === 'done' && body.replayed === undefined, 'first call with an operationId dispatches normally', resp.result.content[0].text);
  ok(rb.calls.command === 1, 'the command reached the bridge once');
  resp = await callWith(21, 'op-1');
  body = parseText(resp);
  ok(body.replayed === true && body.message === 'done', 'a repeated operationId returns the stored result with replayed:true', resp.result.content[0].text);
  ok(rb.calls.command === 1, 'the repeat did not dispatch again');
  resp = await callWith(22, 'op-2');
  body = parseText(resp);
  ok(body.replayed === undefined && rb.calls.command === 2, 'a different operationId dispatches again');

  var eb = makeStateAwareBridge('Temp 1', { commandError: true });
  var es = MCP.createServer(eb);
  resp = await es.handle({ jsonrpc: '2.0', id: 23, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'X', operationId: 'op-err' } } });
  ok(resp.result.isError === true, 'a failed mutating call is a tool error');
  resp = await es.handle({ jsonrpc: '2.0', id: 24, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'X', operationId: 'op-err' } } });
  body = parseText(resp);
  ok(body.replayed === true && resp.result.isError === true && eb.calls.command === 1, 'an error result replays too (still one dispatch)', resp.result.content[0].text);

  var nb = makeStateAwareBridge('Temp 1');
  var ns = MCP.createServer(nb);
  await ns.handle({ jsonrpc: '2.0', id: 25, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'X' } } });
  await ns.handle({ jsonrpc: '2.0', id: 26, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'X' } } });
  ok(nb.calls.command === 2, 'without an operationId every call dispatches (backward compatible)');

  var vb = makeStateAwareBridge('Temp 1');
  var vs = MCP.createServer(vb);
  await vs.handle({ jsonrpc: '2.0', id: 27, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'X', operationId: 'evict-me' } } });
  for (var fill = 0; fill < 256; fill++) {
    await vs.handle({ jsonrpc: '2.0', id: 100 + fill, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'X', operationId: 'fill-' + fill } } });
  }
  ok(vb.calls.command === 257, 'the cache holds up to the cap', String(vb.calls.command));
  resp = await vs.handle({ jsonrpc: '2.0', id: 999, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'X', operationId: 'evict-me' } } });
  body = parseText(resp);
  ok(body.replayed === undefined && vb.calls.command === 258, 'the oldest entry is evicted beyond the cap and dispatches again');

  console.log('expected_sequence guard:');
  var sb = makeStateAwareBridge('Temp 1');
  var ss = MCP.createServer(sb);
  resp = await ss.handle({ jsonrpc: '2.0', id: 30, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'Smart Bins', expectSequence: 'Temp 1' } } });
  body = parseText(resp);
  ok(body.ok === true && body.message === 'done', 'a matching expectSequence dispatches', resp.result.content[0].text);
  ok(sb.calls.state === 1 && sb.calls.command === 1, 'the guard spent one state probe and one dispatch');
  resp = await ss.handle({ jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'Smart Bins', expectSequence: 'Wrong' } } });
  body = parseText(resp);
  ok(resp.result.isError === true && body.error.indexOf('expected_sequence mismatch') !== -1 && body.error.indexOf('nothing was dispatched') !== -1, 'a mismatch refuses with a structured error', resp.result.content[0].text);
  ok(sb.calls.command === 1, 'the mutating command was NOT dispatched on mismatch');
  await ss.handle({ jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'Smart Bins', expectSequence: 'Wrong', operationId: 'op-guard' } } });
  await ss.handle({ jsonrpc: '2.0', id: 33, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'Smart Bins', expectSequence: 'Wrong', operationId: 'op-guard' } } });
  ok(sb.calls.state === 4 && sb.calls.command === 1, 'guard refusals are not cached — every retry re-evaluates', JSON.stringify(sb.calls));

  var pb = makeStateAwareBridge('Temp 1');
  var ps = MCP.createServer(pb);
  resp = await ps.handle({ jsonrpc: '2.0', id: 34, method: 'tools/call', params: { name: 'ef_probe', arguments: { script: '1+1', expectSequence: 'Temp 1' } } });
  body = parseText(resp);
  ok(body.ok === true && pb.calls.command === 1, 'ef_probe supports the guard too', resp.result.content[0].text);

  var brokenBridge = makeStateAwareBridge('Temp 1');
  brokenBridge.sendCommand = function (script) {
    if (script.indexOf('"app"') !== -1) return Promise.resolve({ ok: false, result: '', error: 'timeout after 30000 ms' });
    return Promise.resolve({ ok: true, result: '{"ok":true,"data":{"message":"done"}}' });
  };
  resp = await MCP.createServer(brokenBridge).handle({ jsonrpc: '2.0', id: 35, method: 'tools/call', params: { name: 'ef_run_command', arguments: { name: 'X', expectSequence: 'Temp 1' } } });
  body = parseText(resp);
  ok(resp.result.isError === true && body.error.indexOf('cannot verify expected_sequence') !== -1, 'a failed state probe refuses without dispatching', resp.result.content[0].text);

  console.log('state script and ef_effects timeout:');
  /* the probed fact: seq.selection READ throws on 26.2.2 — the state script
     must count the selection per clip with isSelected() */
  var selApp = {
    version: '26.2.2',
    project: {
      name: 'P',
      activeSequence: {
        name: 'S',
        videoTracks: { numTracks: 1, 0: { clips: { numItems: 2, 0: { isSelected: function () { return true; } }, 1: { isSelected: function () { return false; } } } } },
        audioTracks: { numTracks: 1, 0: { clips: { numItems: 1, 0: { isSelected: function () { return true; } } } } }
      },
      selection: { length: 5 }
    }
  };
  var app = selApp; /* the script references the global name `app` */
  var selOut = JSON.parse(eval(MCP.buildStateScript()));
  ok(selOut.ok === true && selOut.data.sequence.selection === 2, 'the state script counts the selection per clip', JSON.stringify(selOut.data.sequence));

  var capB = { captured: [] };
  capB.sendCommand = function (script, callOpts) {
    capB.captured.push({ script: script, opts: callOpts });
    return Promise.resolve({ ok: true, result: '{"ok":true,"data":{"kind":"vfx","names":["A"]}}' });
  };
  resp = await MCP.createServer(capB).handle({ jsonrpc: '2.0', id: 40, method: 'tools/call', params: { name: 'ef_effects', arguments: { kind: 'vfx' } } });
  ok(capB.captured.length === 1 && capB.captured[0].opts && capB.captured[0].opts.timeoutMs === 180000, 'ef_effects waits the long shell ceiling', JSON.stringify(capB.captured[0].opts));
  body = parseText(resp);
  ok(body.ok === true && body.count === 1, 'ef_effects still parses the reply', resp.result.content[0].text);

  resp = await server.handle({ jsonrpc: '2.0', id: 36, method: 'tools/list' });
  var cmdTool = null;
  for (var ti = 0; ti < resp.result.tools.length; ti++) {
    if (resp.result.tools[ti].name === 'ef_run_command') cmdTool = resp.result.tools[ti];
  }
  ok(cmdTool && cmdTool.inputSchema.properties.operationId && cmdTool.inputSchema.properties.expectSequence, 'the mutating tool schema exposes operationId and expectSequence');
})();

Promise.all([clientTests, rpcTests]).then(function () {
  console.log('');
  if (failed) {
    console.log('FAILED: ' + failed + ', passed: ' + passed);
    process.exit(1);
  }
  console.log('All tests passed: ' + passed);
}).catch(function (e) {
  console.log('TEST RUNNER ERROR: ' + (e && e.stack ? e.stack : e));
  process.exit(2);
});
