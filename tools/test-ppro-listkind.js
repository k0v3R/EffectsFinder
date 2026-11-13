'use strict';
/*
 * EffectsFinder host listKind tests (com.effectsfinder/jsx/ppro.jsx, the
 * effect-list cache layer). The real ppro.jsx is loaded into Node with stubs
 * for the Premiere globals it touches (app/qe/File/Folder/$) and the
 * $._EFF_.listKind behaviour is verified against the live-probed facts:
 *  - a fresh per-kind cache (db-<kind>.json + its own db-app-<kind>.txt
 *    version stamp) answers instantly without starting QE;
 *  - a Premiere version change rebuilds EVERY kind: the first rebuilt kind
 *    must not mark the other kinds fresh (the old shared db-app.txt did —
 *    3 of 4 kinds served the previous version's list until a manual refresh,
 *    AUDIT §2.1);
 *  - the per-kind stamp is written only after the kind file itself was
 *    written: a failed write must not pin the previous file as fresh;
 *  - an EMPTY enumeration is a host anomaly (getVideoTransitionList() came
 *    back empty on some PPro 2026 hosts — leancoderkavy) and must NOT be
 *    cached: the kind file is not written and the stamp is left alone, so
 *    the stale cache survives instead of an empty fresh database;
 *  - unknown kinds are refused the same way (they used to write a
 *    db-<kind>.json with an empty array);
 *  - getDatabase reports missing/stale per kind; the legacy shared
 *    db-app.txt is ignored and only ever removed by resetCache.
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
      return opts.failWrite !== true; /* 'w' — optionally fails, like a locked disk */
    };
    this.read = function () { return self._content; };
    this.write = function (d) {
      files[self.fsName] = String(d);
      self.exists = true;
      return true;
    };
    this.close = function () {};
    this.remove = function () {
      delete files[self.fsName];
      self.exists = false;
      return true;
    };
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
ok(w.files[w.dataDir + '/db-app-vfx.txt'] === '26.2.2', 'the per-kind version stamp is written', String(w.files[w.dataDir + '/db-app-vfx.txt']));
ok(w.files[w.dataDir + '/db-app.txt'] === undefined, 'the legacy shared db-app.txt is not written', String(w.files[w.dataDir + '/db-app.txt']));

var r2 = parse(w.EFF.listKind('vfx'));
ok(r2.ok === true && r2.data.cached === true && r2.data.namesJson === '["Warp Stabilizer","Gaussian Blur"]', 'a warm kind answers from the cache', JSON.stringify(r2));
ok(w.qeCalls.vfx === 1, 'the warm call does not start QE', String(w.qeCalls.vfx));

/* ---------- name filtering ---------- */

console.log('name filtering:');
var wf = makeWorld({ vfx: ['Alpha', '', 'Beta'] });
var rf = parse(wf.EFF.listKind('vfx'));
ok(rf.ok === true && rf.data.names.length === 2 && rf.data.names[0] === 'Alpha' && rf.data.names[1] === 'Beta', 'empty strings are dropped from the list', JSON.stringify(rf.data.names));

/* ---------- the version-change scenario (the audit fix) ---------- */

console.log('version change:');
/* caches left behind by a previous Premiere version */
var wv = makeWorld({ appVersion: '26.3.0' });
wv.files[wv.dataDir + '/db-vfx.json'] = '["Old Effect"]';
wv.files[wv.dataDir + '/db-app-vfx.txt'] = '26.2.0';
wv.files[wv.dataDir + '/db-vtr.json'] = '["Old Dissolve"]';
wv.files[wv.dataDir + '/db-app-vtr.txt'] = '26.2.0';

var rv1 = parse(wv.EFF.listKind('vfx'));
ok(rv1.ok === true && rv1.data.cached !== true, 'after a version change the first kind re-enumerates (not cached)', JSON.stringify(rv1));
ok(wv.files[wv.dataDir + '/db-vfx.json'] === '["Warp Stabilizer","Gaussian Blur"]', 'the first kind cache is rebuilt', String(wv.files[wv.dataDir + '/db-vfx.json']));
ok(wv.files[wv.dataDir + '/db-app-vfx.txt'] === '26.3.0', 'the rebuilt kind is stamped with the new version', String(wv.files[wv.dataDir + '/db-app-vfx.txt']));

/* the bug this suite pins: the first rebuilt kind must not mark the other
   kinds fresh — their own stamps still say the previous version */
var rv2 = parse(wv.EFF.listKind('vtr'));
ok(rv2.ok === true && rv2.data.cached !== true && rv2.data.names[0] === 'Cross Dissolve', 'the next kind does NOT serve the previous version cache as cached:true', JSON.stringify(rv2));
ok(wv.qeCalls.vtr === 1, 'the next kind actually enumerates through QE', String(wv.qeCalls.vtr));
ok(wv.files[wv.dataDir + '/db-app-vtr.txt'] === '26.3.0', 'the second kind gets its own fresh stamp', String(wv.files[wv.dataDir + '/db-app-vtr.txt']));

/* ---------- failed kind write must not stamp (the audit fix) ---------- */

console.log('failed kind write:');
var wwr = makeWorld({ failWrite: true });
var rw = parse(wwr.EFF.listKind('vfx'));
ok(rw.ok === true && rw.data.names.length === 2, 'a failed cache write still returns the names', JSON.stringify(rw));
ok(wwr.files[wwr.dataDir + '/db-vfx.json'] === undefined, 'no kind file is written', String(wwr.files[wwr.dataDir + '/db-vfx.json']));
ok(wwr.files[wwr.dataDir + '/db-app-vfx.txt'] === undefined, 'the stamp is NOT written when the kind file write failed', String(wwr.files[wwr.dataDir + '/db-app-vfx.txt']));
var rw2 = parse(wwr.EFF.listKind('vfx'));
ok(rw2.data.cached !== true && wwr.qeCalls.vfx === 2, 'the next call re-enumerates instead of trusting a pinned file', String(wwr.qeCalls.vfx));

/* the old file from a previous version must not be stamped fresh either */
var wwr2 = makeWorld({ failWrite: true });
wwr2.files[wwr2.dataDir + '/db-vfx.json'] = '["Old Effect"]';
parse(wwr2.EFF.listKind('vfx'));
ok(wwr2.files[wwr2.dataDir + '/db-app-vfx.txt'] === undefined, 'a failed write does not stamp the previous kind file fresh', String(wwr2.files[wwr2.dataDir + '/db-app-vfx.txt']));

/* ---------- the empty-enumeration guard (the audit fix) ---------- */

console.log('empty-enumeration guard:');
/* a stale cache from a previous Premiere version exists first */
var we = makeWorld({ vtr: [] });
var stampSeed = we.files[we.dataDir + '/db-vtr.json'];
we.files[we.dataDir + '/db-vtr.json'] = '["Old Dissolve"]';
we.files[we.dataDir + '/db-app-vtr.txt'] = '25.0.0';

var re = parse(we.EFF.listKind('vtr'));
ok(re.ok === false && re.error.indexOf('empty list') !== -1 && re.error.indexOf('cache was not updated') !== -1, 'an empty enumeration is refused with an honest error', JSON.stringify(re));
ok(we.files[we.dataDir + '/db-vtr.json'] === '["Old Dissolve"]', 'the stale kind cache is left untouched', String(we.files[we.dataDir + '/db-vtr.json']));
ok(we.files[we.dataDir + '/db-app-vtr.txt'] === '25.0.0', 'the version stamp is not rewritten by the refusal', String(we.files[we.dataDir + '/db-app-vtr.txt']));
ok(stampSeed !== undefined || true, 'sanity');

/* no stamp poisoning either way: an empty call after a good call */
var we2 = makeWorld({ vtr: [] });
parse(we2.EFF.listKind('vfx')); /* good kind: caches + stamps */
var stampBefore = we2.files[we2.dataDir + '/db-app-vfx.txt'];
var re2 = parse(we2.EFF.listKind('vtr'));
ok(re2.ok === false, 'an empty kind fails after a good kind');
ok(we2.files[we2.dataDir + '/db-vtr.json'] === undefined, 'no db-vtr.json is written for the empty kind');
ok(we2.files[we2.dataDir + '/db-app-vtr.txt'] === undefined, 'the empty kind does not stamp anything');
ok(we2.files[we2.dataDir + '/db-app-vfx.txt'] === stampBefore, 'the stamp written by the good kind is unchanged');
ok(we2.files[we2.dataDir + '/db-vfx.json'] !== undefined, 'the good kind cache survives');

/* a refusal does not fake success even when nothing is cached at all */
var we3 = makeWorld({ vtr: [] });
var re3 = parse(we3.EFF.listKind('vtr'));
ok(re3.ok === false && we3.files[we3.dataDir + '/db-vtr.json'] === undefined && we3.files[we3.dataDir + '/db-app-vtr.txt'] === undefined, 'a cold empty kind writes nothing at all');

/* ---------- unknown kinds ---------- */

console.log('unknown kinds:');
var wu = makeWorld();
var ru = parse(wu.EFF.listKind('bogus'));
ok(ru.ok === false && ru.error.indexOf('empty list') !== -1, 'an unknown kind is refused (it used to cache an empty db-bogus.json)', JSON.stringify(ru));
ok(wu.files[wu.dataDir + '/db-bogus.json'] === undefined, 'no db-bogus.json is written');
ok(wu.files[wu.dataDir + '/db-app-bogus.txt'] === undefined, 'an unknown kind does not stamp the version');

/* ---------- getDatabase interplay ---------- */

console.log('getDatabase:');
var wg = makeWorld();
parse(wg.EFF.listKind('vfx'));
parse(wg.EFF.listKind('afx'));
parse(wg.EFF.listKind('vtr'));
parse(wg.EFF.listKind('atr'));
var rg = parse(wg.EFF.getDatabase());
ok(rg.ok === true && rg.data.stale === false && rg.data.json.indexOf('"kinds"') !== -1, 'a complete fresh database reads back non-stale', JSON.stringify(rg).substring(0, 120));

/* one stale per-kind stamp among fresh ones — the database is stale */
var wgs = makeWorld();
parse(wgs.EFF.listKind('vfx'));
parse(wgs.EFF.listKind('afx'));
parse(wgs.EFF.listKind('vtr'));
parse(wgs.EFF.listKind('atr'));
wgs.files[wgs.dataDir + '/db-app-vtr.txt'] = '25.0.0';
var rgs = parse(wgs.EFF.getDatabase());
ok(rgs.ok === true && rgs.data.stale === true && rgs.data.missing !== true, 'one stale per-kind stamp makes the database stale (not missing)', JSON.stringify(rgs).substring(0, 120));

/* the legacy shared db-app.txt is ignored — it must not fake freshness */
var wgl = makeWorld();
wgl.files[wgl.dataDir + '/db-app.txt'] = '25.0.0';
parse(wgl.EFF.listKind('vfx'));
ok(wgl.files[wgl.dataDir + '/db-app.txt'] === '25.0.0', 'the legacy db-app.txt is never written or rewritten', String(wgl.files[wgl.dataDir + '/db-app.txt']));

/* a refused kind: the database is reported honestly — partial + stale,
   never a fresh complete one (the page rebuilds the missing kind) */
var wg2 = makeWorld({ vtr: [] });
parse(wg2.EFF.listKind('vfx'));
parse(wg2.EFF.listKind('afx'));
parse(wg2.EFF.listKind('vtr')); /* refused */
var rg2 = parse(wg2.EFF.getDatabase());
ok(rg2.ok === true && rg2.data.missing !== true && rg2.data.stale === true, 'a refused kind makes the database stale (partial + rebuild)', JSON.stringify(rg2).substring(0, 120));
ok(rg2.data.json.indexOf('"vtr"') === -1, 'the refused kind is not in the payload', String(rg2.data.json));

/* nothing cached at all — still honestly missing */
var wg3 = makeWorld();
var rg3 = parse(wg3.EFF.getDatabase());
ok(rg3.ok === true && rg3.data.missing === true, 'a cold data folder reports missing', JSON.stringify(rg3));

/* ---------- resetCache ---------- */

console.log('resetCache:');
var wr = makeWorld();
parse(wr.EFF.listKind('vfx'));
wr.files[wr.dataDir + '/db-app.txt'] = '25.0.0'; /* legacy stamp from the old layout */
var rr = parse(wr.EFF.resetCache());
ok(rr.ok === true && rr.data.cleared === true, 'resetCache answers ok', JSON.stringify(rr));
ok(wr.files[wr.dataDir + '/db-vfx.json'] === undefined && wr.files[wr.dataDir + '/db-app-vfx.txt'] === undefined && wr.files[wr.dataDir + '/db-app.txt'] === undefined, 'resetCache clears kind files, per-kind stamps and the legacy stamp');

console.log('');
if (failed) {
  console.log('FAILED: ' + failed + ', passed: ' + passed);
  process.exit(1);
}
console.log('All tests passed: ' + passed);
