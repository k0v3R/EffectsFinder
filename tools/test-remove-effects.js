'use strict';
/*
 * EffectsFinder Remove Effects command tests (com.effectsfinder/commands/Remove Effects.jsx).
 * The real command body runs against a Node mock of the Premiere API whose
 * behaviour mirrors the live-probed 26.2.2 facts (bridge mailbox, 2026-11-09):
 *  - QE clip.removeEffects() (qe.project.getActiveSequence().getXXXTrackAt(t)
 *    .getItemAt(i)) is the only removal path; DOM components[i].remove does
 *    not exist;
 *  - removeEffects() strips injected effects and KEEPS the fixed components
 *    (AE.ADBE Opacity / AE.ADBE Motion) — the probed net-zero run;
 *  - the QE clip index equals the DOM track.clips index; the command
 *    cross-checks clip names;
 *  - selection comes from per-clip isSelected() (seq.selection READ throws);
 *  - app.enableQE() runs before any qe availability check (the QE-cold
 *    session fix); a locked track's selection is counted and reported,
 *    never processed;
 *  - track.isLocked is a method.
 * Run: node tools/test-remove-effects.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'commands', 'Remove Effects.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');

var lib = require('./test-lib.js');
var ok = lib.ok;

/* ---------- mock primitives (probed semantics) ---------- */

/* The fixed components the live probe saw survive (video). The audio Volume
   component is assumed fixed too — the audio side is not live-verified yet
   (no audio clip existed in the probe project); the command reports what it
   sees either way. */
var FIXED = { 'AE.ADBE Opacity': true, 'AE.ADBE Motion': true, 'ADBE Audio Volume': true };
var TPS = lib.TPS;
var autoStartSec = 0; /* clips without an explicit start get distinct positions */

/* Mirrors EF_frameSeconds (jsx/ppro.jsx) — the command computes its QE
   matcher tolerance (half a frame) through this engine global in production. */
function mockFrameSeconds(seq) {
  var tb = -1;
  try { tb = Number(seq.timebase); } catch (eT) { tb = -1; }
  if (tb > 0) return tb / TPS;
  return 1 / 25;
}

var collection = lib.mkCollection;

function MockComponent(matchName) {
  this.matchName = matchName;
}

function MockClip(name, matchNames, opts) {
  opts = opts || {};
  this.name = name;
  this._selected = !!opts.selected;
  this._gapBefore = !!opts.gapBefore; /* a QE gap item sits before this clip */
  this._qeTicksShift = opts.qeTicksShift || 0;
  var s = opts.startSec !== undefined ? opts.startSec : autoStartSec;
  autoStartSec += 10;
  this.start = { ticks: String(Math.round(s * TPS)) };
  this.end = { ticks: String(Math.round((s + (opts.durSec || 5)) * TPS)) };
  var comps = [];
  for (var i = 0; i < matchNames.length; i++) comps.push(new MockComponent(matchNames[i]));
  this.components = collection(comps);
  var self = this;
  this.isSelected = function () { return self._selected; };
  this._qeName = opts.qeName !== undefined ? opts.qeName : name;
  this._removeThrows = !!opts.removeThrows;
  this._removeNoop = !!opts.removeNoop;
  this.removeCalls = 0;
}

function MockTrack(clips, opts) {
  opts = opts || {};
  this.clips = collection(clips);
  this.isLocked = function () { return !!opts.locked; };
}

function MockSeq(videoTracks, audioTracks, opts) {
  opts = opts || {};
  this.timebase = opts.timebase || Math.round(TPS / 25); /* ticks per frame, like seq.timebase */
  this.videoTracks = collection(videoTracks);
  Object.defineProperty(this.videoTracks, 'numTracks', { get: function () { return this.length; } });
  this.audioTracks = collection(audioTracks);
  Object.defineProperty(this.audioTracks, 'numTracks', { get: function () { return this.length; } });
}

/* QE removeEffects: strips non-fixed components in place (the probed net-zero
   behaviour), with noop/throw variants for the failure paths. The QE track
   mirrors the probed enumeration: clips carry type 'Clip', and a 2-second
   type-'Empty' gap item precedes every clip flagged gapBefore (hetpatel-11:
   QE items include gaps, so DOM indices do not address the QE track). */
function makeQe(seq, opts) {
  opts = opts || {};
  function makeQeItem(clip) {
    return {
      type: 'Clip',
      name: clip._qeName,
      start: { ticks: String(Number(clip.start.ticks) + clip._qeTicksShift) },
      removeEffects: function () {
        clip.removeCalls++;
        if (clip._removeThrows) throw new Error('removeEffects boom');
        if (clip._removeNoop) return;
        var kept = [];
        for (var k = 0; k < clip.components.length; k++) {
          if (FIXED[clip.components[k].matchName]) kept.push(clip.components[k]);
        }
        clip.components.splice(0, clip.components.length);
        for (var j = 0; j < kept.length; j++) clip.components.push(kept[j]);
      }
    };
  }
  function qeTrackFor(track) {
    var qeItems = [];
    for (var i = 0; i < track.clips.length; i++) {
      var clip = track.clips[i];
      if (clip._gapBefore) {
        qeItems.push({
          type: 'Empty',
          name: '',
          start: { ticks: String(Number(clip.start.ticks) - 2 * TPS) },
          end: { ticks: clip.start.ticks }
        });
      }
      qeItems.push(makeQeItem(clip));
    }
    return {
      numItems: qeItems.length,
      getItemAt: function (i) {
        return i >= 0 && i < qeItems.length ? qeItems[i] : null;
      }
    };
  }
  return {
    project: {
      getActiveSequence: function () {
        if (opts.qseqNull) return null;
        return {
          getVideoTrackAt: function (t) { return seq.videoTracks[t] ? qeTrackFor(seq.videoTracks[t]) : null; },
          getAudioTrackAt: function (t) { return seq.audioTracks[t] ? qeTrackFor(seq.audioTracks[t]) : null; }
        };
      }
    }
  };
}

function makeApp(seq, qe) {
  var calls = { enableQe: 0 };
  var appMock = {
    project: { activeSequence: seq },
    enableQE: function () { calls.enableQe++; }
  };
  appMock._calls = calls;
  return appMock;
}

function runCommand(appMock, qeMock) {
  var fn = new Function('app', 'qe', 'Time', 'EF_frameSeconds', 'EF_TICKS_PER_SECOND', src);
  return fn(appMock, qeMock, function () {}, mockFrameSeconds, TPS);
}

/* ---------- guards ---------- */

console.log('guards:');
var r = runCommand(undefined, undefined);
ok(r.ok === false && r.message.indexOf('no project') !== -1, 'no app → honest failure', JSON.stringify(r));
r = runCommand({}, undefined);
ok(r.ok === false && r.message.indexOf('no project') !== -1, 'no project → honest failure');
r = runCommand(makeApp(null, makeQe(null)), makeQe(null));
ok(r.ok === false && r.message.indexOf('no active sequence') !== -1, 'no active sequence → honest failure');

var bareSeq = new MockSeq([new MockTrack([], {})], [new MockTrack([], {})]);
var appNoQe = makeApp(bareSeq);
r = runCommand(appNoQe, undefined);
ok(r.ok === false && r.message.indexOf('QE DOM is unavailable') !== -1, 'no qe global → honest failure', JSON.stringify(r));
ok(appNoQe._calls.enableQe === 1, 'enableQE() runs even when the qe global never appears (the QE-cold order fix)', String(appNoQe._calls.enableQe));

var appThrows = makeApp(bareSeq);
appThrows.enableQE = function () { throw new Error('enableQE boom'); };
r = runCommand(appThrows, undefined);
ok(r.ok === false && r.message.indexOf('QE DOM is unavailable') !== -1, 'a throwing enableQE degrades to the honest failure');

var qeNull = { project: { getActiveSequence: function () { return null; } } };
r = runCommand(makeApp(bareSeq, qeNull), qeNull);
ok(r.ok === false && r.message.indexOf('QE DOM is unavailable') !== -1, 'a null QE sequence → honest failure');

var fixedOnly = new MockClip('fx', ['AE.ADBE Opacity', 'AE.ADBE Motion'], {});
var noSelSeq = new MockSeq([new MockTrack([fixedOnly], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(noSelSeq, makeQe(noSelSeq)), makeQe(noSelSeq));
ok(r.ok === false && r.message.indexOf('no clips selected') !== -1, 'no selection → honest failure', JSON.stringify(r));

/* ---------- core ---------- */

console.log('core:');
/* one clip: two injected effects + the two fixed components */
var clip1 = new MockClip('hero', [
  'AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Gaussian Blur 2', 'AE.ADBE Tint'
], { selected: true });
var seq1 = new MockSeq([new MockTrack([clip1], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seq1, makeQe(seq1)), makeQe(seq1));
ok(r.ok === true, 'effects removed with ok:true', JSON.stringify(r));
ok(r.message.indexOf('Removed 2 effect component(s) from 1 clip(s).') === 0, 'message counts the components and the clip', r.message);
var comps1 = clip1.components;
ok(comps1.numItems === 2, 'only the fixed components survive', String(comps1.numItems));
ok(comps1[0].matchName === 'AE.ADBE Opacity' && comps1[1].matchName === 'AE.ADBE Motion', 'Opacity and Motion kept (the probed net-zero run)');
ok(clip1.removeCalls === 1, 'exactly one removeEffects call', String(clip1.removeCalls));
ok(r.message.indexOf('One undo step per clip.') !== -1, 'message carries the undo note');

/* fixed-only clip → nothing to remove */
var clip2 = new MockClip('clean', ['AE.ADBE Opacity', 'AE.ADBE Motion'], { selected: true });
var seq2 = new MockSeq([new MockTrack([clip2], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seq2, makeQe(seq2)), makeQe(seq2));
ok(r.ok === false && r.message.indexOf('nothing removed') !== -1, 'a clip without effects reports honestly', JSON.stringify(r));

/* two selected clips on one track → totals add up */
var clip3 = new MockClip('a', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true });
var clip4 = new MockClip('b', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Gaussian Blur 2', 'AE.ADBE Black & White'], { selected: true });
var seq3 = new MockSeq([new MockTrack([clip3, clip4], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seq3, makeQe(seq3)), makeQe(seq3));
ok(r.message.indexOf('Removed 3 effect component(s) from 2 clip(s).') !== -1, 'totals sum across clips', r.message);
ok(clip3.components.numItems === 2 && clip4.components.numItems === 2, 'both clips end with the fixed pair only');

/* unselected clip on the same track stays untouched */
var sel5 = new MockClip('sel', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true });
var unsel5 = new MockClip('unsel', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], {});
var seq4 = new MockSeq([new MockTrack([sel5, unsel5], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seq4, makeQe(seq4)), makeQe(seq4));
ok(unsel5.components.numItems === 3 && unsel5.removeCalls === 0, 'an unselected clip is never touched');

/* audio clip through getAudioTrackAt */
var aClip = new MockClip('voice', ['ADBE Audio Volume', 'AE.ADBE ParamEQ'], { selected: true });
var seq5 = new MockSeq([new MockTrack([], {})], [new MockTrack([aClip], {})]);
r = runCommand(makeApp(seq5, makeQe(seq5)), makeQe(seq5));
ok(r.ok === true && r.message.indexOf('from 1 clip(s).') !== -1, 'an audio clip is processed through the audio QE track', r.message);
ok(aClip.components.numItems === 1 && aClip.components[0].matchName === 'ADBE Audio Volume', 'the audio fixed component survives');

/* ---------- gaps: the hetpatel-11 QE-index fact ---------- */

console.log('gaps (QE items include gaps):');
/* a gap before the selected clip: the QE track is [a, GAP, b]; the old
   raw-index lookup landed on the gap and the clip was skipped */
var ga = new MockClip('ga', ['AE.ADBE Opacity', 'AE.ADBE Motion'], { startSec: 0 });
var gb = new MockClip('gb', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { startSec: 7, selected: true, gapBefore: true });
var seqG = new MockSeq([new MockTrack([ga, gb], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seqG, makeQe(seqG)), makeQe(seqG));
ok(r.ok === true && r.message.indexOf('Removed 1 effect component(s) from 1 clip(s).') === 0, 'a gap before the clip no longer hides it (ticks match)', r.message);
ok(gb.components.numItems === 2, 'the clip after the gap is cleaned');

/* two gaps between three selected clips: all three are cleaned */
var g1 = new MockClip('g1', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { startSec: 100, selected: true });
var g2 = new MockClip('g2', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Gaussian Blur 2'], { startSec: 107, selected: true, gapBefore: true });
var g3 = new MockClip('g3', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Black & White'], { startSec: 114, selected: true, gapBefore: true });
var seqG2 = new MockSeq([new MockTrack([g1, g2, g3], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seqG2, makeQe(seqG2)), makeQe(seqG2));
ok(r.ok === true && r.message.indexOf('Removed 3 effect component(s) from 3 clip(s).') !== -1, 'three clips behind two QE gaps all cleaned', r.message);

/* an unselected clip after a gap stays untouched */
var gu = new MockClip('gu', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { startSec: 200, selected: true });
var gu2 = new MockClip('gu2', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { startSec: 207, gapBefore: true });
var seqG3 = new MockSeq([new MockTrack([gu, gu2], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seqG3, makeQe(seqG3)), makeQe(seqG3));
ok(gu2.components.numItems === 3 && gu2.removeCalls === 0, 'an unselected clip after a gap stays untouched');

/* QE ticks shifted beyond the epsilon → not matched → honest skip */
var sh = new MockClip('sh', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { startSec: 300, selected: true, qeTicksShift: 5 * TPS });
var seqG4 = new MockSeq([new MockTrack([sh], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seqG4, makeQe(seqG4)), makeQe(seqG4));
ok(r.ok === false && r.message.indexOf('QE clip mismatch') !== -1, 'a ticks mismatch beyond the epsilon skips the clip', r.message);
ok(sh.removeCalls === 0, 'the mismatched clip is not touched');

/* ---------- half-frame matcher ---------- */

console.log('half-frame matcher:');
/* 60 fps: a frame is ~16.7 ms, so the old fixed 20 ms window covered a whole
   frame. Two same-named clips one frame apart: the matcher must take the
   clip at the DOM start, never the earlier one (the name cross-check cannot
   save it — the names are identical). */
var fps60 = Math.round(TPS / 60); /* ticks per frame */
var dupA = new MockClip('dup', ['AE.ADBE Opacity', 'AE.ADBE Motion'], { startSec: 0, durSec: 1 });
var dupB = new MockClip('dup', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { startSec: fps60 / TPS, durSec: 1, selected: true });
var seqDup = new MockSeq([new MockTrack([dupA, dupB], {})], [new MockTrack([], {})], { timebase: fps60 });
r = runCommand(makeApp(seqDup, makeQe(seqDup)), makeQe(seqDup));
ok(r.ok === true && r.message.indexOf('Removed 1 effect component(s) from 1 clip(s).') === 0, 'on a 60 fps timeline the target clip is matched, not the frame-earlier twin', r.message);
ok(dupB.removeCalls === 1 && dupB.components.numItems === 2, 'the selected (later) twin is cleaned', String(dupB.removeCalls));
ok(dupA.removeCalls === 0 && dupA.components.numItems === 2, 'the earlier twin is never touched');

/* ---------- scoping and failures ---------- */

console.log('scoping and failures:');
/* selection only on a locked track → honest refusal, nothing touched */
var lockedClip = new MockClip('locked', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true });
var lockedTrack = new MockTrack([lockedClip], { locked: true });
var seq6 = new MockSeq([lockedTrack], [new MockTrack([], {})]);
r = runCommand(makeApp(seq6, makeQe(seq6)), makeQe(seq6));
ok(r.ok === false && r.message.indexOf('locked track(s)') !== -1, 'a locked-only selection reports the lock, not "no clips selected"', JSON.stringify(r));
ok(lockedClip.removeCalls === 0, 'locked track untouched');

/* mixed: selection on an unlocked and on a locked track → the unlocked one
   is processed, the locked one is counted and reported as not touched */
var mixL = new MockClip('mixL', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { startSec: 500, selected: true });
var mixOk = new MockClip('mixOk', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { startSec: 510, selected: true });
var seq6b = new MockSeq([new MockTrack([mixL], { locked: true }), new MockTrack([mixOk], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seq6b, makeQe(seq6b)), makeQe(seq6b));
ok(r.ok === true && mixOk.removeCalls === 1 && mixOk.components.numItems === 2, 'the unlocked half of a mixed selection is processed', r.message);
ok(r.message.indexOf('1 selected on locked track(s) not touched.') !== -1, 'the locked half is counted in the report', r.message);
ok(mixL.removeCalls === 0 && mixL.components.numItems === 3, 'the locked clip is untouched');

/* every selected clip on a track whose QE track is missing → the honest
   counters: counted as selected, skipped as no-API (not "no clips selected") */
var noQeClip = new MockClip('noqe', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true });
var seqNoQe = new MockSeq([new MockTrack([noQeClip], {})], [new MockTrack([], {})]);
var qeNoTrack = makeQe(seqNoQe);
qeNoTrack.project.getActiveSequence = function () {
  return {
    getVideoTrackAt: function () { return null; },
    getAudioTrackAt: function () { return null; }
  };
};
r = runCommand(makeApp(seqNoQe, qeNoTrack), qeNoTrack);
ok(r.ok === false && r.message.indexOf('no clips selected') === -1, 'a QE-less track with selection no longer lies about the selection', JSON.stringify(r));
ok(r.message.indexOf('no removeEffects API') !== -1, 'the QE-less skip is reported as no-API', r.message);
ok(noQeClip.removeCalls === 0, 'the QE-less clip is not touched');

/* QE/DOM name mismatch → the clip is skipped */
var mismatch = new MockClip('real', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true, qeName: 'other' });
var seq7 = new MockSeq([new MockTrack([mismatch], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seq7, makeQe(seq7)), makeQe(seq7));
ok(r.ok === false && r.message.indexOf('QE clip mismatch') !== -1, 'a name mismatch skips the clip', JSON.stringify(r));
ok(mismatch.removeCalls === 0, 'the mismatched clip is not touched');

/* QE clip missing (getItemAt null) → skipped */
var orphan = new MockClip('orphan', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true });
var seq8 = new MockSeq([new MockTrack([orphan], {})], [new MockTrack([], {})]);
var qeHole = makeQe(seq8);
qeHole.project.getActiveSequence = function () {
  return {
    getVideoTrackAt: function () { return { getItemAt: function () { return null; } }; },
    getAudioTrackAt: function () { return { getItemAt: function () { return null; } }; }
  };
};
r = runCommand(makeApp(seq8, qeHole), qeHole);
ok(r.ok === false && r.message.indexOf('QE clip mismatch') !== -1, 'a missing QE clip is reported as skipped', JSON.stringify(r));

/* removeEffects not a function → reported */
var noApi = new MockClip('noapi', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true });
var seq9 = new MockSeq([new MockTrack([noApi], {})], [new MockTrack([], {})]);
var qeNoApi = makeQe(seq9);
var origGet = qeNoApi.project.getActiveSequence;
qeNoApi.project.getActiveSequence = function () {
  var s = origGet();
  var vtr = s.getVideoTrackAt(0);
  return {
    getVideoTrackAt: function () {
      return {
        numItems: vtr.numItems,
        getItemAt: function (i) { var c = vtr.getItemAt(i); if (c) delete c.removeEffects; return c; }
      };
    },
    getAudioTrackAt: s.getAudioTrackAt
  };
};
r = runCommand(makeApp(seq9, qeNoApi), qeNoApi);
ok(r.ok === false && r.message.indexOf('no removeEffects API') !== -1, 'a missing removeEffects method is reported', JSON.stringify(r));

/* removeEffects throws → failed */
var throws = new MockClip('throws', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true, removeThrows: true });
var seq10 = new MockSeq([new MockTrack([throws], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seq10, makeQe(seq10)), makeQe(seq10));
ok(r.ok === false && r.message.indexOf('1 clip(s) failed.') !== -1, 'a throwing removeEffects is reported as failed', JSON.stringify(r));

/* silent no-op removal → verification catches it (nothing removed) */
var noop = new MockClip('noop', ['AE.ADBE Opacity', 'AE.ADBE Motion', 'AE.ADBE Tint'], { selected: true, removeNoop: true });
var seq11 = new MockSeq([new MockTrack([noop], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(seq11, makeQe(seq11)), makeQe(seq11));
ok(r.ok === false && r.message.indexOf('nothing removed') !== -1, 'a silent no-op removal reports honestly', JSON.stringify(r));

lib.finish();
