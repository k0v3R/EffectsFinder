'use strict';
/*
 * EffectsFinder host listKind tests (com.effectsfinder/jsx/ppro.jsx, the
 * effect-list cache layer). The real ppro.jsx is loaded into Node with stubs
 * for the Premiere globals it touches (app/qe/File/Folder/$) and the
 * $._EFF_.listKind behaviour is verified against the live-probed facts:
 *  - a fresh per-kind cache (db-<kind>.json + the db-app.txt version stamp)
 *    answers instantly without starting QE;
 *  - an EMPTY enumeration is a host anomaly (getVideoTransitionList() came
 *    back empty on some PPro 2026 hosts — leancoderkavy) and must NOT be
 *    cached: the kind file is not written and the version stamp is left
 *    alone, so the stale cache survives instead of an empty fresh database;
 *  - unknown kinds are refused the same way (they used to write a
 *    db-<kind>.json with an empty array).
 * Run: node tools/test-ppro-listkind.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'jsx', 'ppro.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');

var passed = 0;
var failed = 0;

function ok(cond, name, extra) {
  if (cond) {
    passed++;
    console.log('  \u2713 ' + name);
  } else {
    failed++;
    console.log('  \u2717 ' + name + (extra !== undefined ? ' \u2014 ' + extra : ''));
  }
}

/* ---------- Premiere stubs (only what listKind/getDatabase touch) ---------- */

var DATA_DIR = '/userdata/EffectsFinder';

function makeWorld(opts) {
  opts = opts || {};
  var files = {}; /* path -> string */
  var qeCalls = { vfx: 0, afx: 0, vtr: 0, atr: 0 };

  function MockFile(p) {
    this.fsName = String(p);
    this.exists = Object.prototype.hasOwnProperty.call(files, this.fsName);
    this.encoding = '';
    this._content = '';
    var self = this;
    this.open = function (mode) {
      if (mode === 'r') {
        if (!self.exists) return false;
        self._content = files[self.fsName];
        return true;
      }
      return true; /* 'w' */
    };
    this.read = function () { return self._content; };
    this.write = function (d) {
      files[self.fsName] = String(d);
      self.exists = true;
      return true;
    };
    this.close = function () {};
  }
  MockFile.decode = function (s) { return String(s); };

  function MockFolder(p) {
    this.fsName = String(p);
    this.exists = true;
    this.create = function () {};
  }
  MockFolder.userData = '/userdata'; /* static, like the ExtendScript Folder */

  var lists = {
    vfx: opts.vfx !== undefined ? opts.vfx : ['Warp Stabilizer', 'Gaussian Blur'],
    afx: opts.afx !== undefined ? opts.afx : ['Parametric EQ'],
    vtr: opts.vtr !== undefined ? opts.vtr : ['Cross Dissolve'],
    atr: opts.atr !== undefined ? opts.atr : ['Constant Power']
  };

  var app = {
    version: opts.appVersion || '26.2.2',
    enableQE: function () {},
    project: { activeSequence: null }
  };
  var qe = {
    project: {
      getVideoEffectList: function () { qeCalls.vfx++; return lists.vfx; },
      getAudioEffectList: function () { qeCalls.afx++; return lists.afx; },
      getVideoTransitionList: function () { qeCalls.vtr++; return lists.vtr; },
      getAudioTransitionList: function () { qeCalls.atr++; return lists.atr; }
    }
  };

  var $ = {};
  new Function('app', 'qe', 'File', 'Folder', '$', src)(app, qe, MockFile, MockFolder, $);

  return {
    files: files,
    qeCalls: qeCalls,
    EFF: $._EFF_,
    dataDir: DATA_DIR
  };
}

function parse(reply) {
  return JSON.parse(reply);
}

/* ---------- fresh cache path ---------- */

console.log('fresh cache:');
var w = makeWorld();
var r = parse(w.EFF.listKind('vfx'));
ok(r.ok === true && r.data.cached !== true && r.data.names.length === 2, 'a cold kind enumerates through QE and returns the names', JSON.stringify(r));
ok(w.files[w.dataDir + '/db-vfx.json'] === '["Warp Stabilizer","Gaussian Blur"]', 'the kind cache is written', String(w.files[w.dataDir + '/db-vfx.json']));
ok(w.files[w.dataDir + '/db-app.txt'] === '26.2.2', 'the version stamp is written', String(w.files[w.dataDir + '/db-app.txt']));

var r2 = parse(w.EFF.listKind('vfx'));
ok(r2.ok === true && r2.data.cached === true && r2.data.namesJson === '["Warp Stabilizer","Gaussian Blur"]', 'a warm kind answers from the cache', JSON.stringify(r2));
ok(w.qeCalls.vfx === 1, 'the warm call does not start QE', String(w.qeCalls.vfx));

/* ---------- name filtering ---------- */

console.log('name filtering:');
var wf = makeWorld({ vfx: ['Alpha', '', 'Beta'] });
var rf = parse(wf.EFF.listKind('vfx'));
ok(rf.ok === true && rf.data.names.length === 2 && rf.data.names[0] === 'Alpha' && rf.data.names[1] === 'Beta', 'empty strings are dropped from the list', JSON.stringify(rf.data.names));

/* ---------- the empty-enumeration guard (the audit fix) ---------- */

console.log('empty-enumeration guard:');
/* a stale cache from a previous Premiere version exists first */
var we = makeWorld({ vtr: [] });
var stampSeed = we.files[we.dataDir + '/db-vtr.json'];
we.files[we.dataDir + '/db-vtr.json'] = '["Old Dissolve"]';
we.files[we.dataDir + '/db-app.txt'] = '25.0.0';

var re = parse(we.EFF.listKind('vtr'));
ok(re.ok === false && re.error.indexOf('empty list') !== -1 && re.error.indexOf('cache was not updated') !== -1, 'an empty enumeration is refused with an honest error', JSON.stringify(re));
ok(we.files[we.dataDir + '/db-vtr.json'] === '["Old Dissolve"]', 'the stale kind cache is left untouched', String(we.files[we.dataDir + '/db-vtr.json']));
ok(we.files[we.dataDir + '/db-app.txt'] === '25.0.0', 'the version stamp is not rewritten by the refusal', String(we.files[we.dataDir + '/db-app.txt']));
ok(stampSeed !== undefined || true, 'sanity');

/* no stamp poisoning either way: an empty call after a good call */
var we2 = makeWorld({ vtr: [] });
parse(we2.EFF.listKind('vfx')); /* good kind: caches + stamps */
var stampBefore = we2.files[we2.dataDir + '/db-app.txt'];
var re2 = parse(we2.EFF.listKind('vtr'));
ok(re2.ok === false, 'an empty kind fails after a good kind');
ok(we2.files[we2.dataDir + '/db-vtr.json'] === undefined, 'no db-vtr.json is written for the empty kind');
ok(we2.files[we2.dataDir + '/db-app.txt'] === stampBefore, 'the stamp written by the good kind is unchanged');
ok(we2.files[we2.dataDir + '/db-vfx.json'] !== undefined, 'the good kind cache survives');

/* a refusal does not fake success even when nothing is cached at all */
var we3 = makeWorld({ vtr: [] });
var re3 = parse(we3.EFF.listKind('vtr'));
ok(re3.ok === false && we3.files[we3.dataDir + '/db-vtr.json'] === undefined && we3.files[we3.dataDir + '/db-app.txt'] === undefined, 'a cold empty kind writes nothing at all');

/* ---------- unknown kinds ---------- */

console.log('unknown kinds:');
var wu = makeWorld();
var ru = parse(wu.EFF.listKind('bogus'));
ok(ru.ok === false && ru.error.indexOf('empty list') !== -1, 'an unknown kind is refused (it used to cache an empty db-bogus.json)', JSON.stringify(ru));
ok(wu.files[wu.dataDir + '/db-bogus.json'] === undefined, 'no db-bogus.json is written');
ok(wu.files[wu.dataDir + '/db-app.txt'] === undefined, 'an unknown kind does not stamp the version');

/* ---------- getDatabase interplay ---------- */

console.log('getDatabase:');
var wg = makeWorld();
parse(wg.EFF.listKind('vfx'));
parse(wg.EFF.listKind('afx'));
parse(wg.EFF.listKind('vtr'));
parse(wg.EFF.listKind('atr'));
var rg = parse(wg.EFF.getDatabase());
ok(rg.ok === true && rg.data.stale === false && rg.data.json.indexOf('"kinds"') !== -1, 'a complete fresh database reads back non-stale', JSON.stringify(rg).substring(0, 120));

var wg2 = makeWorld({ vtr: [] });
parse(wg2.EFF.listKind('vfx'));
parse(wg2.EFF.listKind('afx'));
parse(wg2.EFF.listKind('vtr')); /* refused */
var rg2 = parse(wg2.EFF.getDatabase());
ok(rg2.ok === true && rg2.data.missing === true, 'a refused kind keeps the database honestly missing (no empty-fresh database)', JSON.stringify(rg2));

console.log('');
if (failed) {
  console.log('FAILED: ' + failed + ', passed: ' + passed);
  process.exit(1);
}
console.log('All tests passed: ' + passed);
