'use strict';
/*
 * EffectsFinder Unnest command tests (com.effectsfinder/commands/Unnest.jsx).
 * The real command body runs against a Node mock of the Premiere API whose
 * behaviour mirrors the live-probed 26.2.2 facts (bridge mailbox, 2026-11-09):
 *  - a nest instance declares itself via projectItem.isSequence() (type stays
 *    1); the Sequence object resolves by matching projectItem.nodeId against
 *    app.project.sequences[i].projectItem.nodeId (numSequences is a number);
 *  - instance inPoint/outPoint are nest-relative; the mapping is
 *    target = instStart + (srcStart - instIn), clamped to the instance
 *    window at the projectItem level (setInPoint/setOutPoint(sec, 4));
 *  - overwriteClip(pi, timeSec, vTrack, aTrack) places a footage clip with
 *    the projectItem's in/out (exact span), a video-only source places
 *    nothing on the audio track, and a SEQUENCE source always auto-places
 *    an audio half on aTrack (even for an empty-audio nest), linked to the
 *    video half; overlapped clips are trimmed/removed (overwrite semantics);
 *  - writing inPoint/outPoint on a nest instance refits content into the
 *    unchanged span: duration != out-in is the retime discriminator;
 *  - setInPoint(-1, 4)/setOutPoint(-1, 4) reset (mock: inSec/outSec null);
 *  - trackItem.remove(false, false) deletes without ripple;
 *  - reference equality of trackItems is unreliable — the command matches
 *    clips by name+span signatures;
 *  - getLinkedItems() is array-like; items carry mediaType and
 *    parentTrackIndex (the Smart Nest grouping recipe) — instance grouping
 *    and the counterpart half resolve through it;
 *  - an A/V footage item places its audio half LINKED to its video half
 *    (the brought-half cleanup follows that link); a same-name same-span
 *    clip that is not linked to a placement — the original audio left on
 *    its track after its video was nested away (live report 2026-12-07) —
 *    is never touched: the output base is the lowest track run free in the
 *    instance's span, and the counterpart scan requires a link back.
 * Run: node tools/test-unnest.js
 * (2026-12-06 audit fixes pinned here: collateral-track pre-flight, reset
 * after every placement, selection-driven primary track, link-based
 * instance grouping, error counts in the report)
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'commands', 'Unnest.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');
var runUnnest = new Function('app', 'qe', 'EF_selectedClips', src);

var lib = require('./test-lib.js');
var ok = lib.ok;
var eq = lib.eq;
var TPS = lib.TPS;
var ticksOfSec = lib.ticksOfSec;

/* ---------- mock primitives ---------- */

var nodeCounter = 0x20000;
function nextNodeId() {
  nodeCounter += 1;
  var h = nodeCounter.toString(16);
  while (h.length < 8) h = '0' + h;
  return h;
}

var TimeObj = lib.TimeObj;

var mkCollection = lib.mkCollection;

/* MockProjectItem: footage ('video' | 'av' | 'audio') or a sequence item. */
function MockProjectItem(name, opts) {
  opts = opts || {};
  var pi = {
    type: 1,
    name: name,
    nodeId: opts.nodeId || nextNodeId(),
    kind: opts.kind || 'video',           /* footage composition */
    isSequenceItem: !!opts.isSequence,
    nest: opts.nest || null,              /* backref for sequence items */
    nestDurTicks: opts.nestDurTicks || 0,
    defInSec: opts.defInSec !== undefined ? opts.defInSec : 0,
    defOutSec: opts.defOutSec !== undefined ? opts.defOutSec : 5,
    inSec: null,                          /* null = cleared / never set */
    outSec: null,
    failNext: false,
    isSequence: function () { return pi.isSequenceItem; },
    getMediaPath: function () { return ''; },
    setInPoint: function (s, mt) { pi.inSec = Number(s) < 0 ? null : Number(s); },
    setOutPoint: function (s, mt) { pi.outSec = Number(s) < 0 ? null : Number(s); }
  };
  return pi;
}

function piInTicks(pi) {
  if (pi.isSequenceItem) {
    if (pi.inSec !== null) return ticksOfSec(pi.inSec);
    return 0;
  }
  if (pi.inSec !== null) return ticksOfSec(pi.inSec);
  return ticksOfSec(pi.defInSec);
}
function piOutTicks(pi) {
  if (pi.isSequenceItem) {
    if (pi.outSec !== null) return ticksOfSec(pi.outSec);
    return pi.nestDurTicks;
  }
  if (pi.outSec !== null) return ticksOfSec(pi.outSec);
  return ticksOfSec(pi.defOutSec);
}

function MockClip(track, name, mediaType, sTicks, eTicks, inTicks, outTicks, pi) {
  var c = {
    name: name,
    mediaType: mediaType, /* 'Video' | 'Audio' */
    start: TimeObj(sTicks),
    end: TimeObj(eTicks),
    inPoint: TimeObj(inTicks),
    outPoint: TimeObj(outTicks),
    projectItem: pi || null,
    _selected: false,
    _linked: [],
    isSelected: function () { return c._selected === true; },
    getLinkedItems: function () { return mkCollection(c._linked.slice()); },
    remove: function (f, a) {
      var idx = track.clips.indexOf(c);
      if (idx >= 0) track.clips.splice(idx, 1);
    }
  };
  return c;
}

function MockTrack() {
  var tr = {
    clips: mkCollection([]),
    _locked: false,
    isLocked: function () { return tr._locked === true; }
  };
  return tr;
}

function MockSequence(name, nV, nA) {
  var s = {
    name: name,
    sequenceID: 'sid-' + nextNodeId(),
    videoTracks: mkCollection([]),
    audioTracks: mkCollection([]),
    projectItem: null,
    setSelection: function (arr) {
      /* clear per-clip selection on this sequence */
      for (var v = 0; v < s.videoTracks.length; v++) {
        for (var i = 0; i < s.videoTracks[v].clips.length; i++) s.videoTracks[v].clips[i]._selected = false;
      }
      for (var a = 0; a < s.audioTracks.length; a++) {
        for (var j = 0; j < s.audioTracks[a].clips.length; j++) s.audioTracks[a].clips[j]._selected = false;
      }
    }
  };
  /* QE addTracks (live-probed) INSERTS AT INDEX 0 — the mock mirrors that,
     so the scratch-index math runs against shifted indices */
  s.addTracks = function (nv, na) {
    for (var v = 0; v < (Number(nv) || 0); v++) s.videoTracks.unshift(MockTrack());
    for (var a = 0; a < (Number(na) || 0); a++) s.audioTracks.unshift(MockTrack());
  };
  s.removeAudioTrack = function (idx) { s.audioTracks.splice(idx, 1); };
  s.removeVideoTrack = function (idx) { s.videoTracks.splice(idx, 1); };
  for (var v2 = 0; v2 < nV; v2++) s.videoTracks.push(MockTrack());
  for (var a2 = 0; a2 < nA; a2++) s.audioTracks.push(MockTrack());
  return s;
}

/* overwrite semantics: fully covered clips are removed, partially overlapped
   ones are trimmed, then the clip is inserted sorted by start. */
function placeWithOverwrite(track, clip) {
  var s = Number(clip.start.ticks), e = Number(clip.end.ticks);
  var doomed = [];
  var trims = [];
  for (var i = 0; i < track.clips.length; i++) {
    var c = track.clips[i];
    var cs = Number(c.start.ticks), ce = Number(c.end.ticks);
    if (cs < e && ce > s) {
      if (cs >= s && ce <= e) doomed.push(c);
      else if (cs < s && ce <= e) trims.push([c, 'end', s]);
      else if (cs >= s && ce > e) trims.push([c, 'start', e]);
      else { doomed.push(c); } /* clip spans beyond both edges: gone */
    }
  }
  for (var d = 0; d < doomed.length; d++) doomed[d].remove(false, false);
  for (var t = 0; t < trims.length; t++) {
    if (trims[t][1] === 'end') trims[t][0].end = TimeObj(trims[t][2]);
    else trims[t][0].start = TimeObj(trims[t][2]);
  }
  track.clips.push(clip);
  track.clips.sort(function (a, b) { return Number(a.start.ticks) - Number(b.start.ticks); });
}

function makeOverwriteClip(seq) {
  return function (pi, timeSec, vIdx, aIdx) {
    if (pi.failNext) { pi.failNext = false; return false; }
    var inT = piInTicks(pi), outT = piOutTicks(pi);
    var dur = outT - inT;
    if (dur <= 0) return false;
    var sT = ticksOfSec(timeSec), eT = sT + dur;
    if (pi.isSequenceItem) {
      /* the nest instance: video half on vIdx + linked auto audio half on aIdx */
      var vTr = seq.videoTracks[vIdx];
      var aTr = seq.audioTracks[aIdx];
      if (!vTr || !aTr) return false;
      var v = MockClip(vTr, pi.name, 'Video', sT, eT, inT, outT, pi);
      var a = MockClip(aTr, pi.name, 'Audio', sT, eT, inT, outT, pi);
      v._linked = [a];
      a._linked = [v];
      placeWithOverwrite(vTr, v);
      placeWithOverwrite(aTr, a);
      return true;
    }
    /* footage: video-only places nothing on audio (probed); 'av' also places
       an audio half on aIdx, LINKED to the video half (probed: the pair is
       placed together as one A/V unit); 'audio' places on aIdx only */
    var placedV = null;
    if (pi.kind !== 'audio') {
      var vTr2 = seq.videoTracks[vIdx];
      if (!vTr2) return false;
      placedV = MockClip(vTr2, pi.name, 'Video', sT, eT, inT, outT, pi);
      placeWithOverwrite(vTr2, placedV);
    }
    if (pi.kind === 'av' || pi.kind === 'audio') {
      var aTr2 = seq.audioTracks[aIdx];
      if (!aTr2) return false;
      var ac = MockClip(aTr2, pi.name, 'Audio', sT, eT, inT, outT, pi);
      if (placedV) { placedV._linked.push(ac); ac._linked.push(placedV); }
      placeWithOverwrite(aTr2, ac);
    }
    return true;
  };
}

/* a nest sequence with 2 video tracks (content on v1) and 1 audio track */
function makeStandardNest(name, nodeId) {
  var nestPi = MockProjectItem(name, { isSequence: true, nodeId: nodeId });
  var nest = MockSequence(name, 2, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var pi1 = MockProjectItem('1', { defOutSec: 3605 });
  var pi2 = MockProjectItem('2', { defOutSec: 3605 });
  nest.videoTracks[1].clips.push(MockClip(nest.videoTracks[1], '1', 'Video', 0, ticksOfSec(5), ticksOfSec(3600), ticksOfSec(3605), pi1));
  nest.videoTracks[1].clips.push(MockClip(nest.videoTracks[1], '2', 'Video', ticksOfSec(5), ticksOfSec(10), ticksOfSec(3600), ticksOfSec(3605), pi2));
  nestPi.nestDurTicks = ticksOfSec(10);
  return { nest: nest, nestPi: nestPi, pi1: pi1, pi2: pi2 };
}

function makeParentWithInstance(nestData, timeSec) {
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  seq.overwriteClip(nestData.nestPi, timeSec, 0, 0);
  return seq;
}

function instanceOn(seq, type, idx, name) {
  var tr = type === 'audio' ? seq.audioTracks[idx] : seq.videoTracks[idx];
  for (var i = 0; i < tr.clips.length; i++) {
    if (tr.clips[i].name === name) return tr.clips[i];
  }
  return null;
}

function select(seq, type, idx, name) {
  var c = instanceOn(seq, type, idx, name);
  if (!c) throw new Error('no clip ' + name + ' on ' + type + idx);
  c._selected = true;
  var ti = type === 'audio' ? seq.audioTracks[idx] : seq.videoTracks[idx];
  return { clip: c, trackIndex: idx, trackType: type === 'audio' ? 'audio' : 'video', _track: ti };
}

/* the QE view of the parent sequence: addTracks/removeXXXTrack are the QE
   calls the scratch-track recipe uses; the active-sequence name check reads
   q.name */
function makeQeMock(seq) {
  return {
    project: {
      getActiveSequence: function () {
        return {
          name: seq.name,
          addTracks: function (nv, na) { seq.addTracks(nv, na); },
          removeAudioTrack: function (idx) { seq.removeAudioTrack(idx); },
          removeVideoTrack: function (idx) { seq.removeVideoTrack(idx); }
        };
      }
    }
  };
}

function runOn(seq, sel, sequences, qeOverride) {
  var app = {
    project: {
      name: 'Test Project',
      activeSequence: seq,
      sequences: mkCollection(sequences || [])
    },
    enableQE: function () {}
  };
  return runUnnest(app, qeOverride || makeQeMock(seq), function () { return sel; });
}

function clipsOf(seq, type, idx) {
  var tr = type === 'audio' ? seq.audioTracks[idx] : seq.videoTracks[idx];
  return tr.clips.map(function (c) { return c.name + '[' + (Number(c.start.ticks) / TPS) + '..' + (Number(c.end.ticks) / TPS) + ']'; });
}

/* ---------- tests ---------- */

console.log('Unnest command tests (mock mirrors the probed 26.2.2 facts)');

/* T1: full-window unnest — the Smart Nest roundtrip case */
(function () {
  var nd = makeStandardNest('Nested 01', '000a001');
  var seq = makeParentWithInstance(nd, 10);
  var sel = [select(seq, 'video', 0, 'Nested 01'), select(seq, 'audio', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, true, 'T1 ok');
  eq(r.counts && r.counts.nests, 1, 'T1 nests=1');
  eq(r.counts && r.counts.placed, 2, 'T1 placed=2');
  eq(clipsOf(seq, 'video', 1).join(';'), '1[10..15];2[15..20]', 'T1 constituents on v1 at mapped spans');
  eq(clipsOf(seq, 'video', 0).join(';'), '', 'T1 v0 clean');
  eq(clipsOf(seq, 'audio', 0).join(';'), '', 'T1 a0 clean (auto half removed)');
  eq(nd.pi1.inSec, null, 'T1 pi1 in/out reset');
  eq(nd.pi2.inSec, null, 'T2 pi2 in/out reset');
})();

/* T2: retime (duration != out-in) is skipped, timeline untouched */
(function () {
  var nd = makeStandardNest('Nested 01', '000a002');
  var seq = makeParentWithInstance(nd, 10);
  var inst = instanceOn(seq, 'video', 0, 'Nested 01');
  inst.inPoint = TimeObj(ticksOfSec(2));
  inst.outPoint = TimeObj(ticksOfSec(8)); /* refit: 10 s span, 6 s window */
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, false, 'T2 ok=false');
  ok(r.message.indexOf('retime') >= 0, 'T2 message mentions retime', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'Nested 01[10..20]', 'T2 instance kept');
  eq(clipsOf(seq, 'video', 1).join(';'), '', 'T2 nothing placed');
})();

/* T3: foreign content on the target track -> skip, nothing touched */
(function () {
  var nd = makeStandardNest('Nested 01', '000a003');
  var seq = makeParentWithInstance(nd, 10);
  seq.videoTracks[1].clips.push(MockClip(seq.videoTracks[1], 'X', 'Video', ticksOfSec(12), ticksOfSec(14), 0, ticksOfSec(2), MockProjectItem('X')));
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  var before = clipsOf(seq, 'video', 0) + '|' + clipsOf(seq, 'video', 1);
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, false, 'T3 ok=false');
  ok(r.message.indexOf('foreign') >= 0, 'T3 message mentions foreign', r.message);
  eq(clipsOf(seq, 'video', 0) + '|' + clipsOf(seq, 'video', 1), before, 'T3 timeline unchanged');
})();

/* T4: locked target track -> skip */
(function () {
  var nd = makeStandardNest('Nested 01', '000a004');
  var seq = makeParentWithInstance(nd, 10);
  seq.videoTracks[1]._locked = true;
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, false, 'T4 ok=false');
  ok(r.message.indexOf('locked') >= 0, 'T4 message mentions locked', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'Nested 01[10..20]', 'T4 instance kept');
})();

/* T5: not enough tracks (nest needs v1, parent has one video track) */
(function () {
  var nd = makeStandardNest('Nested 01', '000a005');
  var seq = MockSequence('Tiny', 1, 1);
  seq.overwriteClip = makeOverwriteClip(seq);
  seq.overwriteClip(nd.nestPi, 0, 0, 0);
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, false, 'T5 ok=false');
  ok(r.message.indexOf('not enough tracks') >= 0, 'T5 message mentions tracks', r.message);
})();

/* T6: non-nest selection -> honest refusal */
(function () {
  var nd = makeStandardNest('Nested 01', '000a006');
  var seq = makeParentWithInstance(nd, 10);
  seq.videoTracks[0].clips.push(MockClip(seq.videoTracks[0], 'matte', 'Video', ticksOfSec(30), ticksOfSec(35), 0, ticksOfSec(5), MockProjectItem('matte')));
  var sel = [select(seq, 'video', 0, 'matte')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, false, 'T6 ok=false');
  ok(r.message.indexOf('no nested-sequence clips') >= 0, 'T6 message', r.message);
})();

/* T7: empty selection */
(function () {
  var nd = makeStandardNest('Nested 01', '000a007');
  var seq = makeParentWithInstance(nd, 10);
  var r = runOn(seq, [], [nd.nest]);
  eq(r.ok, false, 'T7 ok=false');
  ok(r.message.indexOf('no clips selected') >= 0, 'T7 message', r.message);
})();

/* T8: trimmed (UI-style) instance — clamped placement at the window edges */
(function () {
  var nd = makeStandardNest('Nested 01', '000a008');
  var seq = makeParentWithInstance(nd, 10);
  var inst = instanceOn(seq, 'video', 0, 'Nested 01');
  inst.start = TimeObj(ticksOfSec(12));
  inst.end = TimeObj(ticksOfSec(18));
  inst.inPoint = TimeObj(ticksOfSec(2));
  inst.outPoint = TimeObj(ticksOfSec(8)); /* duration 6 s == out-in */
  var audio = instanceOn(seq, 'audio', 0, 'Nested 01');
  audio.start = TimeObj(ticksOfSec(12));
  audio.end = TimeObj(ticksOfSec(18));
  audio.inPoint = TimeObj(ticksOfSec(2));
  audio.outPoint = TimeObj(ticksOfSec(8));
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, true, 'T8 ok');
  eq(clipsOf(seq, 'video', 1).join(';'), '1[12..15];2[15..18]', 'T8 clamped spans on v1');
  var placed1 = null;
  for (var i = 0; i < seq.videoTracks[1].clips.length; i++) {
    if (seq.videoTracks[1].clips[i].name === '1') placed1 = seq.videoTracks[1].clips[i];
  }
  ok(placed1 && Number(placed1.inPoint.ticks) === ticksOfSec(3602) && Number(placed1.outPoint.ticks) === ticksOfSec(3605),
    'T8 clip "1" carries the clamped source in/out', placed1 && (placed1.inPoint.ticks + '..' + placed1.outPoint.ticks));
  eq(clipsOf(seq, 'video', 0).join(';'), '', 'T8 instance gone');
  eq(clipsOf(seq, 'audio', 0).join(';'), '', 'T8 audio half gone');
})();

/* T9: partial placement -> placed clips rolled back, nest kept */
(function () {
  var nd = makeStandardNest('Nested 01', '000a009');
  var seq = makeParentWithInstance(nd, 10);
  nd.pi2.failNext = true;
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, false, 'T9 ok=false');
  ok(r.message.indexOf('partial placement') >= 0, 'T9 message mentions rollback', r.message);
  eq(clipsOf(seq, 'video', 1).join(';'), '', 'T9 placed clip rolled back');
  eq(clipsOf(seq, 'video', 0).join(';'), 'Nested 01[10..20]', 'T9 instance kept');
  eq(clipsOf(seq, 'audio', 0).join(';'), 'Nested 01[10..20]', 'T9 audio half kept');
})();

/* T10: audio-half-only selection still processes the whole instance */
(function () {
  var nd = makeStandardNest('Nested 01', '000a00a');
  var seq = makeParentWithInstance(nd, 10);
  var sel = [select(seq, 'audio', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, true, 'T10 ok');
  eq(r.counts && r.counts.nests, 1, 'T10 one instance (video twin found by signature)');
  eq(clipsOf(seq, 'video', 1).join(';'), '1[10..15];2[15..20]', 'T10 constituents placed');
  eq(clipsOf(seq, 'video', 0).join(';'), '', 'T10 video half removed');
})();

/* T11: two instances of the same nest in one run */
(function () {
  var nd = makeStandardNest('Nested 01', '000a00b');
  var seq = makeParentWithInstance(nd, 10);
  seq.overwriteClip(nd.nestPi, 30, 0, 0);
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  /* select both video halves */
  var second = null;
  for (var i = 0; i < seq.videoTracks[0].clips.length; i++) {
    var c = seq.videoTracks[0].clips[i];
    if (c.name === 'Nested 01' && Number(c.start.ticks) === ticksOfSec(30)) second = c;
  }
  second._selected = true;
  sel.push({ clip: second, trackIndex: 0, trackType: 'video' });
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, true, 'T11 ok');
  eq(r.counts && r.counts.nests, 2, 'T11 nests=2');
  eq(r.counts && r.counts.placed, 4, 'T11 placed=4');
  eq(clipsOf(seq, 'video', 1).join(';'), '1[10..15];2[15..20];1[30..35];2[35..40]', 'T11 both instances dissolved');
})();

/* T12: empty nest -> skip */
(function () {
  var nestPi = MockProjectItem('Empty', { isSequence: true, nodeId: '000a00c' });
  var nest = MockSequence('Empty', 2, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  nestPi.nestDurTicks = ticksOfSec(5);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  seq.overwriteClip(nestPi, 0, 0, 0);
  var sel = [select(seq, 'video', 0, 'Empty')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, false, 'T12 ok=false');
  ok(r.message.indexOf('empty nest') >= 0, 'T12 message', r.message);
})();

/* T13: unresolved sequence (nodeId mismatch) -> skip */
(function () {
  var nd = makeStandardNest('Nested 01', '000a00d');
  var otherPi = MockProjectItem('Nested 01', { isSequence: true, nodeId: '000a00e' });
  var seq = makeParentWithInstance(nd, 10);
  instanceOn(seq, 'video', 0, 'Nested 01').projectItem = otherPi; /* broken link */
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, false, 'T13 ok=false');
  ok(r.message.indexOf('sequence not resolved') >= 0, 'T13 message', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'Nested 01[10..20]', 'T13 instance kept');
})();

/* T14: nest content on the instance's own track — overwrite clobbers the
   instance, the sweep keeps the placed clips and clears the audio half */
(function () {
  var nestPi = MockProjectItem('N', { isSequence: true, nodeId: '000a00f' });
  var nest = MockSequence('N', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piA = MockProjectItem('A', { defOutSec: 3605 });
  var piB = MockProjectItem('B', { defOutSec: 3605 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'A', 'Video', 0, ticksOfSec(5), ticksOfSec(3600), ticksOfSec(3605), piA));
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'B', 'Video', ticksOfSec(5), ticksOfSec(10), ticksOfSec(3600), ticksOfSec(3605), piB));
  nestPi.nestDurTicks = ticksOfSec(10);
  var seq = makeParentWithInstance({ nestPi: nestPi }, 10);
  var sel = [select(seq, 'video', 0, 'N')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T14 ok');
  eq(r.counts && r.counts.nests, 1, 'T14 nests=1');
  eq(clipsOf(seq, 'video', 0).join(';'), 'A[10..15];B[15..20]', 'T14 constituents replaced the instance in place');
  eq(clipsOf(seq, 'audio', 0).join(';'), '', 'T14 audio half removed');
})();

/* T17: UI-nest shape — a video-only instance (NO linked audio half,
   getLinkedItems empty) whose nest keeps an empty audio track, and the nest
   is named after its own source (name == constituent name). This is the
   real-world case the first live run refused. */
(function () {
  var nestPi = MockProjectItem('intro.mov', { isSequence: true, nodeId: '000a00i' });
  var nest = MockSequence('intro.mov', 1, 1); /* content on v0, empty a0 */
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piM = MockProjectItem('intro.mov', { defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'intro.mov', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piM));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  /* video-only instance WITHOUT the audio half (UI-nest shape) */
  var vTr = seq.videoTracks[0];
  vTr.clips.push(MockClip(vTr, 'intro.mov', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  var sel = [select(seq, 'video', 0, 'intro.mov')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T17 ok (video-only UI-nest, empty nest audio)', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'intro.mov[10..14]', 'T17 constituent replaced the instance');
  eq(clipsOf(seq, 'audio', 0).join(';'), '', 'T17 audio untouched');
})();

/* T18: same shape but the constituent is an A/V source (.mov with sound) —
   the audio the nest never had is swept off after the placement */
(function () {
  var nestPi = MockProjectItem('intro.mov', { isSequence: true, nodeId: '000a00j' });
  var nest = MockSequence('intro.mov', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piM = MockProjectItem('intro.mov', { kind: 'av', defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'intro.mov', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piM));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr2 = seq.videoTracks[0];
  vTr2.clips.push(MockClip(vTr2, 'intro.mov', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  var sel = [select(seq, 'video', 0, 'intro.mov')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T18 ok (A/V constituent, no nest audio)', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'intro.mov[10..14]', 'T18 constituent replaced the instance');
  eq(clipsOf(seq, 'audio', 0).join(';'), '', 'T18 stray audio swept off');
})();

/* T19: nest WITH real audio content + audio half missing — the audio lands
   on the lowest track free in the range (the 2026-12-07 rule: A/V content
   always comes out, onto free tracks, nothing overwritten) */
(function () {
  var nestPi = MockProjectItem('avnest', { isSequence: true, nodeId: '000a00k' });
  var nest = MockSequence('avnest', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piV = MockProjectItem('avnest', { kind: 'video', defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'avnest', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piV));
  var piA = MockProjectItem('avnest', { kind: 'audio', defOutSec: 4 });
  nest.audioTracks[0].clips.push(MockClip(nest.audioTracks[0], 'avnest', 'Audio', 0, ticksOfSec(4), 0, ticksOfSec(4), piA));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr3 = seq.videoTracks[0];
  vTr3.clips.push(MockClip(vTr3, 'avnest', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  var sel = [select(seq, 'video', 0, 'avnest')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T19 ok (audio content, no audio half — free-track base)', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'avnest[10..14]', 'T19 video constituent replaced the instance');
  eq(clipsOf(seq, 'audio', 0).join(';'), 'avnest[10..14]', 'T19 audio content landed on the free a0');
})();

/* T15: nest sequence stays in the project (native unnest parity) */

/* T16: the dedupe — video+audio halves of one instance are one nest */
(function () {
  var nd = makeStandardNest('Nested 01', '000a00h');
  var seq = makeParentWithInstance(nd, 10);
  var sel = [select(seq, 'video', 0, 'Nested 01'), select(seq, 'audio', 0, 'Nested 01')];
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.counts && r.counts.nests, 1, 'T16 linked halves deduped into one instance');
  eq(r.counts && r.counts.placed, 2, 'T16 placed=2 (not 4)');
})();

/* T20: a busy audio track under a video-only instance no longer refuses —
   the auto target moves to the lowest track free in the range; the music
   stays untouched */
(function () {
  var nestPi = MockProjectItem('intro.mov', { isSequence: true, nodeId: '000a00p' });
  var nest = MockSequence('intro.mov', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piM = MockProjectItem('intro.mov', { defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'intro.mov', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piM));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr = seq.videoTracks[0];
  vTr.clips.push(MockClip(vTr, 'intro.mov', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  seq.audioTracks[0].clips.push(MockClip(seq.audioTracks[0], 'music', 'Audio', ticksOfSec(8), ticksOfSec(16), 0, ticksOfSec(8), MockProjectItem('music')));
  var sel = [select(seq, 'video', 0, 'intro.mov')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T20 ok (busy a0 skipped for a free track)', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'intro.mov[10..14]', 'T20 constituent replaced the instance');
  eq(clipsOf(seq, 'audio', 0).join(';'), 'music[8..16]', 'T20 music untouched');
  eq(clipsOf(seq, 'audio', 1).join(';'), '', 'T20 the free track stays clean');
})();

/* T21: a locked audio track is skipped by the free search too */
(function () {
  var nestPi = MockProjectItem('intro.mov', { isSequence: true, nodeId: '000a00q' });
  var nest = MockSequence('intro.mov', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piM = MockProjectItem('intro.mov', { defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'intro.mov', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piM));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr2 = seq.videoTracks[0];
  vTr2.clips.push(MockClip(vTr2, 'intro.mov', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  seq.audioTracks[0]._locked = true;
  var sel = [select(seq, 'video', 0, 'intro.mov')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T21 ok (locked a0 skipped, a1 used)', r.message);
  eq(clipsOf(seq, 'audio', 0).join(';'), '', 'T21 the locked track stays empty');
  eq(clipsOf(seq, 'video', 0).join(';'), 'intro.mov[10..14]', 'T21 constituent replaced the instance');
})();

/* T22: linked A/V constituents share one projectItem — in/out reset after
   EVERY placement (the first-reset-only scheme left the second placement's
   marks on the source) */
(function () {
  var nestPi = MockProjectItem('avnest', { isSequence: true, nodeId: '000a00r' });
  var nest = MockSequence('avnest', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piAV = MockProjectItem('av1', { kind: 'av', defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'av1', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piAV));
  nest.audioTracks[0].clips.push(MockClip(nest.audioTracks[0], 'av1', 'Audio', 0, ticksOfSec(4), 0, ticksOfSec(4), piAV));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  seq.overwriteClip(nestPi, 10, 0, 0);
  var sel = [select(seq, 'video', 0, 'avnest'), select(seq, 'audio', 0, 'avnest')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T22 ok', r.message);
  eq(r.counts && r.counts.placed, 2, 'T22 both constituents placed');
  eq(clipsOf(seq, 'video', 0).join(';'), 'av1[10..14]', 'T22 video constituent in place');
  eq(clipsOf(seq, 'audio', 0).join(';'), 'av1[10..14]', 'T22 audio constituent in place');
  eq(piAV.inSec, null, 'T22 in/out reset after the LAST placement of the shared pi (not only the first)');
  eq(piAV.outSec, null, 'T22 out cleared too');
})();

/* T23: two same-span instances of one nest on different tracks, both
   selected → both unnested (the old nodeId|start|end key merged them into
   one and silently dropped the second) */
(function () {
  var nestPi = MockProjectItem('N', { isSequence: true, nodeId: '000a00s' });
  var nest = MockSequence('N', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piA = MockProjectItem('A', { defOutSec: 3605 });
  var piB = MockProjectItem('B', { defOutSec: 3605 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'A', 'Video', 0, ticksOfSec(5), ticksOfSec(3600), ticksOfSec(3605), piA));
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'B', 'Video', ticksOfSec(5), ticksOfSec(10), ticksOfSec(3600), ticksOfSec(3605), piB));
  nestPi.nestDurTicks = ticksOfSec(10);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  seq.overwriteClip(nestPi, 10, 0, 0); /* instance 1: v0 + a0 */
  seq.overwriteClip(nestPi, 10, 1, 1); /* instance 2: v1 + a1, same span */
  var sel = [select(seq, 'video', 0, 'N'), select(seq, 'video', 1, 'N')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T23 ok', r.message);
  eq(r.counts && r.counts.nests, 2, 'T23 both same-span instances unnest');
  eq(clipsOf(seq, 'video', 0).join(';'), 'A[10..15];B[15..20]', 'T23 v0 dissolved');
  eq(clipsOf(seq, 'video', 1).join(';'), 'A[10..15];B[15..20]', 'T23 v1 dissolved');
  eq(clipsOf(seq, 'audio', 0).join(';'), '', 'T23 a0 clean');
  eq(clipsOf(seq, 'audio', 1).join(';'), '', 'T23 a1 clean');
})();

/* T24: one instance fails, another succeeds — ok stays true (semantics
   kept by user decision) and the report carries the error count */
(function () {
  var nd = makeStandardNest('Nested 01', '000a00t');
  var seq = makeParentWithInstance(nd, 10);
  seq.overwriteClip(nd.nestPi, 30, 0, 0);
  nd.pi1.failNext = true;
  var sel = [select(seq, 'video', 0, 'Nested 01')];
  var second = null;
  for (var i = 0; i < seq.videoTracks[0].clips.length; i++) {
    var c = seq.videoTracks[0].clips[i];
    if (c.name === 'Nested 01' && Number(c.start.ticks) === ticksOfSec(30)) second = c;
  }
  second._selected = true;
  sel.push({ clip: second, trackIndex: 0, trackType: 'video' });
  var r = runOn(seq, sel, [nd.nest]);
  eq(r.ok, true, 'T24 ok stays true on partial errors (semantics kept)', r.message);
  eq(r.counts && r.counts.errors, 2, 'T24 the failed item and the rollback are two errors', r.message);
  ok(r.message.indexOf('2 error(s)') !== -1, 'T24 message carries the error count', r.message);
  eq(r.counts && r.counts.nests, 1, 'T24 one nest succeeded');
  eq(clipsOf(seq, 'video', 0).join(';'), 'Nested 01[10..20]', 'T24 failed instance kept');
  eq(clipsOf(seq, 'video', 1).join(';'), '1[30..35];2[35..40]', 'T24 second dissolved onto v1');
})();

/* T25: THE LIVE-REPORTED BUG (2026-12-07) — a linked A/V clip's video was
   nested away, the audio stayed unlinked on its track (same name, same
   span). Unnesting the video-only nest returned the video but the old
   name+span sweep KILLED that original audio. Now: video only comes out,
   the original audio survives untouched */
(function () {
  var nestPi = MockProjectItem('intro.mov', { isSequence: true, nodeId: '000a00u' });
  var nest = MockSequence('intro.mov', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piM = MockProjectItem('intro.mov', { defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'intro.mov', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piM));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr4 = seq.videoTracks[0];
  vTr4.clips.push(MockClip(vTr4, 'intro.mov', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  /* the original audio: same name, same span, unlinked — nothing of ours */
  var originalAudio = MockClip(seq.audioTracks[0], 'intro.mov', 'Audio', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), MockProjectItem('intro.mov', { kind: 'audio', defOutSec: 4 }));
  seq.audioTracks[0].clips.push(originalAudio);
  var sel = [select(seq, 'video', 0, 'intro.mov')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T25 ok (the live-reported scenario)', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'intro.mov[10..14]', 'T25 video came out');
  eq(clipsOf(seq, 'audio', 0).join(';'), 'intro.mov[10..14]', 'T25 the original audio SURVIVED on its track');
  ok(seq.audioTracks[0].clips[0] === originalAudio, 'T25 it is the same clip object — not swept and re-made');
  eq(clipsOf(seq, 'audio', 1).join(';'), '', 'T25 no junk on the free track');
})();

/* T26: every audio track busy in the range and the instance has no audio
   half — a track is ADDED for the auto half and removed again (it carried
   nothing of ours); the music and the track count are untouched */
(function () {
  var nestPi = MockProjectItem('intro.mov', { isSequence: true, nodeId: '000a00v' });
  var nest = MockSequence('intro.mov', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piM = MockProjectItem('intro.mov', { defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'intro.mov', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piM));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 1);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr5 = seq.videoTracks[0];
  vTr5.clips.push(MockClip(vTr5, 'intro.mov', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  seq.audioTracks[0].clips.push(MockClip(seq.audioTracks[0], 'music', 'Audio', ticksOfSec(8), ticksOfSec(16), 0, ticksOfSec(8), MockProjectItem('music')));
  var sel = [select(seq, 'video', 0, 'intro.mov')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T26 ok (a track was added for the auto half)', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'intro.mov[10..14]', 'T26 video came out');
  eq(seq.audioTracks.numTracks, 1, 'T26 the added track was removed again', String(seq.audioTracks.numTracks));
  eq(clipsOf(seq, 'audio', 0).join(';'), 'music[8..16]', 'T26 music untouched');
})();

/* T26b: when even the add fails (QE unavailable), the instance is refused
   honestly and nothing is touched */
(function () {
  var nestPi = MockProjectItem('intro.mov', { isSequence: true, nodeId: '000a00x' });
  var nest = MockSequence('intro.mov', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piM = MockProjectItem('intro.mov', { defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'intro.mov', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piM));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 1);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr5b = seq.videoTracks[0];
  vTr5b.clips.push(MockClip(vTr5b, 'intro.mov', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  seq.audioTracks[0].clips.push(MockClip(seq.audioTracks[0], 'music', 'Audio', ticksOfSec(8), ticksOfSec(16), 0, ticksOfSec(8), MockProjectItem('music')));
  var beforeV = clipsOf(seq, 'video', 0).join(';');
  var beforeA = clipsOf(seq, 'audio', 0).join(';');
  var sel = [select(seq, 'video', 0, 'intro.mov')];
  var r = runOn(seq, sel, [nest], { project: { getActiveSequence: function () { return null; } } });
  eq(r.ok, false, 'T26b ok=false (the add itself failed)');
  ok(r.message.indexOf('cannot add') !== -1, 'T26b message names the reason', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), beforeV, 'T26b instance kept');
  eq(clipsOf(seq, 'audio', 0).join(';'), beforeA, 'T26b music untouched');
  eq(seq.audioTracks.numTracks, 1, 'T26b no track leaked', String(seq.audioTracks.numTracks));
})();

/* T27: an A/V constituent (sound inside a video-only nest) brings its audio
   — it lands on the free track and is removed by the link-follow; the
   original audio on the busy track survives */
(function () {
  var nestPi = MockProjectItem('intro.mov', { isSequence: true, nodeId: '000a00w' });
  var nest = MockSequence('intro.mov', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piM = MockProjectItem('intro.mov', { kind: 'av', defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'intro.mov', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piM));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 3);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr6 = seq.videoTracks[0];
  vTr6.clips.push(MockClip(vTr6, 'intro.mov', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  var originalAudio2 = MockClip(seq.audioTracks[0], 'intro.mov', 'Audio', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), MockProjectItem('intro.mov', { kind: 'audio', defOutSec: 4 }));
  seq.audioTracks[0].clips.push(originalAudio2);
  var sel = [select(seq, 'video', 0, 'intro.mov')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T27 ok (av constituent, busy a0)', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'intro.mov[10..14]', 'T27 video came out');
  eq(clipsOf(seq, 'audio', 0).join(';'), 'intro.mov[10..14]', 'T27 the original audio survived');
  ok(seq.audioTracks[0].clips[0] === originalAudio2, 'T27 the original audio object intact');
  eq(clipsOf(seq, 'audio', 1).join(';'), '', 'T27 the brought audio was cleaned off the free track');
})();

/* T30: A/V nest content + no free audio track — the added track STAYS and
   carries the output (user rule: add a track and put it there) */
(function () {
  var nestPi = MockProjectItem('avnest', { isSequence: true, nodeId: '000a00y' });
  var nest = MockSequence('avnest', 1, 1);
  nest.projectItem = nestPi;
  nestPi.nest = nest;
  var piV30 = MockProjectItem('avnest', { kind: 'video', defOutSec: 4 });
  nest.videoTracks[0].clips.push(MockClip(nest.videoTracks[0], 'avnest', 'Video', 0, ticksOfSec(4), 0, ticksOfSec(4), piV30));
  var piA30 = MockProjectItem('avnest', { kind: 'audio', defOutSec: 4 });
  nest.audioTracks[0].clips.push(MockClip(nest.audioTracks[0], 'avnest', 'Audio', 0, ticksOfSec(4), 0, ticksOfSec(4), piA30));
  nestPi.nestDurTicks = ticksOfSec(4);
  var seq = MockSequence('Temp 1', 3, 1);
  seq.overwriteClip = makeOverwriteClip(seq);
  var vTr7 = seq.videoTracks[0];
  vTr7.clips.push(MockClip(vTr7, 'avnest', 'Video', ticksOfSec(10), ticksOfSec(14), 0, ticksOfSec(4), nestPi));
  seq.audioTracks[0].clips.push(MockClip(seq.audioTracks[0], 'music', 'Audio', ticksOfSec(8), ticksOfSec(16), 0, ticksOfSec(8), MockProjectItem('music')));
  var sel = [select(seq, 'video', 0, 'avnest')];
  var r = runOn(seq, sel, [nest]);
  eq(r.ok, true, 'T30 ok (the output track was added and kept)', r.message);
  eq(clipsOf(seq, 'video', 0).join(';'), 'avnest[10..14]', 'T30 video constituent replaced the instance');
  eq(seq.audioTracks.numTracks, 2, 'T30 the added audio track stays', String(seq.audioTracks.numTracks));
  eq(clipsOf(seq, 'audio', 0).join(';'), 'avnest[10..14]', 'T30 the output sits on the added track (index 0 — addTracks inserts there)');
  eq(clipsOf(seq, 'audio', 1).join(';'), 'music[8..16]', 'T30 music untouched on its shifted track');
})();

console.log('');
lib.finish();
