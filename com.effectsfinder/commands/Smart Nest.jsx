// Smart Nest — nest every selected timeline clip into its own nested sequence named after that clip; all created nests are collected into the "Smart Nest" bin at the project root.
/*
 * Built-in EffectsFinder command. Like Clip > Nest, but per clip: every
 * selected clip becomes its own nested sequence, the nest is named after
 * the clip, and all nests are moved into the "Smart Nest" bin at the
 * project root. Linked audio+video selected together go into one nest;
 * when only one half of a linked pair is selected, just that half is
 * nested and the other half stays on the timeline untouched.
 *
 * The recipe was probed live on Premiere 26.2.2 through the bridge mailbox:
 *  - Sequence.createSubsequence(true) builds the nest from the SEQUENCE
 *    IN/OUT range on all tracks (the selection is ignored), so the in/out
 *    is set to the clip's range per group and restored afterwards;
 *  - the nest lands in the project root as "<seq>_Sub_NN", mirrors the
 *    track structure, and its clips keep source in/out, trims and effects;
 *  - foreign clips that fall into the range are removed inside the nest
 *    with trackItem.remove(false, false) — a non-ripple delete;
 *  - empty tracks are dropped with QE removeEmptyAudioTracks /
 *    removeEmptyVideoTracks; QE sees a sequence only while it is
 *    proj.activeSequence, and that property is assignable both ways;
 *  - Premiere keeps at least one audio and one video track, so placing a
 *    sequence always auto-places one item of the other media type; the
 *    full 4-arg overwriteClip(projectItem, time, vTrack, aTrack) sends it
 *    to an explicit track — the command aims it at a track that is empty
 *    in the clip's range and deletes the auto item right after, so nothing
 *    outside the selection is ever overwritten (a music bed survives);
 *  - the auto item is cleaned from the ONE explicit track it was aimed at
 *    only: the unselected half of a linked pair keeps the clip's name AND
 *    start, so a whole-media-type scan would delete it instead (found and
 *    fixed live: nesting just the video half wiped its linked audio);
 *  - when every track of the other media type is busy in the clip's range,
 *    a fresh scratch track is added for the auto item (QE addTracks — live-
 *    probed signature (videoCount, audioCount); it INSERTS AT INDEX 0,
 *    shifting the existing tracks down, so the new track is identified by
 *    diffing per-track clip signatures, never by position) and removed
 *    again right after the placement, so no pre-existing track is
 *    ever overwritten and the track count is restored; a clip is skipped
 *    with an honest message only when a foreign clip overlaps the range of
 *    a linked pair's own tracks, or when the scratch track cannot be added;
 *  - the nest is renamed to the clip's name BEFORE the placement (a later
 *    sequence rename does not propagate to already-placed timeline
 *    instances — probed live), so the timeline clip shows the clip's name;
 *    then projectItem.moveBin(bin) — the only move API on 26.x (no
 *    move()/moveToBin(), verified via reflect.methods).
 *
 * Known limits: one run = several undo steps (no beginTransaction on
 * 26.2.2); each nest keeps one empty track of the other media type
 * (Premiere minimum); a scratch track added for a fully busy range is
 * removed again — the undo stack therefore contains its add/remove pair.
 *
 * Guards added after the 2026-11-12 command audit: before the placement
 * the stripped nest must hold exactly the group's own copies (a keep-match
 * miss used to gut the nest silently and overwrite the source with it);
 * the nest keep-match works in a half-frame window with a name check (the
 * old 1000-tick window could doom a sub-frame-snapped copy); a scratch
 * track that cannot be added-and-removed cleanly aborts the run (it would
 * shift every later plan's track indices — addTracks inserts at index 0);
 * an unset sequence in/out is detected by the probed -400000 s sentinel,
 * so a genuine in-point of exactly 0 survives the restore.
 */

var SN_BIN_NAME = 'Smart Nest';
var SN_TPS = 254016000000; /* ticks per second */
var SN_UNSET = -400000; /* seconds; getInPointAsTime() reads -400000 s when the sequence in/out is unset */
/* SN_START_TOL is computed from the active sequence below (under half a
   frame, the EF_qeClipAt rule) — a fixed 0.02 s covered a whole frame at
   ≥50 fps and let a flash-frame neighbour match/delete instead of the
   placed item. */

var snErrors = [];
var snMade = [];
var snSkipped = [];

function snErr(text) { snErrors.push(String(text)); }

function snTicks(time) {
  try { return Number(time.ticks); } catch (eT) { return NaN; }
}

/* ---------- guards ---------- */

if (typeof app === 'undefined' || !app.project) {
  return { ok: false, message: 'Smart Nest: no project open.' };
}
var snProj = app.project;
var snSeq = snProj.activeSequence;
if (!snSeq) {
  return { ok: false, message: 'Smart Nest: no active sequence.' };
}
var snSeqName = String(snSeq.name);
var SN_START_TOL = EF_frameSeconds(snSeq) / 2; /* seconds; placed-item match tolerance */
var SN_KEPT_TOL = SN_START_TOL * SN_TPS; /* ticks; the same half-frame window for the nest keep-match */

var snSel = [];
try {
  snSel = EF_selectedClips(snSeq) || [];
} catch (eSel) {
  return { ok: false, message: 'Smart Nest: cannot read the selection (' + eSel + ').' };
}
if (!snSel.length) {
  return { ok: false, message: 'Smart Nest: no clips selected on the timeline.' };
}

/* ---------- bin: get-or-create "Smart Nest" at the project root ---------- */
/* Bin type constant: ProjectItemType.BIN === 2 (as in Smart Bins.jsx). */

function snIsBin(item) {
  try { return item && item.type === 2; } catch (eBT) { return false; }
}

function snEnsureBin(parent, binName) {
  var kids = parent.children;
  var n = 0;
  try { n = Number(kids.numItems); } catch (eN) { return null; }
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    if (snIsBin(ch) && String(ch.name) === binName) return ch;
  }
  try { parent.createBin(binName); } catch (eC) { return null; }
  for (var j = 0; j < Number(kids.numItems); j++) {
    var ch2 = kids[j];
    if (snIsBin(ch2) && String(ch2.name) === binName) return ch2;
  }
  return null;
}

var snBin = snEnsureBin(snProj.rootItem, SN_BIN_NAME);
if (!snBin) {
  return { ok: false, message: 'Smart Nest: cannot create the "' + SN_BIN_NAME + '" bin.' };
}

/* ---------- group the selection: linked AV halves merge only when BOTH
   halves are in the selection; a lone selected half nests alone and its
   linked counterpart stays on the timeline untouched ---------- */

function snItemKey(type, trackIdx, sTicks, eTicks, piId) {
  return type + '|' + trackIdx + '|' + sTicks + '|' + eTicks + '|' + piId;
}

var snItems = [];
var snByKey = {};
for (var si = 0; si < snSel.length; si++) {
  var sc = snSel[si];
  try {
    var piId = '';
    try { piId = String(sc.clip.projectItem.nodeId); } catch (ePI) { piId = ''; }
    var sT = snTicks(sc.clip.start);
    var eT = snTicks(sc.clip.end);
    if (isNaN(sT) || isNaN(eT)) {
      snSkipped.push(String(sc.clip.name) + ': unreadable clip bounds');
      continue;
    }
    var it = {
      clip: sc.clip,
      type: sc.trackType,
      track: sc.trackIndex,
      s: sT,
      e: eT,
      pi: piId,
      key: snItemKey(sc.trackType, sc.trackIndex, sT, eT, piId),
      name: String(sc.clip.name)
    };
    if (!snByKey[it.key]) snByKey[it.key] = [];
    snByKey[it.key].push(it);
    snItems.push(it);
  } catch (eIt) {
    snErr('selection item: ' + eIt);
  }
}
if (!snItems.length) {
  return { ok: false, message: 'Smart Nest: no readable clips in the selection.' };
}

snItems.sort(function (a, b) { return a.s - b.s; });

var snProcessed = {};
var snGroups = [];
for (var gi = 0; gi < snItems.length; gi++) {
  var lead = snItems[gi];
  if (snProcessed[lead.key]) continue;
  var members = [lead];
  snProcessed[lead.key] = true;
  var li = null;
  try { li = lead.clip.getLinkedItems(); } catch (eLK) { li = null; }
  if (li && li.length) {
    for (var lj = 0; lj < li.length; lj++) {
      try {
        var lm = String(li[lj].mediaType);
        var ltype = (lm === 'Video') ? 'video' : 'audio';
        var ltrack = -1;
        try { ltrack = Number(li[lj].parentTrackIndex); } catch (ePT) { ltrack = -1; }
        var lpi = '';
        try { lpi = String(li[lj].projectItem.nodeId); } catch (eLP) { lpi = ''; }
        var lkey = snItemKey(ltype, ltrack, snTicks(li[lj].start), snTicks(li[lj].end), lpi);
        if (snByKey[lkey] && !snProcessed[lkey]) {
          members.push(snByKey[lkey][0]);
          snProcessed[lkey] = true;
        }
      } catch (eL2) { /* skip a broken linked item */ }
    }
  }
  if (members.length === 1 && lead.pi) {
    /* getLinkedItems unavailable or silent — fall back to the same-source
       same-bounds counterpart on the other media type */
    for (var hj = 0; hj < snItems.length; hj++) {
      var cand = snItems[hj];
      if (snProcessed[cand.key]) continue;
      if (cand.type === lead.type || cand.pi !== lead.pi) continue;
      if (cand.s !== lead.s || cand.e !== lead.e) continue;
      members.push(cand);
      snProcessed[cand.key] = true;
      break;
    }
  }
  snGroups.push(members);
}

var snPlans = [];
for (var pg = 0; pg < snGroups.length; pg++) {
  var gmembers = snGroups[pg];
  var plan = { vTrack: -1, aTrack: -1, sT: Infinity, eT: -Infinity, name: '', members: gmembers };
  for (var pm = 0; pm < gmembers.length; pm++) {
    var m = gmembers[pm];
    if (m.type === 'video' && plan.vTrack < 0) { plan.vTrack = m.track; plan.name = m.name; }
    if (m.type === 'audio' && plan.aTrack < 0) plan.aTrack = m.track;
    if (m.s < plan.sT) plan.sT = m.s;
    if (m.e > plan.eT) plan.eT = m.e;
  }
  if (!plan.name) plan.name = gmembers[0].name;
  snPlans.push(plan);
}
snPlans.sort(function (a, b) { return a.sT - b.sT; });

/* ---------- timeline helpers ---------- */

/* True when any clip on the track overlaps the tick range. */
function snTrackBusyInRange(type, idx, sTicks, eTicks) {
  var tracks = type === 'video' ? snSeq.videoTracks : snSeq.audioTracks;
  var nT = 0;
  try { nT = Number(tracks.numTracks); } catch (eT) { return true; }
  if (idx < 0 || idx >= nT) return true; /* treat an impossible track as busy */
  var clips = tracks[idx].clips;
  var n = 0;
  try { n = Number(clips.numItems); } catch (eC) { return true; }
  for (var c = 0; c < n; c++) {
    var cl = null;
    try { cl = clips[c]; } catch (eC2) { continue; }
    if (!cl) continue;
    var cs = snTicks(cl.start);
    var ce = snTicks(cl.end);
    if (isNaN(cs) || isNaN(ce)) continue;
    if (cs < eTicks && ce > sTicks) return true;
  }
  return false;
}

/* True when a clip that is not part of the group overlaps the union range
   on the group's own track (linked pairs with independently trimmed halves
   must not clobber their neighbours). */
function snForeignOnTrack(type, idx, sTicks, eTicks, plan) {
  var tracks = type === 'video' ? snSeq.videoTracks : snSeq.audioTracks;
  var nT = 0;
  try { nT = Number(tracks.numTracks); } catch (eT) { return true; }
  if (idx < 0 || idx >= nT) return true;
  var clips = tracks[idx].clips;
  var n = 0;
  try { n = Number(clips.numItems); } catch (eC) { return true; }
  for (var c = 0; c < n; c++) {
    var cl = null;
    try { cl = clips[c]; } catch (eC2) { continue; }
    if (!cl) continue;
    var cs = snTicks(cl.start);
    var ce = snTicks(cl.end);
    if (isNaN(cs) || isNaN(ce)) continue;
    if (!(cs < eTicks && ce > sTicks)) continue;
    var own = false;
    for (var m = 0; m < plan.members.length; m++) {
      var mm = plan.members[m];
      if (mm.type === type && mm.track === idx && mm.s === cs && mm.e === ce) { own = true; break; }
    }
    if (!own) return true;
  }
  return false;
}

/* A free track of the given type in the range, lowest index first; -1 = none. */
function snFreeTrack(type, sTicks, eTicks) {
  var tracks = type === 'video' ? snSeq.videoTracks : snSeq.audioTracks;
  var nT = 0;
  try { nT = Number(tracks.numTracks); } catch (eT) { return -1; }
  for (var t = 0; t < nT; t++) {
    if (!snTrackBusyInRange(type, t, sTicks, eTicks)) return t;
  }
  return -1;
}

/* Remove every item on the nest's tracks except the group's own copies.
   The nest mirrors the source track order before the empty-track surgery,
   so the group's copies sit on its own track indices at range-relative
   positions. A keep index of -1 (the group has no track of that media
   type — e.g. the unselected half of a linked pair, whose copy still comes
   into the nest with the range but must not stay there) dooms every copy
   on that media type. Items are collected first and removed by reference
   (removal shifts the collection). */
function snStripNest(nest, vKeep, aKeep, plan) {
  var lists = [
    { list: nest.videoTracks, keep: vKeep, type: 'video' },
    { list: nest.audioTracks, keep: aKeep, type: 'audio' }
  ];
  for (var g = 0; g < lists.length; g++) {
    var tracks = lists[g].list;
    var nT = 0;
    try { nT = Number(tracks.numTracks); } catch (eT) { continue; }
    for (var t = 0; t < nT; t++) {
      var clips = null;
      var n = 0;
      try { clips = tracks[t].clips; n = Number(clips.numItems); } catch (eC) { continue; }
      var doomed = [];
      for (var c = 0; c < n; c++) {
        var item = null;
        try { item = clips[c]; } catch (eI) { continue; }
        if (!item) continue;
        var keep = false;
        if (t === lists[g].keep) {
          /* the group's own copy: the member's name, its range-relative
             start and its span. The window is the half-frame SN_KEPT_TOL —
             a fresh subsequence can snap sub-frame in-points past the old
             1000-tick (sub-microsecond) window, which silently doomed a
             member's copy. A wider window cannot cross-match: clips on one
             track are disjoint, and the member's name must match too. */
          var st = snTicks(item.start);
          var en = snTicks(item.end);
          var iname = '';
          try { iname = String(item.name); } catch (eIN) { iname = ''; }
          if (!isNaN(st) && !isNaN(en)) {
            for (var m = 0; m < plan.members.length; m++) {
              var mm = plan.members[m];
              if (mm.type !== lists[g].type || mm.track !== t) continue;
              if (iname !== mm.name) continue;
              if (Math.abs(st - (mm.s - plan.sT)) < SN_KEPT_TOL && Math.abs(en - st - (mm.e - mm.s)) < SN_KEPT_TOL) { keep = true; break; }
            }
          }
        }
        if (!keep) doomed.push(item);
      }
      for (var d = 0; d < doomed.length; d++) {
        try { doomed[d].remove(false, false); } catch (eR) { snErr('nest strip (' + lists[g].type + t + '): ' + eR); }
      }
    }
  }
}

/* Drop the empty tracks of the nest via QE. QE only sees a sequence while
   it is proj.activeSequence (probed), hence the activeSequence round-trip
   per group — restructure this only after qe.project.getSequenceAt proves
   non-active sequences are QE-addressable together with
   removeEmpty*Tracks (open probe). Returns false when the surgery did not
   run — the caller records it (a silent skip left nests with their spare
   tracks and no trace). At least one audio and one video track always
   survive (Premiere minimum). */
function snStripEmptyTracks(nest) {
  var preName = '';
  try { preName = String(nest.name); } catch (ePN) { return false; }
  var switched = false;
  try { snProj.activeSequence = nest; switched = true; } catch (eSW) { return false; }
  var done = false;
  if (switched) {
    try {
      app.enableQE();
      var q = qe.project.getActiveSequence();
      if (q && String(q.name) === preName) {
        try { q.removeEmptyAudioTracks(); } catch (eRA) { snErr('removeEmptyAudioTracks: ' + eRA); }
        try { q.removeEmptyVideoTracks(); } catch (eRV) { snErr('removeEmptyVideoTracks: ' + eRV); }
        done = true;
      }
    } catch (eQE) { snErr('nest surgery: ' + eQE); }
  }
  try { snProj.activeSequence = snSeq; } catch (eSB) { snErr('cannot switch back to "' + snSeqName + '"'); }
  if (String(snProj.activeSequence.name) !== snSeqName) {
    snErr('active sequence is no longer "' + snSeqName + '" — aborting');
    throw new Error('SN_ACTIVE_LOST');
  }
  return done;
}

/* After the placement: delete the auto-placed item of the other media type.
   Only the ONE explicit track the auto item was aimed at is scanned — the
   unselected half of a linked pair keeps the clip's name AND start, so a
   whole-media-type scan would delete it instead of the auto item. */
function snCleanupAuto(preName, startSec, vIdx, aIdx, keepV, keepA) {
  var lists = [
    { tracks: snSeq.videoTracks, idx: keepV ? -1 : vIdx },
    { tracks: snSeq.audioTracks, idx: keepA ? -1 : aIdx }
  ];
  for (var g = 0; g < lists.length; g++) {
    var tIdx = lists[g].idx;
    if (tIdx < 0) continue; /* the group's own target — the nest item stays */
    var nT = 0;
    try { nT = Number(lists[g].tracks.numTracks); } catch (eT) { continue; }
    if (tIdx >= nT) continue;
    var clips = lists[g].tracks[tIdx].clips;
    var n = 0;
    try { n = Number(clips.numItems); } catch (eC) { continue; }
    var doomed = [];
    for (var c = 0; c < n; c++) {
      var item = null;
      try { item = clips[c]; } catch (eI) { continue; }
      if (!item) continue;
      var okName = false;
      var okPos = false;
      try { okName = String(item.name) === preName; } catch (eN) { okName = false; }
      try { okPos = Math.abs(Number(item.start.seconds) - startSec) < SN_START_TOL; } catch (eP) { okPos = false; }
      if (okName && okPos) doomed.push(item);
    }
    for (var d = 0; d < doomed.length; d++) {
      try { doomed[d].remove(false, false); } catch (eR) { snErr('auto item cleanup: ' + eR); }
    }
  }
}

/* The nest name must be unique inside the "Smart Nest" bin. */
function snUniqueName(base) {
  var used = {};
  try {
    var ch = snBin.children;
    var n = Number(ch.numItems);
    for (var i = 0; i < n; i++) {
      try { used[String(ch[i].name)] = true; } catch (eU) { /* unreadable name */ }
    }
  } catch (eC) { /* unreadable bin */ }
  for (var j = 0; j < snMade.length; j++) used[snMade[j]] = true;
  if (!used[base]) return base;
  var k = 2;
  while (used[base + ' ' + k]) k++;
  return base + ' ' + k;
}

/* total clip count over all of the nest's tracks */
function snNestClipCount(nest) {
  var total = 0;
  var lists = [{ l: nest.videoTracks }, { l: nest.audioTracks }];
  for (var g = 0; g < lists.length; g++) {
    var nT = 0;
    try { nT = Number(lists[g].l.numTracks); } catch (eT) { continue; }
    for (var t = 0; t < nT; t++) {
      var n = 0;
      try { n = Number(lists[g].l[t].clips.numItems); } catch (eC) { continue; }
      total += n;
    }
  }
  return total;
}

/* how many copies snStripNest is supposed to keep: one per selected half
   whose media type has a keep track (the nest mirrors the source track
   order before the surgery, so each member's copy sits on its own track) */
function snExpectedKept(plan) {
  var cnt = 0;
  for (var m = 0; m < plan.members.length; m++) {
    var hasKeep = plan.members[m].type === 'video' ? plan.vTrack >= 0 : plan.aTrack >= 0;
    if (hasKeep) cnt++;
  }
  return cnt;
}

/* ---------- save the sequence in/out (unset = sentinel) ---------- */

var snIn0 = null;
var snOut0 = null;
/* unset is the probed -400000 s sentinel, detected via .seconds (exact in
   float); `tIn > 0` treated a genuine in-point of exactly 0 as unset and
   cleared it on restore */
try {
  var tInTime = snSeq.getInPointAsTime();
  var tInS = NaN, tIn = NaN;
  try { tInS = Number(tInTime.seconds); } catch (eI0s) { tInS = NaN; }
  tIn = snTicks(tInTime);
  if (!isNaN(tInS) && tInS !== SN_UNSET && !isNaN(tIn)) snIn0 = tIn;
} catch (eI0) { snIn0 = null; }
try {
  var tOutTime = snSeq.getOutPointAsTime();
  var tOutS = NaN, tOut = NaN;
  try { tOutS = Number(tOutTime.seconds); } catch (eO0s) { tOutS = NaN; }
  tOut = snTicks(tOutTime);
  if (!isNaN(tOutS) && tOutS !== SN_UNSET && !isNaN(tOut)) snOut0 = tOut;
} catch (eO0) { snOut0 = null; }

function snRestoreInOut() {
  try { snSeq.setInPoint(snIn0 === null ? SN_UNSET : snIn0 / SN_TPS); } catch (eRI) { snErr('in/out restore: ' + eRI); }
  try { snSeq.setOutPoint(snOut0 === null ? SN_UNSET : snOut0 / SN_TPS); } catch (eRO) { snErr('in/out restore: ' + eRO); }
}

/* ---------- scratch tracks ---------- */

/* When every track of the other media type is busy in the clip's range, a
   fresh scratch track takes the auto item: QE addTracks(videoCount,
   audioCount) adds one (live-probed signature) and the track is removed
   again after the placement, so no pre-existing track is ever touched and
   the track count is restored. addTracks INSERTS THE NEW TRACK AT INDEX 0
   (live-probed: the existing tracks shift down), so the new track is found
   by diffing the per-track clip signatures — never by position. */

function snTrackSignature(type, idx) {
  var tracks = type === 'video' ? snSeq.videoTracks : snSeq.audioTracks;
  var parts = [];
  try {
    var clips = tracks[idx].clips;
    var n = Number(clips.numItems);
    for (var c = 0; c < n; c++) {
      var cl = clips[c];
      parts.push(String(cl.name) + '|' + snTicks(cl.start) + '|' + snTicks(cl.end));
    }
  } catch (eS) {
    parts.push('UNREADABLE');
  }
  return parts.join(';');
}

function snHasOwn(obj, key) {
  try { return Object.prototype.hasOwnProperty.call(obj, key); } catch (eH) { return false; }
}

function snAddScratchTrack(type) {
  var tracks = type === 'video' ? snSeq.videoTracks : snSeq.audioTracks;
  var before = {};
  var nT0 = 0;
  try { nT0 = Number(tracks.numTracks); } catch (eC) { return -1; }
  for (var t0 = 0; t0 < nT0; t0++) before[snTrackSignature(type, t0)] = true;
  try {
    app.enableQE();
    var q = qe.project.getActiveSequence();
    if (!q || String(q.name) !== snSeqName) return -1;
    q.addTracks(type === 'video' ? 1 : 0, type === 'audio' ? 1 : 0);
  } catch (eAT) {
    snErr('addTracks: ' + eAT);
    return -1;
  }
  var nT1 = 0;
  try { nT1 = Number(tracks.numTracks); } catch (eC2) { return -1; }
  if (nT1 !== nT0 + 1) {
    snErr('addTracks: the ' + type + ' track count did not grow by one');
    return -1;
  }
  /* the new track is the one whose clip signature did not exist before;
     refuse when it cannot be identified unambiguously */
  var found = -1;
  var ambiguous = false;
  for (var t1 = 0; t1 < nT1; t1++) {
    var sig = snTrackSignature(type, t1);
    if (!snHasOwn(before, sig)) {
      if (found >= 0) ambiguous = true;
      found = t1;
    }
  }
  if (found < 0 || ambiguous) {
    snErr('addTracks: cannot identify the added ' + type + ' track');
    /* probed: addTracks INSERTS AT INDEX 0 — try to take the just-added
       track back out before giving up (it must be empty and absent from
       the pre-add signatures). When that is not certain the run aborts:
       the surviving extra track shifts every later plan's indices. */
    var recovered = false;
    try {
      var sig0 = snTrackSignature(type, 0);
      var n0 = 0;
      try { n0 = Number(tracks[0].clips.numItems); } catch (eN0) { n0 = -1; }
      if (!snHasOwn(before, sig0) && n0 === 0) {
        app.enableQE();
        var q2 = qe.project.getActiveSequence();
        if (q2 && String(q2.name) === snSeqName) {
          if (type === 'audio') q2.removeAudioTrack(0); else q2.removeVideoTrack(0);
          recovered = Number(tracks.numTracks) === nT0;
        }
      }
    } catch (eRC) { recovered = false; }
    if (!recovered) {
      snErr('addTracks: the added ' + type + ' track could not be removed — aborting');
      snAbort = true;
    }
    return -1;
  }
  return found;
}

/* Remove an empty scratch track. Refuses when the track is not empty
   (removeAudioTrack/removeVideoTrack delete its clips with it) and when it
   is the last track of its kind. Returns false on any failure — the
   caller must then stop the run: the surviving extra track shifts every
   later plan's track indices (addTracks inserts at index 0). */
function snRemoveScratchTrack(type, idx) {
  if (idx < 0) return true;
  var removed = false;
  try {
    var tracks = type === 'video' ? snSeq.videoTracks : snSeq.audioTracks;
    var nT = 0;
    try { nT = Number(tracks.numTracks); } catch (eC) { return false; }
    if (idx >= nT) return false;
    var clips = tracks[idx].clips;
    if (Number(clips.numItems) > 0) {
      snErr('scratch ' + type + ' track ' + idx + ' is not empty — left in place');
      return false;
    }
    if (nT <= 1) {
      snErr('scratch ' + type + ' track ' + idx + ' not removed: last track of its kind');
      return false;
    }
    app.enableQE();
    var q = qe.project.getActiveSequence();
    if (!q || String(q.name) !== snSeqName) {
      snErr('scratch track not removed: "' + snSeqName + '" is not the active sequence');
      return false;
    }
    if (type === 'audio') q.removeAudioTrack(idx); else q.removeVideoTrack(idx);
    if (Number(tracks.numTracks) !== nT - 1) {
      snErr('scratch ' + type + ' track ' + idx + ' was not removed');
      return false;
    }
    removed = true;
  } catch (eRS) {
    snErr('scratch track removal: ' + (eRS.message || eRS));
    removed = false;
  }
  return removed;
}

/* remove both of a group's scratch tracks; a failure poisons the track
   indices of every later plan, so it stops the run */
function snCleanupScratches(scratchA, scratchV) {
  var okA = snRemoveScratchTrack('audio', scratchA);
  var okV = snRemoveScratchTrack('video', scratchV);
  if (!okA || !okV) snAbort = true;
}

/* ---------- main loop ---------- */

var snAbort = false;
for (var pi2 = 0; pi2 < snPlans.length && !snAbort; pi2++) {
  var plan = snPlans[pi2];
  var scratchV = -1;
  var scratchA = -1;
  try {
    /* the union range of a linked pair must not contain foreign clips on
       the pair's own tracks (they would be overwritten by the placement) —
       checked first, so a skip never leaves a scratch track behind */
    var foreign = false;
    if (plan.vTrack >= 0 && snForeignOnTrack('video', plan.vTrack, plan.sT, plan.eT, plan)) foreign = true;
    if (!foreign && plan.aTrack >= 0 && snForeignOnTrack('audio', plan.aTrack, plan.sT, plan.eT, plan)) foreign = true;
    if (foreign) { snSkipped.push(plan.name + ': foreign clips overlap its range'); continue; }

    /* placement targets: the group's own tracks; otherwise a track that is
       empty in the clip's range takes the auto item of the other media
       type; when every track is busy, a fresh scratch track is added for it
       and removed after the placement */
    var vIdx = -1;
    var aIdx = -1;
    if (plan.vTrack >= 0) vIdx = plan.vTrack; else {
      vIdx = snFreeTrack('video', plan.sT, plan.eT);
      if (vIdx < 0) { vIdx = snAddScratchTrack('video'); if (vIdx >= 0) scratchV = vIdx; }
      if (vIdx < 0) { snSkipped.push(plan.name + ': no video track free and a new one could not be added'); continue; }
    }
    if (plan.aTrack >= 0) aIdx = plan.aTrack; else {
      aIdx = snFreeTrack('audio', plan.sT, plan.eT);
      if (aIdx < 0) { aIdx = snAddScratchTrack('audio'); if (aIdx >= 0) scratchA = aIdx; }
      if (aIdx < 0) { snSkipped.push(plan.name + ': no audio track free and a new one could not be added'); continue; }
    }

    snSeq.setInPoint(plan.sT / SN_TPS);
    snSeq.setOutPoint(plan.eT / SN_TPS);

    var nest = null;
    try { nest = snSeq.createSubsequence(true); } catch (eCS) { nest = null; snErr(plan.name + ': createSubsequence: ' + eCS); }
    if (!nest) { snRestoreInOut(); snCleanupScratches(scratchA, scratchV); snErr(plan.name + ': the nest was not created'); continue; }

    var preName = '';
    try { preName = String(nest.name); } catch (ePN2) { preName = ''; }
    if (!preName) { snRestoreInOut(); snCleanupScratches(scratchA, scratchV); snErr(plan.name + ': the nest has no readable name'); continue; }

    /* rename before the placement: the placed instance keeps the nest's
       name at placement time (a later sequence rename does not propagate
       to already-placed timeline instances — probed live), so the timeline
       clip shows the clip's name right away. Renaming a sequence that
       already has placed instances spawns a same-named copy at the root
       (probed live), which is another reason the rename happens here. The
       name is read back because Premiere silently suffixes it when the
       target name already exists in the container. */
    var finalName = snUniqueName(plan.name);
    var matchName = preName;
    try { nest.name = finalName; } catch (eRN) { snErr(plan.name + ': rename failed: ' + eRN); }
    try { var rbName = String(nest.name); if (rbName) matchName = rbName; } catch (eRB) { /* keep the previous name */ }

    snStripNest(nest, plan.vTrack, plan.aTrack, plan);
    var stripped = false;
    try { stripped = snStripEmptyTracks(nest); } catch (eSL) { snRestoreInOut(); snCleanupScratches(scratchA, scratchV); snAbort = true; break; }
    if (!stripped) {
      snErr(plan.name + ': empty-track surgery did not run — the nest keeps its spare tracks');
    }

    /* the nest must hold exactly the group's own copies before the
       placement: a keep-match miss used to doom a member's copy silently,
       and overwriting the source with a gutted nest would report the data
       loss as success */
    var keptN = snNestClipCount(nest);
    var wantN = snExpectedKept(plan);
    if (keptN !== wantN) {
      snRestoreInOut();
      snCleanupScratches(scratchA, scratchV);
      snErr(plan.name + ': the nest kept ' + keptN + ' of ' + wantN + ' clip(s) — placement refused');
      continue;
    }

    var placed = null;
    try { placed = snSeq.overwriteClip(nest.projectItem, plan.sT / SN_TPS, vIdx, aIdx); } catch (eOV) { placed = null; snErr(plan.name + ': overwriteClip: ' + eOV); }
    if (placed === null || placed === false) { snRestoreInOut(); snCleanupScratches(scratchA, scratchV); snErr(plan.name + ': the nest was not placed on the timeline'); continue; }

    /* verify the group's own targets really received the nest */
    var verified = false;
    try {
      var vlist = plan.vTrack >= 0 ? snSeq.videoTracks : snSeq.audioTracks;
      var tlist = plan.vTrack >= 0 ? vIdx : aIdx;
      var vclips = vlist[tlist].clips;
      var vn = Number(vclips.numItems);
      for (var vc = 0; vc < vn; vc++) {
        var vitem = vclips[vc];
        if (String(vitem.name) === matchName && Math.abs(Number(vitem.start.seconds) - plan.sT / SN_TPS) < SN_START_TOL) { verified = true; break; }
      }
    } catch (eV2) { verified = false; }
    if (!verified) snErr(plan.name + ': placed nest not found on track ' + (plan.vTrack >= 0 ? 'V' + vIdx : 'A' + aIdx));

    /* only the explicit free/scratch track of the other media type is
       cleaned — the unselected linked half shares the nest's name and
       start and must survive */
    snCleanupAuto(matchName, plan.sT / SN_TPS, vIdx, aIdx, plan.vTrack >= 0, plan.aTrack >= 0);

    /* the scratch tracks are empty again after the auto-item cleanup */
    snCleanupScratches(scratchA, scratchV);

    try { nest.projectItem.moveBin(snBin); } catch (eMB) { snErr(matchName + ': moveBin: ' + (eMB.message || eMB)); }
    snMade.push(matchName);
  } catch (eGroup) {
    snRestoreInOut();
    snCleanupScratches(scratchA, scratchV);
    snErr(plan.name + ': ' + (eGroup.message || eGroup));
  }
}

/* ---------- finish ---------- */

snRestoreInOut();
try { snSeq.setSelection([]); } catch (eCl) { /* selection state is cosmetic */ }

var snMessage = 'Smart Nest: ' + snMade.length + ' nest(s) created in "' + SN_BIN_NAME + '".';
if (snSkipped.length) snMessage += ' Skipped: ' + snSkipped.slice(0, 2).join('; ') + (snSkipped.length > 2 ? '...' : '');
if (snErrors.length) snMessage += ' Errors: ' + snErrors.slice(0, 2).join('; ') + (snErrors.length > 2 ? '...' : '');

return {
  ok: snMade.length > 0,
  message: snMessage,
  counts: { nests: snMade.length, skipped: snSkipped.length, errors: snErrors.length }
};
