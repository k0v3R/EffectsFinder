'use strict';
/*
 * EffectsFinder Smart Nest command tests (com.effectsfinder/commands/Smart Nest.jsx).
 * The real command body runs against a Node mock of the Premiere API whose
 * behaviour mirrors the live-probed 26.2.2 facts (bridge mailbox, 2026-11-08):
 *  - createSubsequence(true) copies the sequence IN/OUT range on ALL tracks
 *    (the selection is ignored), trims overlapping clips into the range,
 *    shifts them to range-relative positions, mirrors the track structure
 *    and lands the new sequence in the project root as "<seq>_Sub_NN";
 *  - trackItem.remove(false, false) deletes without ripple;
 *  - removeEmptyAudioTracks/removeEmptyVideoTracks (QE) drop empty tracks
 *    but always leave exactly one of each kind;
 *  - overwriteClip(projectItem, time, vTrack, aTrack) places the nest video
 *    on vTrack, the nest audio on aTrack, and auto-places one item per
 *    existing nest track type (even an empty one), overwriting the target
 *    ranges (overlapped clips are trimmed, like the live wav clobber);
 *  - proj.activeSequence is assignable both ways and qe.project
 *    .getActiveSequence() follows it;
 *  - nest.name assignment renames the project item too;
 *  - moveBin(bin) is the only move API;
 *  - unset sequence in/out reads as -400000 s.
 * Run: node tools/test-smart-nest.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'commands', 'Smart Nest.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');
var runSmartNest = new Function('app', 'qe', 'EF_selectedClips', 'EF_frameSeconds', src);

var lib = require('./test-lib.js');
var ok = lib.ok;
var TPS = lib.TPS;
var UNSET_TICKS = -400000 * TPS;

/* Mirrors EF_frameSeconds (jsx/ppro.jsx) — Smart Nest computes its placed-item
   match tolerance (half a frame) through this engine global in production. */
function mockFrameSeconds(seq) {
  var tb = -1;
  try { tb = Number(seq.timebase); } catch (eT) { tb = -1; }
  if (tb > 0) return tb / TPS;
  return 1 / 25;
}

/* ---------- mock primitives ---------- */

var nodeIdCounter = 0x10000;
function nextNodeId() {
  nodeIdCounter += 1;
  var h = nodeIdCounter.toString(16);
  while (h.length < 8) h = '0' + h;
  return h;
}

var TimeObj = lib.TimeObj;

function collection() {
  return lib.mkCollection([]);
}

function setArr(arr, items) {
  arr.splice(0, arr.length);
  for (var i = 0; i < items.length; i++) arr.push(items[i]);
}

function makeProjectItem(name, opts) {
  opts = opts || {};
  var pi = {
    name: name,
    nodeId: opts.nodeId || nextNodeId(),
    type: opts.isBin ? 2 : 1,
    __parent: null
  };
  if (opts.isBin) pi.children = collection();
  pi.isSequence = function () { return !!opts.isSeq; };
  pi.moveBin = function (bin) {
    var parent = this.__parent;
    if (parent) {
      var k = parent.children.indexOf(this);
      if (k >= 0) parent.children.splice(k, 1);
    }
    bin.children.push(this);
    this.__parent = bin;
  };
  return pi;
}

function makeBin(name) {
  return makeProjectItem(name, { isBin: true });
}

function makeFootage(name) {
  return makeProjectItem(name, {});
}

/* A timeline/nest clip. opts: {name, pi, type, start, end, inPoint, outPoint,
   selected, linked (array or null), throwLinked}. Ticks in, all of them. */
function makeClip(opts) {
  var c = {
    name: opts.name,
    mediaType: opts.type === 'video' ? 'Video' : 'Audio',
    nodeId: nextNodeId(),
    projectItem: opts.pi,
    parentTrackIndex: -1,
    start: TimeObj(opts.start),
    end: TimeObj(opts.end),
    inPoint: TimeObj(opts.inPoint !== undefined ? opts.inPoint : opts.start),
    outPoint: TimeObj(opts.outPoint !== undefined ? opts.outPoint : opts.end),
    __trackArr: null,
    isSelected: function () { return !!opts.selected; },
    remove: function () {
      var arr = this.__trackArr;
      if (!arr) return;
      var k = arr.indexOf(this);
      if (k >= 0) arr.splice(k, 1);
    }
  };
  if (opts.throwLinked) {
    c.getLinkedItems = function () { throw new Error('link API unavailable'); };
  } else {
    c.getLinkedItems = function () { return c.linked || null; };
  }
  return c;
}

function makeTracks(type, lists) {
  var arr = [];
  for (var t = 0; t < lists.length; t++) {
    var clips = collection();
    for (var c = 0; c < lists[t].length; c++) {
      var cl = lists[t][c];
      cl.parentTrackIndex = t;
      cl.__trackArr = clips;
      clips.push(cl);
    }
    arr.push({ clips: clips, __type: type, __idx: t });
  }
  arr.numTracks = lists.length;
  return arr;
}

function seqDurationTicks(seq) {
  var maxEnd = 0;
  var groups = [seq.videoTracks, seq.audioTracks];
  for (var g = 0; g < groups.length; g++) {
    for (var t = 0; t < groups[g].numTracks; t++) {
      var clips = groups[g][t].clips;
      for (var c = 0; c < clips.numItems; c++) {
        var e = Number(clips[c].end.ticks);
        if (e > maxEnd) maxEnd = e;
      }
    }
  }
  return maxEnd;
}

/* Trimmed copy of a clip into [rS, rE), positions relative to rS. */
function trimmedCopy(c, rS, rE) {
  var cs = Number(c.start.ticks);
  var ce = Number(c.end.ticks);
  if (ce <= rS || cs >= rE) return null;
  var ns = Math.max(cs, rS) - rS;
  var ne = Math.min(ce, rE) - rS;
  if (ne <= ns) return null;
  var cutHead = Math.max(cs, rS) - cs;
  return makeClip({
    name: c.name,
    pi: c.projectItem,
    type: c.mediaType === 'Video' ? 'video' : 'audio',
    start: ns,
    end: ne,
    inPoint: Number(c.inPoint.ticks) + cutHead,
    outPoint: Number(c.inPoint.ticks) + cutHead + (ne - ns),
    selected: false,
    linked: null
  });
}

/* QE addTracks(videoCount, audioCount): INSERTS the new empty track at
   index 0, shifting the existing ones down (live-probed on 26.2.2). */
function appendTracks(tracks, count, type) {
  for (var i = 0; i < count; i++) {
    tracks.unshift({ clips: collection(), __type: type, __idx: 0 });
  }
  tracks.numTracks = tracks.length;
  for (var t = 0; t < tracks.numTracks; t++) {
    tracks[t].__idx = t;
    var clips = tracks[t].clips;
    for (var c = 0; c < clips.numItems; c++) clips[c].parentTrackIndex = t;
  }
}

/* QE removeAudioTrack/removeVideoTrack: refuses on the last track of its
   kind (probed sticky minimum). */
function removeTrackAt(tracks, idx) {
  if (tracks.numTracks <= 1) return;
  if (idx < 0 || idx >= tracks.numTracks) return;
  tracks.splice(idx, 1);
  tracks.numTracks = tracks.length;
  for (var t = 0; t < tracks.numTracks; t++) {
    tracks[t].__idx = t;
    var clips = tracks[t].clips;
    for (var c = 0; c < clips.numItems; c++) clips[c].parentTrackIndex = t;
  }
}

function makeSequence(name, videoLists, audioLists, timebase) {
  var seq = {
    __name: name,
    projectItem: null,
    timebase: timebase || Math.round(TPS / 25), /* ticks per frame, like seq.timebase */
    __in: null,
    __out: null,
    __subCounter: 0,
    __selection: [],
    videoTracks: makeTracks('video', videoLists),
    audioTracks: makeTracks('audio', audioLists)
  };
  Object.defineProperty(seq, 'name', {
    get: function () { return seq.__name; },
    set: function (v) {
      seq.__name = String(v);
      if (seq.projectItem) seq.projectItem.name = String(v);
    }
  });
  seq.getSelection = function () { return seq.__selection.slice(); };
  seq.setSelection = function (a) { seq.__selection = (a || []).slice(); };
  seq.getInPointAsTime = function () { return TimeObj(seq.__in === null ? UNSET_TICKS : seq.__in); };
  seq.getOutPointAsTime = function () { return TimeObj(seq.__out === null ? UNSET_TICKS : seq.__out); };
  seq.setInPoint = function (sec) { seq.__in = Math.round(Number(sec) * TPS); };
  seq.setOutPoint = function (sec) { seq.__out = Math.round(Number(sec) * TPS); };
  seq.removeEmptyAudioTracks = function () { removeEmptyTracks(seq.audioTracks); };
  seq.removeEmptyVideoTracks = function () { removeEmptyTracks(seq.videoTracks); };
  seq.addTracks = function (nv, na) {
    appendTracks(seq.videoTracks, Number(nv) || 0, 'video');
    appendTracks(seq.audioTracks, Number(na) || 0, 'audio');
  };
  seq.removeAudioTrack = function (idx) { removeTrackAt(seq.audioTracks, idx); };
  seq.removeVideoTrack = function (idx) { removeTrackAt(seq.videoTracks, idx); };
  return seq;
}

/* Drop the empty tracks in place, always leaving exactly one (the Premiere
   sticky minimum, probed live: 3 audio tracks \u2192 1). */
function removeEmptyTracks(tracks) {
  var kept = [];
  for (var t = 0; t < tracks.numTracks; t++) {
    if (tracks[t].clips.numItems > 0) kept.push(tracks[t]);
  }
  if (kept.length === 0 && tracks.numTracks > 0) kept.push(tracks[0]);
  tracks.length = 0;
  for (var k = 0; k < kept.length; k++) tracks.push(kept[k]);
  tracks.numTracks = kept.length;
  for (var t2 = 0; t2 < tracks.numTracks; t2++) {
    tracks[t2].__idx = t2;
    var clips = tracks[t2].clips;
    for (var c = 0; c < clips.numItems; c++) clips[c].parentTrackIndex = t2;
  }
}

function makeProject(activeName, rootChildren, sequences) {
  var root = makeProjectItem('proj', { isBin: true });
  root.children = collection();
  var initial = rootChildren || [];
  for (var i0 = 0; i0 < initial.length; i0++) root.children.push(initial[i0]);
  for (var i = 0; i < root.children.length; i++) root.children[i].__parent = root;
  root.createBin = function (n) {
    var b = makeBin(n);
    root.children.push(b);
    b.__parent = root;
    return b;
  };
  var proj = {
    activeSequence: null,
    rootItem: root,
    sequences: sequences || { numSequences: 0 }
  };
  proj.openSequence = function () { return false; };
  return proj;
}

/* createSubsequence(true): range = current in/out (or whole sequence when
   unset), all tracks, trimmed + shifted, lands in the project root. */
function mockCreateSubsequence(proj, src) {
  var rS = src.__in;
  var rE = src.__out;
  if (rS === null || rE === null || rE <= rS) {
    rS = 0;
    rE = seqDurationTicks(src);
  }
  if (rE <= rS) return undefined;
  src.__subCounter += 1;
  var nn = String(src.__subCounter);
  while (nn.length < 2) nn = '0' + nn;
  var name = src.__name + '_Sub_' + nn;

  function mirror(tracks) {
    var lists = [];
    for (var t = 0; t < tracks.numTracks; t++) {
      var clips = tracks[t].clips;
      var copies = [];
      for (var c = 0; c < clips.numItems; c++) {
        var copy = trimmedCopy(clips[c], rS, rE);
        if (copy) copies.push(copy);
      }
      lists.push(copies);
    }
    return lists;
  }

  var nest = makeSequence(name, mirror(src.videoTracks), mirror(src.audioTracks));
  var pi = makeProjectItem(name, { isSeq: true });
  pi.__sequence = nest;
  nest.projectItem = pi;
  proj.rootItem.children.push(pi);
  pi.__parent = proj.rootItem;
  return nest;
}

/* overwriteClip(pi, time, vIdx, aIdx): one placed item per existing nest
   track type; target ranges are overwritten (overlapped clips trimmed). */
function mockOverwrite(proj, seq, pi, time, vIdx, aIdx) {
  var nest = pi.__sequence;
  if (!nest) return false;
  var dur = seqDurationTicks(nest);
  if (dur <= 0) return false;
  var s = Math.round(Number(time) * TPS);
  var e = s + dur;
  var placedAny = false;

  function place(tracks, idx, type) {
    if (tracks.numTracks < 1) return false;
    if (idx < 0 || idx >= tracks.numTracks) return false;
    var track = tracks[idx];
    var kept = [];
    var clips = track.clips;
    for (var c = 0; c < clips.numItems; c++) {
      var cl = clips[c];
      var cs = Number(cl.start.ticks);
      var ce = Number(cl.end.ticks);
      if (ce <= s || cs >= e) { kept.push(cl); continue; }
      if (cs < s) {
        kept.push(makeClip({
          name: cl.name, pi: cl.projectItem, type: type,
          start: cs, end: s,
          inPoint: Number(cl.inPoint.ticks), outPoint: Number(cl.inPoint.ticks) + (s - cs),
          selected: false, linked: null
        }));
      }
      if (ce > e) {
        kept.push(makeClip({
          name: cl.name, pi: cl.projectItem, type: type,
          start: e, end: ce,
          inPoint: Number(cl.inPoint.ticks) + (e - cs), outPoint: Number(cl.outPoint.ticks),
          selected: false, linked: null
        }));
      }
    }
    kept.push(makeClip({
      name: pi.name, pi: pi, type: type,
      start: s, end: e, inPoint: 0, outPoint: dur,
      selected: false, linked: null
    }));
    kept.sort(function (a, b) { return Number(a.start.ticks) - Number(b.start.ticks); });
    setArr(track.clips, kept);
    for (var k = 0; k < kept.length; k++) {
      kept[k].__trackArr = track.clips;
      kept[k].parentTrackIndex = track.__idx;
    }
    return true;
  }

  if (nest.videoTracks.numTracks >= 1 && place(seq.videoTracks, vIdx, 'video')) placedAny = true;
  if (nest.audioTracks.numTracks >= 1 && place(seq.audioTracks, aIdx, 'audio')) placedAny = true;
  return placedAny;
}

function makeApp(proj) {
  return {
    project: proj,
    enableQE: function () { /* QE is always available in the mock */ }
  };
}

function makeQe(proj) {
  return {
    project: {
      getActiveSequence: function () { return proj.activeSequence; }
    }
  };
}

/* Mirrors EF_selectedClips (jsx/ppro.jsx:271). */
function mockSelectedClips(seq) {
  var found = [];
  var groups = [
    { list: seq.videoTracks, type: 'video' },
    { list: seq.audioTracks, type: 'audio' }
  ];
  for (var g = 0; g < groups.length; g++) {
    var tracks = groups[g].list;
    for (var t = 0; t < tracks.numTracks; t++) {
      var clips = tracks[t].clips;
      for (var c = 0; c < clips.numItems; c++) {
        if (clips[c].isSelected()) found.push({ clip: clips[c], trackIndex: t, trackType: groups[g].type });
      }
    }
  }
  return found;
}

/* wire createSubsequence/overwriteClip onto a sequence that can reach the project */
function attachProject(seq, proj) {
  seq.createSubsequence = function (ignore) { return mockCreateSubsequence(proj, seq); };
  seq.overwriteClip = function (pi, time, vIdx, aIdx) { return mockOverwrite(proj, seq, pi, time, vIdx, aIdx); };
  return seq;
}

function run(proj) {
  return runSmartNest(makeApp(proj), makeQe(proj), mockSelectedClips, mockFrameSeconds);
}

function findBin(root, name) {
  for (var i = 0; i < root.children.length; i++) {
    if (root.children[i].type === 2 && root.children[i].name === name) return root.children[i];
  }
  return null;
}

function second(sec) { return sec * TPS; }

/* ---------- tests ---------- */

console.log('guards:');
var r0 = run(makeProject(null, []));
ok(r0 && r0.ok === false && /no active sequence/.test(r0.message), 'no active sequence \u2192 honest error', JSON.stringify(r0));

var emptySeq = makeSequence('Temp 1', [[], [], []], [[], [], []]);
var projEmpty = makeProject('Temp 1', [], [emptySeq]);
projEmpty.activeSequence = emptySeq;
var r1 = run(projEmpty);
ok(r1 && r1.ok === false && /no clips selected/.test(r1.message), 'no selection \u2192 honest error', JSON.stringify(r1));

console.log('single video clip:');
var shotA = makeFootage('shotA');
var s1clip = makeClip({ name: 'shotA', pi: shotA, type: 'video', start: 0, end: second(5), selected: true });
var s1 = makeSequence('Temp 1', [[s1clip], [], []], [[], [], []]);
var proj1 = makeProject('Temp 1', [shotA], [s1]);
proj1.activeSequence = s1;
attachProject(s1, proj1);
var r2 = run(proj1);
ok(r2 && r2.ok === true && r2.counts && r2.counts.nests === 1, 'one nest created', JSON.stringify(r2));
var bin2 = findBin(proj1.rootItem, 'Smart Nest');
ok(!!bin2, '"Smart Nest" bin created at the root');
ok(bin2 && bin2.children.length === 1 && bin2.children[0].name === 'shotA', 'nest named after the clip, inside the bin', bin2 && JSON.stringify(bin2.children.map(function (c) { return c.name; })));
var nest2 = bin2 && bin2.children[0].__sequence;
ok(nest2 && nest2.videoTracks.numTracks === 1 && nest2.audioTracks.numTracks === 1, 'empty tracks dropped down to the one-sticky minimum', nest2 && (nest2.videoTracks.numTracks + '/' + nest2.audioTracks.numTracks));
ok(s1.videoTracks[0].clips.numItems === 1 && Number(s1.videoTracks[0].clips[0].start.ticks) === 0 && Number(s1.videoTracks[0].clips[0].end.ticks) === second(5), 'timeline clip replaced at the same position');
ok(s1.videoTracks[0].clips[0].name === 'shotA', 'timeline item shows the clip name (rename before placement)', s1.videoTracks[0].clips[0].name);
ok(s1.videoTracks[0].clips[0].projectItem === bin2.children[0], 'timeline item references the nest project item');
ok(s1.audioTracks[0].clips.numItems === 0, 'auto audio item on the free track removed', JSON.stringify(s1.audioTracks.map(function (t) { return t.clips.numItems; })));
ok(s1.__selection.length === 0, 'selection cleared at the end');
ok(s1.__in === UNSET_TICKS && s1.__out === UNSET_TICKS, 'unset in/out restored to the unset sentinel', String(s1.__in) + '/' + String(s1.__out));
ok(nest2 && nest2.videoTracks[0].clips.numItems === 1 && nest2.videoTracks[0].clips[0].name === 'shotA', 'nest keeps the clip copy');

console.log('linked AV pair:');
var shotAV = makeFootage('shotAV');
var avV = makeClip({ name: 'shotAV', pi: shotAV, type: 'video', start: 0, end: second(5), selected: true });
var avA = makeClip({ name: 'shotAV', pi: shotAV, type: 'audio', start: 0, end: second(5), selected: true });
avV.linked = [avA];
avA.linked = [avV];
var s3 = makeSequence('Temp 1', [[avV], [], []], [[avA], [], []]);
var proj3 = makeProject('Temp 1', [shotAV], [s3]);
proj3.activeSequence = s3;
attachProject(s3, proj3);
var r3 = run(proj3);
ok(r3 && r3.ok === true && r3.counts.nests === 1, 'linked AV \u2192 one nest', JSON.stringify(r3));
var bin3 = findBin(proj3.rootItem, 'Smart Nest');
var nest3 = bin3 && bin3.children[0] && bin3.children[0].__sequence;
ok(nest3 && bin3.children[0].name === 'shotAV', 'nest named after the clip');
ok(nest3 && nest3.videoTracks[0].clips.numItems === 1 && nest3.audioTracks[0].clips.numItems === 1, 'nest holds both video and audio');
ok(s3.videoTracks[0].clips.numItems === 1 && Number(s3.videoTracks[0].clips[0].end.ticks) === second(5), 'video replaced in place');
ok(s3.audioTracks[0].clips.numItems === 1 && Number(s3.audioTracks[0].clips[0].end.ticks) === second(5), 'audio replaced in place');

console.log('video half only (linked pair):');
var shotHalf = makeFootage('half');
var hOnlyV = makeClip({ name: 'half', pi: shotHalf, type: 'video', start: 0, end: second(5), selected: true });
var hOnlyA = makeClip({ name: 'half', pi: shotHalf, type: 'audio', start: 0, end: second(5), selected: false });
hOnlyV.linked = [hOnlyA];
hOnlyA.linked = [hOnlyV];
var sH = makeSequence('Temp 1', [[hOnlyV], [], []], [[hOnlyA], [], []]);
var projH = makeProject('Temp 1', [shotHalf], [sH]);
projH.activeSequence = sH;
attachProject(sH, projH);
var rH = run(projH);
ok(rH && rH.ok === true && rH.counts.nests === 1, 'video-only half nests', JSON.stringify(rH));
ok(sH.audioTracks[0].clips.numItems === 1 && sH.audioTracks[0].clips[0] === hOnlyA && Number(sH.audioTracks[0].clips[0].end.ticks) === second(5), 'unselected linked audio stays on the timeline, intact', JSON.stringify(sH.audioTracks.map(function (t) { return t.clips.numItems; })));
ok(sH.audioTracks.numTracks === 3, 'no scratch track needed \u2014 a free audio track took the auto item', String(sH.audioTracks.numTracks));
var binH = findBin(projH.rootItem, 'Smart Nest');
ok(sH.videoTracks[0].clips.numItems === 1 && sH.videoTracks[0].clips[0].name === 'half' && sH.videoTracks[0].clips[0].projectItem === binH.children[0], 'video replaced by the nest in place');
var nestH = binH && binH.children[0] && binH.children[0].__sequence;
ok(nestH && nestH.videoTracks[0].clips.numItems === 1 && nestH.videoTracks[0].clips[0].name === 'half', 'nest holds the video copy');
var nestHAudio = 0;
for (var tH = 0; tH < nestH.audioTracks.numTracks; tH++) nestHAudio += nestH.audioTracks[tH].clips.numItems;
ok(nestHAudio === 0, 'unselected audio is NOT sucked into the nest', String(nestHAudio));
ok(sH.audioTracks[1].clips.numItems === 0 && sH.audioTracks[2].clips.numItems === 0, 'auto audio item cleaned from the free track only');

console.log('audio half only (linked pair):');
var shotHalf2 = makeFootage('halfv');
var hOnlyV2 = makeClip({ name: 'halfv', pi: shotHalf2, type: 'video', start: 0, end: second(5), selected: false });
var hOnlyA2 = makeClip({ name: 'halfv', pi: shotHalf2, type: 'audio', start: 0, end: second(5), selected: true });
hOnlyV2.linked = [hOnlyA2];
hOnlyA2.linked = [hOnlyV2];
var sH2 = makeSequence('Temp 1', [[hOnlyV2]], [[hOnlyA2], [], []]);
var projH2 = makeProject('Temp 1', [shotHalf2], [sH2]);
projH2.activeSequence = sH2;
attachProject(sH2, projH2);
var rH2 = run(projH2);
ok(rH2 && rH2.ok === true && rH2.counts.nests === 1, 'audio-only half nests', JSON.stringify(rH2));
ok(sH2.videoTracks.numTracks === 1, 'scratch video track removed after the run', String(sH2.videoTracks.numTracks));
ok(sH2.videoTracks[0].clips.numItems === 1 && sH2.videoTracks[0].clips[0] === hOnlyV2 && Number(sH2.videoTracks[0].clips[0].end.ticks) === second(5), 'unselected linked video stays on the timeline, intact', JSON.stringify(sH2.videoTracks.map(function (t) { return t.clips.numItems; })));
var binH2 = findBin(projH2.rootItem, 'Smart Nest');
ok(sH2.audioTracks[0].clips.numItems === 1 && sH2.audioTracks[0].clips[0].name === 'halfv' && sH2.audioTracks[0].clips[0].projectItem === binH2.children[0], 'audio replaced by the nest in place');
var nestH2 = binH2 && binH2.children[0] && binH2.children[0].__sequence;
var nestH2Video = 0;
for (var tH2 = 0; tH2 < nestH2.videoTracks.numTracks; tH2++) nestH2Video += nestH2.videoTracks[tH2].clips.numItems;
ok(nestH2Video === 0, 'unselected video is NOT sucked into the nest', String(nestH2Video));
ok(nestH2 && nestH2.audioTracks[0].clips.numItems === 1, 'nest holds the audio copy');

console.log('video half only, every audio track busy (scratch):');
var shotHalf3 = makeFootage('half2');
var musicHalf3 = makeFootage('music');
var hOnlyV3 = makeClip({ name: 'half2', pi: shotHalf3, type: 'video', start: 0, end: second(5), selected: true });
var hOnlyA3 = makeClip({ name: 'half2', pi: shotHalf3, type: 'audio', start: 0, end: second(5), selected: false });
var cMusicH3 = makeClip({ name: 'music', pi: musicHalf3, type: 'audio', start: 0, end: second(20), selected: false });
hOnlyV3.linked = [hOnlyA3];
hOnlyA3.linked = [hOnlyV3];
var sH3 = makeSequence('Temp 1', [[hOnlyV3], [], []], [[hOnlyA3], [cMusicH3]]);
var projH3 = makeProject('Temp 1', [shotHalf3, musicHalf3], [sH3]);
projH3.activeSequence = sH3;
attachProject(sH3, projH3);
var rH3 = run(projH3);
ok(rH3 && rH3.ok === true && rH3.counts.nests === 1, 'scratch audio track nests the video half', JSON.stringify(rH3));
ok(sH3.audioTracks.numTracks === 2, 'scratch audio track removed after the run', String(sH3.audioTracks.numTracks));
ok(sH3.audioTracks[0].clips.numItems === 1 && sH3.audioTracks[0].clips[0] === hOnlyA3 && Number(sH3.audioTracks[0].clips[0].end.ticks) === second(5), 'unselected linked audio intact on its own track despite the insertion shift', JSON.stringify(sH3.audioTracks.map(function (t) { return t.clips.numItems; })));
ok(sH3.audioTracks[1].clips.numItems === 1 && sH3.audioTracks[1].clips[0].name === 'music' && Number(sH3.audioTracks[1].clips[0].end.ticks) === second(20), 'music bed intact');
ok(sH3.videoTracks[0].clips.numItems === 1 && sH3.videoTracks[0].clips[0].name === 'half2', 'video replaced in place');

console.log('two clips, duplicate names:');
var piB1 = makeFootage('b');
var piB2 = makeFootage('b');
var cB1 = makeClip({ name: 'b', pi: piB1, type: 'video', start: 0, end: second(5), selected: true });
var cB2 = makeClip({ name: 'b', pi: piB2, type: 'video', start: second(5), end: second(10), selected: true });
var s4 = makeSequence('Temp 1', [[cB1, cB2], [], []], [[], [], []]);
var proj4 = makeProject('Temp 1', [piB1, piB2], [s4]);
proj4.activeSequence = s4;
attachProject(s4, proj4);
var r4 = run(proj4);
ok(r4 && r4.ok === true && r4.counts.nests === 2, 'two clips \u2192 two nests', JSON.stringify(r4));
var bin4 = findBin(proj4.rootItem, 'Smart Nest');
var names4 = bin4 ? bin4.children.map(function (c) { return c.name; }).sort() : [];
ok(JSON.stringify(names4) === JSON.stringify(['b', 'b 2']), 'duplicate clip names deduped with a suffix', JSON.stringify(names4));
ok(s4.videoTracks[0].clips.numItems === 2 && Number(s4.videoTracks[0].clips[0].end.ticks) === second(5) && Number(s4.videoTracks[0].clips[1].start.ticks) === second(5), 'both timeline positions replaced, adjacent clip untouched');

console.log('music bed survives (video-only clip):');
var shotM = makeFootage('shotM');
var musicM = makeFootage('music');
var cM = makeClip({ name: 'shotM', pi: shotM, type: 'video', start: second(5), end: second(10), selected: true });
var cMusic = makeClip({ name: 'music', pi: musicM, type: 'audio', start: 0, end: second(20), selected: false });
var s5 = makeSequence('Temp 1', [[cM], [], []], [[cMusic], [], []]);
var proj5 = makeProject('Temp 1', [shotM, musicM], [s5]);
proj5.activeSequence = s5;
attachProject(s5, proj5);
var r5 = run(proj5);
ok(r5 && r5.ok === true && r5.counts.nests === 1, 'video-only clip nested', JSON.stringify(r5));
ok(s5.audioTracks[0].clips.numItems === 1 && Number(s5.audioTracks[0].clips[0].start.ticks) === 0 && Number(s5.audioTracks[0].clips[0].end.ticks) === second(20), 'music bed intact on A0', JSON.stringify(s5.audioTracks.map(function (t) { return t.clips.numItems; })));
ok(s5.audioTracks[1].clips.numItems === 0, 'auto audio item removed from the free track');
ok(s5.audioTracks.numTracks === 3, 'existing free track preferred \u2014 no track added', String(s5.audioTracks.numTracks));
var nest5 = findBin(proj5.rootItem, 'Smart Nest').children[0].__sequence;
var nestAudioClips = 0;
for (var t5 = 0; t5 < nest5.audioTracks.numTracks; t5++) nestAudioClips += nest5.audioTracks[t5].clips.numItems;
ok(nestAudioClips === 0, 'music not sucked into the nest', String(nestAudioClips));
ok(nest5.videoTracks[0].clips.numItems === 1 && nest5.videoTracks[0].clips[0].name === 'shotM', 'nest holds only the selected clip');

console.log('scratch audio track when every audio track is busy:');
var shotS = makeFootage('shotS');
var musicS = makeFootage('music');
var sfxS = makeFootage('sfx');
var cS = makeClip({ name: 'shotS', pi: shotS, type: 'video', start: second(5), end: second(10), selected: true });
var cMusicS = makeClip({ name: 'music', pi: musicS, type: 'audio', start: 0, end: second(20), selected: false });
var cSfxS = makeClip({ name: 'sfx', pi: sfxS, type: 'audio', start: second(2), end: second(12), selected: false });
var s6 = makeSequence('Temp 1', [[cS], [], []], [[cMusicS], [cSfxS]]);
var proj6 = makeProject('Temp 1', [shotS, musicS, sfxS], [s6]);
proj6.activeSequence = s6;
attachProject(s6, proj6);
var r6 = run(proj6);
ok(r6 && r6.ok === true && r6.counts.nests === 1, 'two busy audio tracks \u2192 scratch track nests the clip', JSON.stringify(r6));
ok(s6.audioTracks.numTracks === 2, 'scratch audio track removed after the run', String(s6.audioTracks.numTracks));
ok(s6.audioTracks[0].clips.numItems === 1 && Number(s6.audioTracks[0].clips[0].start.ticks) === 0 && Number(s6.audioTracks[0].clips[0].end.ticks) === second(20), 'music bed intact on its own track \u2014 nothing clobbered');
ok(s6.audioTracks[1].clips.numItems === 1 && Number(s6.audioTracks[1].clips[0].start.ticks) === second(2) && Number(s6.audioTracks[1].clips[0].end.ticks) === second(12), 'sfx intact on its own track despite the insertion shift');
ok(s6.videoTracks[0].clips.numItems === 1 && s6.videoTracks[0].clips[0].name === 'shotS' && Number(s6.videoTracks[0].clips[0].end.ticks) === second(10), 'video replaced in place with the clip name');
var binS = findBin(proj6.rootItem, 'Smart Nest');
ok(binS && binS.children.length === 1 && binS.children[0].name === 'shotS', 'nest in the Smart Nest bin');

console.log('scratch track failure \u2192 honest skip:');
var shotS2 = makeFootage('shotS2');
var musicS2 = makeFootage('music');
var cS2 = makeClip({ name: 'shotS2', pi: shotS2, type: 'video', start: second(5), end: second(10), selected: true });
var cMusicS2 = makeClip({ name: 'music', pi: musicS2, type: 'audio', start: 0, end: second(20), selected: false });
var s6b = makeSequence('Temp 1', [[cS2], [], []], [[cMusicS2]]);
var proj6b = makeProject('Temp 1', [shotS2, musicS2], [s6b]);
proj6b.activeSequence = s6b;
attachProject(s6b, proj6b);
s6b.addTracks = function () { throw new Error('track adding unavailable'); };
var r6b = run(proj6b);
ok(r6b && r6b.ok === false && r6b.counts.skipped === 1 && /could not be added/.test(r6b.message), 'addTracks failure \u2192 honest skip', JSON.stringify(r6b));
ok(s6b.audioTracks.numTracks === 1 && s6b.videoTracks[0].clips.numItems === 1 && s6b.videoTracks[0].clips[0] === cS2, 'timeline and track count untouched by the skip', String(s6b.audioTracks.numTracks));

console.log('scratch video track when every video track is busy:');
var voiceV = makeFootage('voice');
var bgV = makeFootage('bgs');
var cVoice = makeClip({ name: 'voice', pi: voiceV, type: 'audio', start: 0, end: second(4), selected: true });
var cBg = makeClip({ name: 'bgs', pi: bgV, type: 'video', start: 0, end: second(10), selected: false });
var s12 = makeSequence('Temp 1', [[cBg]], [[cVoice], [], []]);
var proj12 = makeProject('Temp 1', [voiceV, bgV], [s12]);
proj12.activeSequence = s12;
attachProject(s12, proj12);
var r12 = run(proj12);
ok(r12 && r12.ok === true && r12.counts.nests === 1, 'single busy video track \u2192 scratch track nests the audio clip', JSON.stringify(r12));
ok(s12.videoTracks.numTracks === 1, 'scratch video track removed after the run', String(s12.videoTracks.numTracks));
ok(s12.videoTracks[0].clips.numItems === 1 && s12.videoTracks[0].clips[0].name === 'bgs' && Number(s12.videoTracks[0].clips[0].end.ticks) === second(10), 'video bed intact \u2014 nothing clobbered');
ok(s12.audioTracks[0].clips.numItems === 1 && s12.audioTracks[0].clips[0].name === 'voice' && Number(s12.audioTracks[0].clips[0].end.ticks) === second(4), 'audio clip replaced in place');

console.log('existing bin and name collision:');
var shotE = makeFootage('shotE');
var cE = makeClip({ name: 'shotE', pi: shotE, type: 'video', start: 0, end: second(5), selected: true });
var s7 = makeSequence('Temp 1', [[cE], [], []], [[], [], []]);
var preBin = makeBin('Smart Nest');
var preNestItem = makeProjectItem('shotE', { isSeq: true });
preBin.children.push(preNestItem);
preNestItem.__parent = preBin;
var proj7 = makeProject('Temp 1', [shotE, preBin], [s7]);
proj7.activeSequence = s7;
attachProject(s7, proj7);
var r7 = run(proj7);
var bin7 = findBin(proj7.rootItem, 'Smart Nest');
ok(r7 && r7.ok === true && bin7.children.length === 2 && bin7.children.map(function (c) { return c.name; }).indexOf('shotE 2') >= 0, 'existing bin reused, name suffixed', JSON.stringify(bin7.children.map(function (c) { return c.name; })));

console.log('in/out restore:');
var shotR = makeFootage('shotR');
var cR = makeClip({ name: 'shotR', pi: shotR, type: 'video', start: 0, end: second(5), selected: true });
var s8 = makeSequence('Temp 1', [[cR], [], []], [[], [], []]);
s8.__in = second(2);
s8.__out = second(8);
var proj8 = makeProject('Temp 1', [shotR], [s8]);
proj8.activeSequence = s8;
attachProject(s8, proj8);
run(proj8);
ok(s8.__in === second(2) && s8.__out === second(8), 'pre-set in/out restored exactly', String(s8.__in) + '/' + String(s8.__out));

console.log('unlinked same-source pair (heuristic fallback):');
var piH = makeFootage('hybrid');
var hV = makeClip({ name: 'hybrid', pi: piH, type: 'video', start: 0, end: second(4), selected: true });
var hA = makeClip({ name: 'hybrid', pi: piH, type: 'audio', start: 0, end: second(4), selected: true });
var s9 = makeSequence('Temp 1', [[hV], [], []], [[hA], [], []]);
var proj9 = makeProject('Temp 1', [piH], [s9]);
proj9.activeSequence = s9;
attachProject(s9, proj9);
var r9 = run(proj9);
ok(r9 && r9.ok === true && r9.counts.nests === 1, 'same-source same-bounds pair \u2192 one nest via the fallback', JSON.stringify(r9));
var s9b = makeSequence('Temp 1', [[
  makeClip({ name: 'hy', pi: makeFootage('hy'), type: 'video', start: 0, end: second(4), selected: true, throwLinked: true })
]], [[], [], []]);
var proj9b = makeProject('Temp 1', [], [s9b]);
proj9b.activeSequence = s9b;
attachProject(s9b, proj9b);
var r9b = run(proj9b);
ok(r9b && r9b.ok === true && r9b.counts.nests === 1, 'getLinkedItems throwing does not break the run', JSON.stringify(r9b));

console.log('foreign clip in a linked pair range \u2192 skip:');
var piF1 = makeFootage('fv');
var cFV = makeClip({ name: 'fv', pi: piF1, type: 'video', start: second(5), end: second(10), selected: true });
var cFA = makeClip({ name: 'fv', pi: piF1, type: 'audio', start: second(6), end: second(8), selected: true });
cFV.linked = [cFA];
cFA.linked = [cFV];
var piF2 = makeFootage('fx');
var cFX = makeClip({ name: 'fx', pi: piF2, type: 'audio', start: second(5), end: second(6), selected: false });
var s10 = makeSequence('Temp 1', [[cFV], [], []], [[cFA, cFX], [], []]);
var proj10 = makeProject('Temp 1', [piF1, piF2], [s10]);
proj10.activeSequence = s10;
attachProject(s10, proj10);
var r10 = run(proj10);
ok(r10 && r10.ok === false && r10.counts.skipped === 1 && /foreign clips overlap/.test(r10.message), 'foreign overlap \u2192 honest skip', JSON.stringify(r10));
ok(s10.videoTracks[0].clips[0] === cFV, 'timeline untouched by the skip');

console.log('half-frame cleanup:');
/* 60 fps: a frame is ~16.7 ms, the old fixed 20 ms SN_START_TOL covered it.
   A same-named flash frame ending exactly at the placement point starts one
   frame before sT and makes the track "free" for the auto item — the
   auto-item cleanup (and the placement verification, the same tolerance)
   must not reach it. Both usages read the one computed SN_START_TOL. */
var shotTol = makeFootage('tol');
var tolS = second(1);
var tolFps = Math.round(TPS / 60);
var tolV = makeClip({ name: 'tol', pi: shotTol, type: 'video', start: tolS, end: tolS + second(5), selected: true });
var tolA = makeClip({ name: 'tol', pi: shotTol, type: 'audio', start: tolS, end: tolS + second(5), selected: false });
tolV.linked = [tolA];
tolA.linked = [tolV];
var tolFlash = makeClip({ name: 'tol', pi: shotTol, type: 'audio', start: tolS - tolFps, end: tolS, selected: false });
var sTol = makeSequence('Temp 1', [[tolV], [], []], [[tolFlash], [tolA], []], tolFps);
var projTol = makeProject('Temp 1', [shotTol], [sTol]);
projTol.activeSequence = sTol;
attachProject(sTol, projTol);
var rTol = run(projTol);
ok(rTol && rTol.ok === true && rTol.counts.nests === 1, 'the nest is created on the 60 fps timeline', JSON.stringify(rTol));
ok(sTol.audioTracks[0].clips.numItems === 1 && sTol.audioTracks[0].clips[0] === tolFlash, 'the flash frame one tick-window away is NOT deleted by the auto-item cleanup', String(sTol.audioTracks[0].clips.numItems));
ok(sTol.audioTracks[1].clips.numItems === 1 && sTol.audioTracks[1].clips[0] === tolA, 'the unselected linked half survives');

console.log('gutted nest \u2192 placement refused:');
/* a keep-match miss gutted the nest silently and the source was overwritten
   with it (the audit's data-loss path) — now the count gate refuses */
var shotG = makeFootage('shotG');
var cG = makeClip({ name: 'shotG', pi: shotG, type: 'video', start: second(5), end: second(10), selected: true });
var sG = makeSequence('Temp 1', [[cG], [], []], [[]]);
var projG = makeProject('Temp 1', [shotG], [sG]);
projG.activeSequence = sG;
attachProject(sG, projG);
var origCSG = sG.createSubsequence;
sG.createSubsequence = function (ignore) {
  var nest = origCSG(ignore);
  /* simulate the miss: the member's copy is gone from the fresh nest */
  while (nest.videoTracks[0].clips.numItems > 0) nest.videoTracks[0].clips.splice(0, 1);
  return nest;
};
var rG = run(projG);
ok(rG && rG.ok === false && /kept 0 of 1 clip/.test(rG.message), 'a gutted nest refuses the placement', JSON.stringify(rG));
ok(sG.videoTracks[0].clips.numItems === 1 && sG.videoTracks[0].clips[0] === cG, 'the source clip is intact');
var binG = findBin(projG.rootItem, 'Smart Nest');
ok(binG && binG.children.length === 0, 'no nest landed in the bin');

console.log('scratch removal failure aborts the run:');
/* the surviving extra track would shift every later plan's track indices
   (addTracks inserts at index 0) — the run must stop, not continue blind */
var shotA1 = makeFootage('shotA1');
var shotA2 = makeFootage('shotA2');
var musicA = makeFootage('music');
var cA1 = makeClip({ name: 'shotA1', pi: shotA1, type: 'video', start: second(5), end: second(10), selected: true });
var cA2 = makeClip({ name: 'shotA2', pi: shotA2, type: 'video', start: second(20), end: second(25), selected: true });
var cMusicA = makeClip({ name: 'music', pi: musicA, type: 'audio', start: 0, end: second(40), selected: false });
var sAb = makeSequence('Temp 1', [[cA1, cA2], [], []], [[cMusicA]]);
var projAb = makeProject('Temp 1', [shotA1, shotA2, musicA], [sAb]);
projAb.activeSequence = sAb;
attachProject(sAb, projAb);
var origRemoveAb = sAb.removeAudioTrack;
var removeCallsAb = 0;
sAb.removeAudioTrack = function (idx) {
  removeCallsAb += 1;
  if (removeCallsAb === 1) return; /* the first scratch removal silently fails */
  return origRemoveAb(idx);
};
var rAb = run(projAb);
ok(rAb && rAb.counts.nests === 1, 'the first group succeeded before the abort', JSON.stringify(rAb));
ok(rAb && rAb.counts.errors >= 1 && /was not removed/.test(rAb.message), 'the failed scratch removal is reported', rAb.message);
var binAb = findBin(projAb.rootItem, 'Smart Nest');
ok(binAb && binAb.children.length === 1 && binAb.children[0].name === 'shotA1', 'the second group did not run after the scratch failure');

console.log('in/out of exactly 0 is real (not unset):');
var shotZ = makeFootage('shotZ');
var cZ = makeClip({ name: 'shotZ', pi: shotZ, type: 'video', start: 0, end: second(5), selected: true });
var sZ = makeSequence('Temp 1', [[cZ], [], []], [[], [], []]);
sZ.__in = 0; /* a genuine in-point at 0 — the old tIn > 0 check cleared it */
sZ.__out = second(3);
var projZ = makeProject('Temp 1', [shotZ], [sZ]);
projZ.activeSequence = sZ;
attachProject(sZ, projZ);
run(projZ);
ok(sZ.__in === 0 && sZ.__out === second(3), 'a zero in-point is restored, not cleared', String(sZ.__in) + '/' + String(sZ.__out));

/* ---------- summary ---------- */

lib.finish();
