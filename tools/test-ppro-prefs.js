'use strict';
/*
 * EffectsFinder host prefs tests (com.effectsfinder/jsx/ppro.jsx — patchPrefs,
 * the host-side merge fix). The real ppro.jsx is loaded into Node with stubs for
 * the ExtendScript globals it touches (app/qe/File/Folder/$) and verified:
 *  - a patch merges into the current file preserving unknown keys (the panel
 *    and the window both land here over different transports — ExtendScript
 *    serializes evalScript calls, so the client-side load→merge→save race is
 *    gone);
 *  - the merged file is published atomically: written to prefs.json.tmp and
 *    renamed, never written directly under the final name (a reader — the
 *    other frontend, the shell's native prefs read — must never see a torn
 *    file);
 *  - a corrupt or unreadable prefs.json is never overwritten (a transient
 *    failure must not wipe favs/recents);
 *  - a rename failure falls back to the old direct write of the same merged
 *    content;
 *  - ids embedding \u0001 keep their separator through the merge (the
 *    EF_escapeJson escape fix for favorites/recents).
 * Run: node tools/test-ppro-prefs.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'jsx', 'ppro.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');

var lib = require('./test-lib.js');
var ok = lib.ok;

/* ---------- ExtendScript stubs (only what patchPrefs/loadPrefs touch) ---------- */

var DATA_DIR = '/userdata/EffectsFinder';
var PREFS = DATA_DIR + '/prefs.json';
var PREFS_TMP = PREFS + '.tmp';

function makeWorld(opts) {
  opts = opts || {};
  var files = {}; /* path -> string */
  var directPrefsWrites = 0;
  var renames = [];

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
      if (self.fsName === PREFS) directPrefsWrites++;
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
    this.rename = function (target) {
      renames.push([self.fsName, String(target)]);
      if (opts.failRename === true) return false;
      if (!Object.prototype.hasOwnProperty.call(files, self.fsName)) return false;
      files[target] = files[self.fsName];
      delete files[self.fsName];
      self.fsName = String(target);
      self.exists = true;
      return true;
    };
  }
  MockFile.decode = function (s) { return String(s); };

  function MockFolder(p) {
    this.fsName = String(p);
    this.exists = true;
    this.create = function () {};
  }
  MockFolder.userData = '/userdata';

  var $ = {};
  new Function('app', 'qe', 'File', 'Folder', '$', src)({ version: '26.2.2' }, {}, MockFile, MockFolder, $);

  return {
    files: files,
    directPrefsWrites: function () { return directPrefsWrites; },
    renames: renames,
    EFF: $._EFF_
  };
}

function envelope(reply) {
  var r = JSON.parse(reply);
  return r;
}

function prefsOf(w) {
  return JSON.parse(envelope(w.EFF.loadPrefs()).data.json);
}

/* ---------- merge into an existing file ---------- */

console.log('merge:');
var w = makeWorld();
w.files[PREFS] = '{"v":2,"favs":["A"],"scale":1.25}';
var r = envelope(w.EFF.patchPrefs('{"recents":["B"],"scale":1.5}'));
ok(r.ok === true, 'a patch over an existing file succeeds', JSON.stringify(r));
function reply() { return JSON.stringify(r); }
var merged = prefsOf(w);
ok(merged.v === 2 && merged.favs[0] === 'A', 'unknown keys survive the merge (the window\'s favs)', JSON.stringify(merged));
ok(merged.scale === 1.5 && merged.recents[0] === 'B', 'patch keys overwrite and add', JSON.stringify(merged));

ok(w.directPrefsWrites() === 0, 'prefs.json is never written directly (atomic publish only)', String(w.directPrefsWrites()));
ok(w.renames.length === 1 && w.renames[0][0] === PREFS_TMP && w.renames[0][1] === PREFS,
  'the merged file is renamed from prefs.json.tmp onto the final name', JSON.stringify(w.renames));
ok(w.files[PREFS_TMP] === undefined, 'no tmp file is left behind');

/* ---------- missing file ---------- */

console.log('missing file:');
var wm = makeWorld();
var rm = envelope(wm.EFF.patchPrefs('{"position":"center"}'));
ok(rm.ok === true, 'a patch creates the file when it is missing', JSON.stringify(rm));
var fresh = prefsOf(wm);
ok(fresh.v === 2 && fresh.position === 'center', 'the fresh file carries the schema version and the patch', JSON.stringify(fresh));
ok(wm.files[PREFS_TMP] === undefined, 'no tmp file is left behind');

/* ---------- corrupt file must not be overwritten ---------- */

console.log('corrupt file:');
var wc = makeWorld();
wc.files[PREFS] = 'not json {{{';
var before = wc.files[PREFS];
var rc = envelope(wc.EFF.patchPrefs('{"scale":2}'));
ok(rc.ok === false && String(rc.error).indexOf('corrupt') !== -1, 'a corrupt prefs.json refuses the patch', JSON.stringify(rc));
ok(wc.files[PREFS] === before, 'the corrupt file is left untouched (no wipe over a transient failure)');
ok(wc.files[PREFS_TMP] === undefined, 'no tmp file was even written');

/* ---------- bad patch ---------- */

console.log('bad patch:');
var wb = makeWorld();
wb.files[PREFS] = '{"v":2,"favs":["A"]}';
var rb1 = envelope(wb.EFF.patchPrefs('nope'));
ok(rb1.ok === false, 'a non-JSON patch is refused', JSON.stringify(rb1));
var rb2 = envelope(wb.EFF.patchPrefs('["x"]'));
ok(rb2.ok === false, 'an array patch is refused', JSON.stringify(rb2));
ok(wb.files[PREFS] === '{"v":2,"favs":["A"]}' && wb.files[PREFS_TMP] === undefined,
  'a refused patch writes nothing');

/* ---------- rename failure falls back to a direct write ---------- */

console.log('rename fallback:');
var wf = makeWorld({ failRename: true });
wf.files[PREFS] = '{"v":2,"favs":["A"]}';
var rf = envelope(wf.EFF.patchPrefs('{"scale":0.8}'));
ok(rf.ok === true, 'a rename failure still saves via the direct-write fallback', JSON.stringify(rf));
ok(prefsOf(wf).favs[0] === 'A' && prefsOf(wf).scale === 0.8, 'the fallback writes the same merged content', wf.files[PREFS]);
ok(wf.files[PREFS_TMP] === undefined, 'the fallback removes the tmp file');
ok(wf.directPrefsWrites() === 1, 'exactly one direct write happened in the fallback', String(wf.directPrefsWrites()));

/* ---------- tmp write failure ---------- */

console.log('tmp write failure:');
var wt = makeWorld({ failWrite: true });
wt.files[PREFS] = '{"v":2,"favs":["A"]}';
var beforeT = wt.files[PREFS];
var rt = envelope(wt.EFF.patchPrefs('{"scale":2}'));
ok(rt.ok === false, 'a failed tmp write is a structured error, not a wipe', JSON.stringify(rt));
ok(wt.files[PREFS] === beforeT, 'the current file is untouched when the tmp write fails');

/* ---------- string round-trip (EF_json + EF_jsonParse) ---------- */

console.log('string round-trip:');
var wu = makeWorld();
var ru = envelope(wu.EFF.patchPrefs('{"favs":["Эффект \\"Х\\"","A\\\\B","Line\\nBreak"]}'));
ok(ru.ok === true, 'a patch with quotes, backslashes and unicode saves', JSON.stringify(ru));
var u = prefsOf(wu);
ok(u.favs[0] === 'Эффект "Х"' && u.favs[1] === 'A\\B' && u.favs[2] === 'Line\nBreak',
  'the values survive the ES3 serialize/parse round-trip', JSON.stringify(u.favs));

/* ---------- control-char round-trip (the favorites id separator) ---------- */

/* Item ids embed \u0001 as the kind/name separator. EF_escapeJson used to
   squash every code < 32 into a space, so each patchPrefs write turned
   "vfx\u0001Warp Stabilizer" into the never-matching "vfx Warp Stabilizer"
   and emptied favorites/recents in both modes. */
console.log('control-char round-trip:');
var wcc = makeWorld();
var rcc = envelope(wcc.EFF.patchPrefs('{"favs":' + JSON.stringify(['vfx\u0001Warp Stabilizer', 'cmd\u0001Smart Bins']) + '}'));
ok(rcc.ok === true, 'a patch whose ids embed \\u0001 saves', JSON.stringify(rcc));
var rawCC = wcc.files[PREFS];
ok(rawCC.indexOf('\\u0001') !== -1 && rawCC.indexOf('Warp Stabilizer') !== -1,
  'the separator is serialized as a \\u0001 escape', rawCC);
ok(rawCC.indexOf('vfx Warp Stabilizer') === -1,
  'the separator is not squashed into a plain space', rawCC);
var cc = prefsOf(wcc);
ok(cc.favs[0] === 'vfx\u0001Warp Stabilizer' && cc.favs[1] === 'cmd\u0001Smart Bins',
  'the ids survive the ES3 serialize/parse round-trip intact', JSON.stringify(cc.favs));

lib.finish();
