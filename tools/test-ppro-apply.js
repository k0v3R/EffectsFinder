'use strict';
/*
 * EffectsFinder host apply tests (com.effectsfinder/jsx/ppro.jsx — the
 * effect/transition apply chain: EF_resolveFx, the shared transition loop,
 * EF_applyAtEdit and $._EFF_.apply). The real ppro.jsx is loaded into Node
 * with stubs for the Premiere globals it touches (app/qe/File/Folder/$) and
 * the behaviour is verified:
 *  - fx resolution: the 4-kind dispatch, not-found and the empty-name QE
 *    quirk (an unknown name must never silently apply Cross Dissolve);
 *  - both transition modes (selection / edit point under the playhead)
 *    share one loop and one report: byte-stable JSON payloads (key order
 *    included — the panel parses them) and one failure message;
 *  - effects verify with the same bounded polling as transitions (audit
 *    §1.6 asymmetry fix): an effect that attaches a few polls later is
 *    counted as applied; a never-attaching one fails after exactly
 *    EF_POLL_STEPS sleeps per apply call, however many clips are pending;
 *  - bookkeeping: skippedLocked / skippedByType, the first failure reason,
 *    duration matching against the Premiere prefs file.
 * Run: node tools/test-ppro-apply.js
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

function parse(reply) {
  return JSON.parse(reply);
}

/* A Premiere Time-like object: seconds plus ticks. */
function T(sec) {
  return { seconds: sec, ticks: Math.round(sec * 254016000000) };
}

/*
 * spec: {
 *   fps (default 25), playhead (seconds, default 0), noSequence,
 *   tracks: [{ type: 'video'|'audio', locked, targeted (default true),
 *              qeMissing (no QE items), addThrows,
 *              clips: [{ start, end, selected, fxCount (initial component
 *                        count, default 1), attach (0 — immediately,
 *                        N — after N $.sleep calls, <0/undefined — never),
 *                        readError (components.numItems throws) }] }],
 *   fx: { vfx|afx|vtr|atr: { name: {name:'<display>'} | null } } — absent
 *       names resolve to { name: name };
 *   prefsFrames: video transition default duration in frames (written into
 *       a mock Premiere prefs file),
 *   dropTransitionDuration / transitionAttachAfter — see makeQeItem.
 * }
 */
function makeWorld(spec) {
  spec = spec || {};
  var FPS = spec.fps || 25;
  var sleeps = 0;
  var files = {}; /* path -> string content */

  /* ---------- File/Folder stubs (only what the apply chain touches) ---------- */

  function baseName(p) {
    var s = String(p);
    var at = s.lastIndexOf('/');
    return at < 0 ? s : s.substring(at + 1);
  }

  function dirChildren(p) {
    var root = String(p).replace(/\/$/, '');
    var prefix = root + '/';
    var out = [];
    var seen = {};
    Object.keys(files).forEach(function (k) {
      if (k.indexOf(prefix) !== 0) return;
      var rest = k.substring(prefix.length);
      if (rest.length === 0) return;
      var name = rest.split('/')[0];
      if (seen[name]) return;
      seen[name] = true;
      if (rest.indexOf('/') === -1) out.push(new MockFile(k));
      else out.push(new MockFolder(prefix + name));
    });
    return out;
  }

  function MockFile(p, content) {
    this.fsName = String(p);
    this.name = baseName(p);
    this.exists = content !== undefined || Object.prototype.hasOwnProperty.call(files, this.fsName);
    this.encoding = '';
    this.modified = new Date(0);
    this._content = content !== undefined ? content : files[this.fsName];
    var self = this;
    this.open = function (mode) {
      if (mode === 'r') return self.exists;
      return true;
    };
    this.read = function () { return self._content; };
    this.write = function (d) { files[self.fsName] = String(d); return true; };
    this.close = function () {};
  }
  MockFile.decode = function (s) { return String(s); };

  function MockFolder(p) {
    this.fsName = String(p);
    this.name = baseName(p);
    this.exists = dirChildren(this.fsName).length > 0;
    this.getFiles = function () { return dirChildren(self2.fsName); };
    var self2 = this;
    this.create = function () {};
  }
  MockFolder.userData = '/userdata';
  MockFolder.myDocuments = '/mydocs';

  if (typeof spec.prefsFrames === 'number') {
    files['/mydocs/Adobe/Premiere Pro/26.2/Profile-test/Adobe Premiere Pro Prefs'] =
      '<Settings><BE.Prefs.DefaultVideoTransitionDurationUnit>0</BE.Prefs.DefaultVideoTransitionDurationUnit>' +
      '<BE.Prefs.DefaultVideoTransitionDurationInFrames>' + spec.prefsFrames + '</BE.Prefs.DefaultVideoTransitionDurationInFrames>' +
      '</Settings>';
  }

  /* ---------- sequence / QE stubs ---------- */

  function makeClip(c) {
    c = c || {};
    var clip = {
      start: T(c.start || 0),
      end: T(c.end || 4),
      _fx: (c.fxCount !== undefined ? c.fxCount : 1),
      _attachSpec: (c.attach !== undefined ? c.attach : -1),
      _attachAt: null,
      readError: !!c.readError
    };
    clip.isSelected = function () { return !!c.selected; };
    clip._attachEffect = function () {
      if (clip._attachSpec === 0) {
        clip._fx++; /* attached immediately */
      } else if (clip._attachSpec > 0) {
        clip._attachAt = clip._attachSpec; /* becomes visible after N sleeps */
      } /* <0 — never attaches */
    };
    clip.components = {
      get numItems() {
        if (clip.readError) throw new Error('components unavailable');
        if (clip._attachAt !== null && sleeps >= clip._attachAt) {
          clip._fx++;
          clip._attachAt = null;
        }
        return clip._fx;
      }
    };
    return clip;
  }

  function makeQeItem(clip, trackRec, tr) {
    return {
      type: 'Clip',
      start: { ticks: clip.start.ticks },
      addVideoEffect: function () {
        if (tr.addThrows) throw new Error('addVideoEffect failed');
        clip._attachEffect();
      },
      addAudioEffect: function () {
        if (tr.addThrows) throw new Error('addAudioEffect failed');
        clip._attachEffect();
      },
      addTransition: function (fx, atStart, durStr) {
        var cut = atStart ? clip.start.seconds : clip.end.seconds;
        var dur;
        if (spec.dropTransitionDuration || durStr === undefined || durStr === null) {
          dur = 1.0;
        } else {
          dur = Number(durStr) / FPS;
        }
        trackRec._addTransition({
          name: String(fx.name),
          start: T(cut - dur / 2),
          end: T(cut + dur / 2),
          duration: T(dur)
        });
      }
    };
  }

  function buildTrack(tr) {
    tr = tr || {};
    var type = tr.type || 'video';
    var clipsArr = (tr.clips || []).map(makeClip);

    var clipsColl = {};
    Object.defineProperty(clipsColl, 'numItems', { get: function () { return clipsArr.length; } });
    clipsArr.forEach(function (c, i) { clipsColl[i] = c; });

    var stored = []; /* { obj, visibleAt: null | sleep count } */
    function visible() {
      var v = [];
      for (var i = 0; i < stored.length; i++) {
        if (stored[i].visibleAt === null || sleeps >= stored[i].visibleAt) v.push(stored[i].obj);
      }
      return v;
    }
    var transColl = new Proxy({}, {
      get: function (target, prop) {
        var v = visible();
        if (prop === 'numItems') return v.length;
        if (typeof prop === 'string' && /^\d+$/.test(prop)) return v[Number(prop)];
        return undefined;
      }
    });

    var track = {
      isLocked: function () { return !!tr.locked; },
      isTargeted: function () { return tr.targeted !== false; },
      clips: clipsColl,
      transitions: transColl
    };

    var trackRec = {
      type: type,
      track: track,
      clips: clipsArr,
      _addTransition: function (obj) {
        stored.push({
          obj: obj,
          visibleAt: (typeof spec.transitionAttachAfter === 'number') ? sleeps + spec.transitionAttachAfter : null
        });
      }
    };

    /* Built after trackRec exists: makeQeItem captures it. */
    var qeItems = [];
    if (!tr.qeMissing) {
      qeItems = clipsArr.map(function (c) { return makeQeItem(c, trackRec, tr); });
    }
    trackRec.qeTrack = {
      numItems: qeItems.length,
      getItemAt: function (i) { return qeItems[i] || null; }
    };
    return trackRec;
  }

  var trackRecs = { video: [], audio: [] };
  (spec.tracks || []).forEach(function (tr) {
    trackRecs[tr.type || 'video'].push(buildTrack(tr));
  });

  function trackColl(type) {
    var c = {};
    Object.defineProperty(c, 'numTracks', { get: function () { return trackRecs[type].length; } });
    trackRecs[type].forEach(function (rec, i) { c[i] = rec.track; });
    return c;
  }

  var qeSeq = {
    getVideoTrackAt: function (i) { return (trackRecs.video[i] || {}).qeTrack || null; },
    getAudioTrackAt: function (i) { return (trackRecs.audio[i] || {}).qeTrack || null; }
  };

  var seq = {
    timebase: String(254016000000 / FPS),
    videoTracks: trackColl('video'),
    audioTracks: trackColl('audio'),
    getPlayerPosition: function () { return T(spec.playhead || 0); }
  };

  function resolveStub(kind, name) {
    var table = (spec.fx && spec.fx[kind]) || {};
    if (Object.prototype.hasOwnProperty.call(table, name)) {
      var v = table[name];
      return v === null ? null : v;
    }
    return { name: name };
  }

  var app = {
    version: '26.2.2',
    enableQE: function () {},
    project: { activeSequence: spec.noSequence ? null : seq }
  };
  var qe = {
    project: {
      getVideoEffectByName: function (n) { return resolveStub('vfx', n); },
      getAudioEffectByName: function (n) { return resolveStub('afx', n); },
      getVideoTransitionByName: function (n) { return resolveStub('vtr', n); },
      getAudioTransitionByName: function (n) { return resolveStub('atr', n); },
      getActiveSequence: function () { return qeSeq; }
    }
  };

  var $ = { fileName: '', sleep: function () { sleeps++; } };
  new Function('app', 'qe', 'File', 'Folder', '$', src)(app, qe, MockFile, MockFolder, $);

  return {
    EFF: $._EFF_,
    sleepCount: function () { return sleeps; }
  };
}

function selClip(spec) {
  return [{ type: 'video', clips: [{ start: 1, end: 5, selected: true, attach: 0 }] }].concat(spec || []);
}

/* ---------- fx resolution ---------- */

console.log('fx resolution:');
var wr = makeWorld({ tracks: selClip() });

var ruk = parse(wr.EFF.apply('bogus', 'X', false));
ok(ruk.ok === false && ruk.error === 'Unknown kind: bogus', 'an unknown kind is refused', JSON.stringify(ruk));

var rnf = parse(makeWorld({ tracks: selClip(), fx: { vfx: { Missing: null } } }).EFF.apply('vfx', 'Missing', false));
ok(rnf.ok === false && rnf.error === '"Missing" not found in video effects.', 'a null fx object is not-found', JSON.stringify(rnf));

var rq = parse(makeWorld({ tracks: selClip(), fx: { vfx: { Phantom: { name: '' } } } }).EFF.apply('vfx', 'Phantom', false));
ok(rq.ok === false && rq.error === '"Phantom" not found in video effects (the name must exactly match the Premiere list).',
  'the empty-name QE quirk is refused (no silent Cross Dissolve)', JSON.stringify(rq));

var rns = parse(makeWorld({ noSequence: true }).EFF.apply('vfx', 'Gaussian Blur', false));
ok(rns.ok === false && rns.error === 'No active sequence. Open a timeline and select a clip.', 'no active sequence is refused', JSON.stringify(rns));

/* ---------- selection prerequisites ---------- */

console.log('selection prerequisites:');
var wnosel = makeWorld({ tracks: [{ type: 'video', clips: [{ start: 1, end: 5 }] }] });
var rnosel = parse(wnosel.EFF.apply('vfx', 'Gaussian Blur', false));
ok(rnosel.ok === false && rnosel.error === 'No clips selected on the timeline.', 'an effect with no selection is refused', JSON.stringify(rnosel));

var rnocut = parse(makeWorld({
  tracks: [{ type: 'video', clips: [{ start: 1, end: 5 }] }],
  playhead: 2.5
}).EFF.apply('vtr', 'Cross Dissolve', false));
ok(rnocut.ok === false && rnocut.error.indexOf('No edit point under the playhead.') === 0,
  'a transition with no edit point under the playhead is refused', JSON.stringify(rnocut));

var rtype = parse(makeWorld({
  tracks: [{ type: 'video', clips: [{ start: 1, end: 5, selected: true }] }]
}).EFF.apply('atr', 'Constant Power', false));
ok(rtype.ok === false && rtype.error === 'Only video clips are selected: an audio transition applies to audio clips.',
  'a wrong-media-kind selection is refused', JSON.stringify(rtype));

/* ---------- transition selection mode ---------- */

console.log('transition selection mode:');
var GOLD_SEL = '{"ok":true,"data":{"applied":2,"failed":0,"skippedByType":0,"skippedLocked":0,' +
  '"name":"Cross Dissolve","kind":"vtr","verified":true,"durationFrames":null,"durationMatched":null,"mode":"selection"}}';
var wtr2 = makeWorld({ tracks: selClip() });
var replySel = wtr2.EFF.apply('vtr', 'Cross Dissolve', false);
ok(replySel === GOLD_SEL,
  'the selection-mode success payload is byte-stable (key order included)', replySel);

var rmiss = parse(makeWorld({
  tracks: [{ type: 'video', qeMissing: true, clips: [{ start: 1, end: 5, selected: true }] }]
}).EFF.apply('vtr', 'Cross Dissolve', false));
ok(rmiss.ok === false && rmiss.error ===
  'Premiere did not apply "Cross Dissolve" (2 edit point(s)) (QE clip not found at the edit point.).' +
  ' Possible causes: no free frames (handles) for the transition, a locked track, or a QE DOM limitation.',
  'a total failure reports the first reason once', JSON.stringify(rmiss));

var rpart = parse(makeWorld({
  tracks: [
    { type: 'video', clips: [{ start: 1, end: 5, selected: true }] },
    { type: 'video', qeMissing: true, clips: [{ start: 2, end: 4, selected: true }] }
  ]
}).EFF.apply('vtr', 'Cross Dissolve', false));
ok(rpart.ok === true && rpart.data.applied === 2 && rpart.data.failed === 2,
  'a partial transition failure is still ok with failed counted', JSON.stringify(rpart.data));

var rlock = parse(makeWorld({
  tracks: [
    { type: 'video', clips: [{ start: 1, end: 5, selected: true }] },
    { type: 'video', locked: true, clips: [{ start: 2, end: 4, selected: true }] }
  ]
}).EFF.apply('vtr', 'Cross Dissolve', false));
ok(rlock.ok === true && rlock.data.applied === 2 && rlock.data.skippedLocked === 2,
  'locked-track cuts are skipped and reported', JSON.stringify(rlock.data));

var wpoll = makeWorld({ tracks: selClip(), transitionAttachAfter: 3 });
var rpoll = parse(wpoll.EFF.apply('vtr', 'Cross Dissolve', false));
/* Each cut's visibility delay counts from its own add call: 3 sleeps for
   the first cut, then 3 more for the second (added at sleeps=3). */
ok(rpoll.ok === true && rpoll.data.applied === 2 && wpoll.sleepCount() === 6,
  'a transition that appears with a delay is polled into success', 'applied=' + rpoll.data.applied + ' sleeps=' + wpoll.sleepCount());

/* ---------- transition edit mode ---------- */

console.log('transition edit mode:');
var GOLD_EDIT = '{"ok":true,"data":{"applied":1,"failed":0,"skippedByType":0,"skippedLocked":0,' +
  '"name":"Cross Dissolve","kind":"vtr","verified":true,"durationFrames":null,"durationMatched":null,"mode":"edit"}}';
var wed = makeWorld({
  tracks: [{ type: 'video', clips: [{ start: 1, end: 3 }, { start: 3, end: 6 }] }],
  playhead: 3
});
var replyEdit = wed.EFF.apply('vtr', 'Cross Dissolve', false);
ok(replyEdit === GOLD_EDIT, 'the edit-mode payload is byte-stable', replyEdit);

var watr = makeWorld({
  tracks: [{ type: 'audio', clips: [{ start: 2, end: 4 }, { start: 4, end: 6 }] }],
  playhead: 4
});
var ratr = parse(watr.EFF.apply('atr', 'Constant Power', false));
ok(ratr.ok === true && ratr.data.mode === 'edit' && ratr.data.kind === 'atr' && ratr.data.name === 'Constant Power',
  'audio transitions go to the audio edit point under the playhead', JSON.stringify(ratr.data));

/* ---------- transition duration from the prefs file ---------- */

console.log('prefs duration:');
var rpref = parse(makeWorld({ tracks: selClip(), prefsFrames: 30 }).EFF.apply('vtr', 'Cross Dissolve', false));
ok(rpref.ok === true && rpref.data.durationFrames === 30 && rpref.data.durationMatched === true,
  'the prefs duration is read and matched', JSON.stringify(rpref.data));

var rmis = parse(makeWorld({ tracks: selClip(), prefsFrames: 30, dropTransitionDuration: true }).EFF.apply('vtr', 'Cross Dissolve', false));
ok(rmis.ok === true && rmis.data.durationFrames === 30 && rmis.data.durationMatched === false,
  'a wrong resulting duration is reported as durationMatched:false', JSON.stringify(rmis.data));

/* ---------- effects ---------- */

console.log('effects:');
var GOLD_FX = '{"ok":true,"data":{"applied":1,"failed":0,"skippedByType":0,"skippedLocked":0,' +
  '"name":"Gaussian Blur","kind":"vfx","verified":true,"durationFrames":null,"durationMatched":null,"mode":"clips"}}';
var wfx = makeWorld({ tracks: selClip() });
var replyFx = wfx.EFF.apply('vfx', 'Gaussian Blur', false);
ok(replyFx === GOLD_FX, 'the effects success payload is byte-stable', replyFx);

/* THE audit §1.6 regression test: an asynchronously attaching effect must
   not be counted as a failure (it used to be a single instant re-read). */
var wdelay = makeWorld({ tracks: [{ type: 'video', clips: [{ start: 1, end: 5, selected: true, attach: 2 }] }] });
var rdelay = parse(wdelay.EFF.apply('vfx', 'Gaussian Blur', false));
ok(rdelay.ok === true && rdelay.data.applied === 1 && wdelay.sleepCount() === 2,
  'an effect attaching after 2 polls is applied (asymmetry fix)', 'applied=' + rdelay.data.applied + ' sleeps=' + wdelay.sleepCount());

var wnever = makeWorld({ tracks: [{ type: 'video', clips: [{ start: 1, end: 5, selected: true, attach: -1 }] }] });
var rnever = parse(wnever.EFF.apply('vfx', 'Gaussian Blur', false));
ok(rnever.ok === false && rnever.error ===
  'Premiere did not apply "Gaussian Blur" (1 clip(s)). Possible causes: a locked track, or a QE DOM limitation.' &&
  wnever.sleepCount() === 20,
  'a never-attaching effect fails after exactly EF_POLL_STEPS sleeps', 'sleeps=' + wnever.sleepCount());

var wnever3 = makeWorld({
  tracks: [{
    type: 'video',
    clips: [
      { start: 1, end: 2, selected: true, attach: -1 },
      { start: 2, end: 3, selected: true, attach: -1 },
      { start: 3, end: 4, selected: true, attach: -1 }
    ]
  }]
});
var rnever3 = parse(wnever3.EFF.apply('vfx', 'Gaussian Blur', false));
ok(rnever3.ok === false && rnever3.error.indexOf('(3 clip(s))') !== -1 && wnever3.sleepCount() === 20,
  'the poll budget is bounded per apply call, not per clip', 'sleeps=' + wnever3.sleepCount());

var rmixed = parse(makeWorld({
  tracks: [{
    type: 'video',
    clips: [
      { start: 1, end: 2, selected: true, attach: 0 },
      { start: 2, end: 3, selected: true, attach: -1 }
    ]
  }]
}).EFF.apply('vfx', 'Gaussian Blur', false));
ok(rmixed.ok === true && rmixed.data.applied === 1 && rmixed.data.failed === 1,
  'a partially attached selection is ok with failed counted', JSON.stringify(rmixed.data));

var rread = parse(makeWorld({
  tracks: [{ type: 'video', clips: [{ start: 1, end: 5, selected: true, attach: 0, readError: true }] }]
}).EFF.apply('vfx', 'Gaussian Blur', false));
ok(rread.ok === true && rread.data.applied === 1 && rread.data.verified === false,
  'an unreadable component count counts as applied but unverified', JSON.stringify(rread.data));

var rthrow = parse(makeWorld({
  tracks: [{ type: 'video', addThrows: true, clips: [{ start: 1, end: 5, selected: true }] }]
}).EFF.apply('vfx', 'Gaussian Blur', false));
ok(rthrow.ok === false && rthrow.error ===
  'Premiere did not apply "Gaussian Blur" (1 clip(s)). Possible causes: a locked track, or a QE DOM limitation.',
  'a throwing add call fails instantly', JSON.stringify(rthrow));

var rafx = parse(makeWorld({
  tracks: [
    { type: 'video', clips: [{ start: 1, end: 5, selected: true }] },
    { type: 'audio', clips: [{ start: 1, end: 5, selected: true, attach: 0 }] }
  ]
}).EFF.apply('afx', 'Parametric EQ', false));
ok(rafx.ok === true && rafx.data.applied === 1 && rafx.data.skippedByType === 1 && rafx.data.mode === 'clips',
  'audio effects filter the selection by media kind and report skippedByType', JSON.stringify(rafx.data));

console.log('');
if (failed) {
  console.log('FAILED: ' + failed + ', passed: ' + passed);
  process.exit(1);
}
console.log('All tests passed: ' + passed);
