'use strict';
/*
 * EffectsFinder launcher tests (the file bridge "window → launcher → Premiere").
 * Run: node tools/test-launcher.js
 *
 * CEP objects (fs/cep/processes) are replaced with mocks, so the protocol itself
 * is what gets verified: heartbeat, req-*.json {id, script} parsing, script
 * execution, res-*.json replies, double-execution protection and loop resilience.
 */

var EFLauncher = require('../com.effectsfinder/launcher/launcher.js');

var lib = require('./test-lib.js');
var ok = lib.ok;

/* ---------- mocks ---------- */

function makeFs() {
  var files = {};
  var dirs = {};
  var mtimes = {};
  return {
    files: files,
    dirs: dirs,
    mtimes: mtimes,
    stat: function (p) {
      if (Object.prototype.hasOwnProperty.call(files, p)) {
        return { err: 0, data: { size: String(files[p].length), mtime: mtimes[p] || 0 } };
      }
      if (dirs[p]) return { err: 0, data: { size: '0', mtime: 0 } };
      return { err: 1 };
    },
    makedir: function (p) { dirs[p] = true; return { err: 0 }; },
    readFile: function (p) {
      if (!Object.prototype.hasOwnProperty.call(files, p)) return { err: 1 };
      return { err: 0, data: files[p] };
    },
    writeFile: function (p, d) { files[p] = String(d); return { err: 0 }; },
    deleteFile: function (p) { delete files[p]; return { err: 0 }; },
    rename: function (a, b) {
      if (!Object.prototype.hasOwnProperty.call(files, a)) return { err: 1 };
      files[b] = files[a];
      delete files[a];
      return { err: 0 };
    },
    readdir: function (dir) {
      var prefix = dir + '/';
      var out = [];
      for (var key in files) {
        if (!Object.prototype.hasOwnProperty.call(files, key)) continue;
        if (key.indexOf(prefix) !== 0) continue;
        var rest = key.substring(prefix.length);
        if (rest.indexOf('/') !== -1) continue; /* top level only */
        out.push(rest);
      }
      return { err: 0, data: out };
    }
  };
}

function makeEnv(mockEval, extra) {
  extra = extra || {};
  var fs = makeFs();
  var spawned = [];
  var logs = [];
  var evals = [];

  fs.dirs['/ext'] = true;
  fs.files['/ext/hotkey/EffectsFinderShell.exe'] = 'MZ';

  var cep = {
    evalScript: function (script, callback) {
      evals.push(script);
      if (mockEval === 'throw') throw new Error('no host');
      var result = mockEval ? mockEval(script) : 'ok:' + script;
      if (typeof callback === 'function') callback(result);
    }
  };

  var app = EFLauncher.create({
    fs: fs,
    cep: cep,
    extPath: '/ext',
    userDataPath: '/userdata',
    isMac: false,
    createProcess: function (path, dataDir, extPath) {
      spawned.push({ path: path, dataDir: dataDir, extPath: extPath });
      return extra.pid === undefined ? undefined : { data: extra.pid, err: 0 };
    },
    watch: extra.watch !== undefined ? extra.watch : null,
    onQuit: extra.onQuit !== undefined ? extra.onQuit : null,
    setTimeout: function () { return 1; },
    log: function (m) { logs.push(m); }
  });

  return { app: app, fs: fs, spawned: spawned, logs: logs, evals: evals };
}

console.log('start:');
var env = makeEnv();
env.app.start();
ok(env.spawned.length === 1, 'shell launched on start', 'calls: ' + env.spawned.length);
ok(env.spawned[0].path.indexOf('EffectsFinderShell.exe') !== -1, 'it is the shell that gets launched', env.spawned[0].path);
ok(env.spawned[0].dataDir === '/userdata/EffectsFinder', 'data directory passed', env.spawned[0].dataDir);
ok(env.spawned[0].extPath === '/ext', 'extension path passed', env.spawned[0].extPath);
ok(env.fs.files['/userdata/EffectsFinder/launcher-alive.txt'] !== undefined, 'alive file created');
ok(env.fs.dirs['/userdata/EffectsFinder/bridge'], 'bridge directory created');

console.log('ExtendScript execution:');
env.fs.files['/userdata/EffectsFinder/bridge/req-1001.json'] =
  JSON.stringify({ id: '1001', script: 'typeof $._EFF_' });
env.app.pumpOnce();
ok(env.evals.length === 1 && env.evals[0] === 'typeof $._EFF_', 'script passed to evalScript', env.evals.join('|'));
ok(env.fs.files['/userdata/EffectsFinder/bridge/req-1001.json'] === undefined, 'request deleted after reading');
var res = env.fs.files['/userdata/EffectsFinder/bridge/res-1001.json'];
var resObj = res ? JSON.parse(res) : {};
ok(resObj.id === '1001' && resObj.result === 'ok:typeof $._EFF_', 'reply with the result written', res);
ok(env.app.state.handled === 1 && env.app.state.evals === 1, 'counters: 1 request, 1 execution');

console.log('double-execution protection:');
env.app.pumpOnce();
ok(env.evals.length === 1, 'a repeated cycle does not run the script again', 'executions: ' + env.evals.length);

console.log('resilience:');
var env2 = makeEnv('throw');
env2.fs.files['/userdata/EffectsFinder/bridge/req-2002.json'] =
  JSON.stringify({ id: '2002', script: '1+1' });
env2.app.pumpOnce();
var res2 = env2.fs.files['/userdata/EffectsFinder/bridge/res-2002.json'];
var resObj2 = res2 ? JSON.parse(res2) : {};
ok(resObj2.result === 'EvalScript error.', 'evalScript exception → error in the reply', res2);
ok(env2.app.state.errors === 1, 'exception counted in the error counter');

var env3 = makeEnv();
env3.fs.files['/userdata/EffectsFinder/bridge/req-3003.json'] = 'not json';
env3.fs.files['/userdata/EffectsFinder/bridge/note.txt'] = 'x';
env3.app.pumpOnce();
ok(env3.fs.files['/userdata/EffectsFinder/bridge/req-3003.json'] === undefined, 'broken request deleted');
ok(env3.fs.files['/userdata/EffectsFinder/bridge/note.txt'] !== undefined, 'foreign files untouched');
ok(env3.evals.length === 0, 'broken JSON is not executed');
ok(env3.logs.join('|').indexOf('bad request JSON') !== -1, 'a broken request JSON is logged before it is dropped', env3.logs.join('|'));

var env4 = makeEnv();
env4.fs.files['/userdata/EffectsFinder/bridge/req-4004.json'] = JSON.stringify({ id: '4004' });
env4.app.pumpOnce();
var res4 = env4.fs.files['/userdata/EffectsFinder/bridge/res-4004.json'];
ok(!!res4 && JSON.parse(res4).result === '', 'request without script gets an empty reply', res4);

var env5 = makeEnv();
delete env5.fs.files['/ext/hotkey/EffectsFinderShell.exe'];
env5.app.spawnShell();
ok(env5.spawned.length === 0, 'without the file the shell is not launched');

var env6 = makeEnv();
env6.fs.readdir = function () { throw new Error('readdir broken'); };
env6.app.pumpOnce();
ok(env6.fs.files['/userdata/EffectsFinder/launcher-alive.txt'] !== undefined, 'a broken readdir does not break the heartbeat');

console.log('startup sweep:');
var envS = makeEnv();
envS.fs.files['/userdata/EffectsFinder/bridge/req-9001.json'] = '{"id":"9001","script":"1+1"}';
envS.fs.files['/userdata/EffectsFinder/bridge/res-9002.json'] = '{"id":"9002","result":"old"}';
envS.fs.files['/userdata/EffectsFinder/bridge/note.txt'] = 'keep me';
envS.app.start();
ok(envS.fs.files['/userdata/EffectsFinder/bridge/req-9001.json'] === undefined, 'stale request deleted at start (would be executed otherwise)');
ok(envS.fs.files['/userdata/EffectsFinder/bridge/res-9002.json'] === undefined, 'stale response deleted at start');
ok(envS.fs.files['/userdata/EffectsFinder/bridge/note.txt'] !== undefined, 'foreign files survive the sweep');
ok(envS.evals.length === 0, 'the stale request was not executed');
ok(envS.app.state.swept === 2, 'swept counter counts the deleted files', String(envS.app.state.swept));

console.log('periodic sweep (age-gated):');
var envP = makeEnv();
var nowSec = new Date().getTime() / 1000;
envP.fs.files['/userdata/EffectsFinder/bridge/res-7001.json'] = '{"id":"7001"}';
envP.fs.files['/userdata/EffectsFinder/bridge/res-7002.json'] = '{"id":"7002"}';
envP.fs.files['/userdata/EffectsFinder/bridge/req-7003.json'] = '{"id":"7003","script":"1+1"}';
envP.fs.mtimes['/userdata/EffectsFinder/bridge/res-7001.json'] = Math.floor(nowSec - 3600);
envP.fs.mtimes['/userdata/EffectsFinder/bridge/res-7002.json'] = Math.floor(nowSec);
envP.fs.mtimes['/userdata/EffectsFinder/bridge/req-7003.json'] = Math.floor(nowSec);
for (var i = 0; i < 201; i++) envP.app.pumpOnce(); /* 201 pumps: the sweep fires when ticks hits 200 */
ok(envP.fs.files['/userdata/EffectsFinder/bridge/res-7001.json'] === undefined, 'a response older than the threshold is removed while running');
ok(envP.fs.files['/userdata/EffectsFinder/bridge/res-7002.json'] !== undefined, 'a fresh response is kept');
ok(envP.fs.files['/userdata/EffectsFinder/bridge/req-7003.json'] === undefined, 'a fresh request is consumed by normal handling, not the sweep');
ok(envP.evals.length === 1 && !!envP.fs.files['/userdata/EffectsFinder/bridge/res-7003.json'], 'the fresh request was executed and answered');
ok(envP.app.state.swept === 1, 'swept counter counts only the aged-out file', String(envP.app.state.swept));

console.log('reply envelope:');
var envE = makeEnv();
envE.fs.files['/userdata/EffectsFinder/bridge/req-8001.json'] = JSON.stringify({ id: '8001', script: '1+1' });
envE.app.pumpOnce();
var envRes = JSON.parse(envE.fs.files['/userdata/EffectsFinder/bridge/res-8001.json']);
ok(envRes.ok === true && envRes.result === 'ok:1+1', 'success reply carries ok:true and the result', envE.fs.files['/userdata/EffectsFinder/bridge/res-8001.json']);
ok(envRes.error === undefined, 'no error field on success');

var envF = makeEnv('throw');
envF.fs.files['/userdata/EffectsFinder/bridge/req-8002.json'] = JSON.stringify({ id: '8002', script: 'boom' });
envF.app.pumpOnce();
var envRes2 = JSON.parse(envF.fs.files['/userdata/EffectsFinder/bridge/res-8002.json']);
ok(envRes2.ok === false && envRes2.error === 'EvalScript error.' && envRes2.result === 'EvalScript error.', 'evalScript exception carries ok:false + error', envF.fs.files['/userdata/EffectsFinder/bridge/res-8002.json']);

var envG = makeEnv(function () { return 'EvalScript error.'; });
envG.fs.files['/userdata/EffectsFinder/bridge/req-8003.json'] = JSON.stringify({ id: '8003', script: 'syntax error (' });
envG.app.pumpOnce();
var envRes3 = JSON.parse(envG.fs.files['/userdata/EffectsFinder/bridge/res-8003.json']);
ok(envRes3.ok === false && typeof envRes3.error === 'string', 'an "EvalScript error" result string is flagged ok:false too', envG.fs.files['/userdata/EffectsFinder/bridge/res-8003.json']);

console.log('atomic res publish:');
var envA = makeEnv();
var directResWrites = [];
var renames = [];
var origWrite = envA.fs.writeFile;
var origRename = envA.fs.rename;
envA.fs.writeFile = function (p, d) {
  if (/\/res-[0-9A-Za-z-]+\.json$/.test(p)) directResWrites.push(p);
  return origWrite(p, d);
};
envA.fs.rename = function (a, b) { renames.push([a, b]); return origRename(a, b); };
envA.fs.files['/userdata/EffectsFinder/bridge/req-6001.json'] =
  JSON.stringify({ id: '6001', script: '1+1' });
envA.app.pumpOnce();
var resAPath = '/userdata/EffectsFinder/bridge/res-6001.json';
ok(directResWrites.length === 0, 'the reply is never written directly under its final name', directResWrites.join(','));
ok(renames.length === 1 && renames[0][0] === resAPath + '.tmp' && renames[0][1] === resAPath,
  'the reply is published by renaming res-<id>.json.tmp onto the final name', JSON.stringify(renames));
ok(!!envA.fs.files[resAPath] && envA.fs.files[resAPath + '.tmp'] === undefined,
  'the final reply exists and no tmp file is left behind');

console.log('fs.watch mode:');
var envW = makeEnv(null, {
  watch: function (dir, cb) { envW.watchCb = cb; return { on: function () {} }; }
});
envW.app.start();
ok(envW.app.state.watchMode === true, 'watch mode engaged when the adapter works', String(envW.app.state.watchMode));
ok(typeof envW.watchCb === 'function', 'watcher registered on the bridge directory');
ok(envW.logs.join('|').indexOf('fs.watch active') !== -1, 'watch mode logged', envW.logs.join('|'));
envW.fs.files['/userdata/EffectsFinder/bridge/req-5001.json'] = JSON.stringify({ id: '5001', script: '2+2' });
envW.watchCb();
var resW = envW.fs.files['/userdata/EffectsFinder/bridge/res-5001.json'];
ok(!!resW && JSON.parse(resW).result === 'ok:2+2', 'watch event picks up the request without the pump', resW);

var envWT = makeEnv(null, { watch: function () { throw new Error('watch broken'); } });
envWT.app.start();
ok(envWT.app.state.watchMode === false, 'a throwing watch adapter falls back to polling');
envWT.fs.files['/userdata/EffectsFinder/bridge/req-5002.json'] = JSON.stringify({ id: '5002', script: '1+1' });
envWT.app.pumpOnce();
ok(!!envWT.fs.files['/userdata/EffectsFinder/bridge/res-5002.json'], 'polling still serves the mailbox after fallback');

var envWF = makeEnv(null, { watch: function () { return null; } });
envWF.app.start();
ok(envWF.app.state.watchMode === false, 'a null watcher falls back to polling');

console.log('shell quit respawn:');
var registered = [];
var quitCb = null;
var envQ = makeEnv(null, {
  pid: 4321,
  onQuit: function (pid, cb) { registered.push(pid); quitCb = cb; }
});
envQ.app.start();
ok(envQ.app.state.spawned === true, 'shell considered spawned');
ok(registered.length === 1 && registered[0] === 4321, 'onquit registered with the spawned pid', JSON.stringify(registered));
quitCb();
ok(envQ.spawned.length === 2, 'shell respawned after the quit callback', String(envQ.spawned.length));
ok(envQ.app.state.spawnAttempts === 1, 'spawn attempts reset before the respawn', String(envQ.app.state.spawnAttempts));

var registered2 = [];
var envQ2 = makeEnv(null, {
  onQuit: function (pid, cb) { registered2.push(pid); }
});
envQ2.app.start();
ok(registered2.length === 0, 'no pid → onquit is not registered');

var registered3 = [];
var envQ3 = makeEnv(null, {
  pid: -1,
  onQuit: function (pid, cb) { registered3.push(pid); }
});
envQ3.app.start();
ok(registered3.length === 0, 'pid -1 (spawn error) → onquit is not registered');

console.log('watch-mode maintenance:');
var envM = makeEnv(null, {
  watch: function (dir, cb) { return { on: function () {} }; }
});
envM.app.start();
var nowMs = new Date().getTime();
delete envM.fs.files['/userdata/EffectsFinder/launcher-alive.txt'];
envM.app.maintenance(nowMs);
ok(envM.fs.files['/userdata/EffectsFinder/launcher-alive.txt'] !== undefined, 'maintenance keeps the heartbeat fresh');
envM.fs.files['/userdata/EffectsFinder/bridge/res-6001.json'] = '{"id":"6001"}';
envM.fs.mtimes['/userdata/EffectsFinder/bridge/res-6001.json'] = Math.floor(nowMs / 1000) - 3600;
envM.app.maintenance(nowMs + 20000);
ok(envM.fs.files['/userdata/EffectsFinder/bridge/res-6001.json'] === undefined, 'maintenance sweeps aged-out mailbox files');
ok(envM.app.state.swept >= 1, 'swept counter counts the aged-out file', String(envM.app.state.swept));
envM.fs.files['/userdata/EffectsFinder/bridge/res-6002.json'] = '{"id":"6002"}';
envM.fs.mtimes['/userdata/EffectsFinder/bridge/res-6002.json'] = Math.floor(nowMs / 1000);
envM.app.maintenance(nowMs + 40000);
ok(envM.fs.files['/userdata/EffectsFinder/bridge/res-6002.json'] !== undefined, 'fresh mailbox files survive maintenance');

lib.finish();
