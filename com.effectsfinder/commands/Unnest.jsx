// Unnest — dissolve every selected nested-sequence clip back into its component clips, in place.
/*
 * Built-in EffectsFinder command (the inverse of Smart Nest). For every
 * selected nested-sequence clip on the timeline the nest's own clips are
 * rebuilt into the parent sequence at the instance's position (nest video
 * track i -> parent vIdx+i, audio j -> aIdx+j, bottom layer stays on the
 * instance's track), and the instance (with its auto-placed audio half) is
 * removed. The nest sequence itself stays in the project.
 *
 * The recipe was probed live on Premiere 26.2.2 through the bridge mailbox
 * (2026-11-09):
 *  - a nest instance declares itself ONLY via projectItem.isSequence()
 *    (a function on 26.2.2); projectItem.type is 1 for sequences too, and
 *    getSequence() does not exist in CEP — the nest Sequence object is
 *    resolved by matching projectItem.nodeId against
 *    app.project.sequences[i].projectItem.nodeId (numSequences is a plain
 *    number property);
 *  - instance inPoint/outPoint are NEST-relative ticks (fresh instance:
 *    0 .. nest duration); the mapping is
 *    target = instStart + (srcStart - instIn);
 *  - the nest duration is the max clip end over its tracks —
 *    seq.end.ticks reads as NaN on 26.2.2;
 *  - writing inPoint/outPoint on a nest instance REFITS the content into
 *    the unchanged span (a silent speed change): duration != out-in is the
 *    retime/reverse discriminator, such instances are skipped;
 *  - rebuild: projectItem.setInPoint(sec, 4) + setOutPoint(sec, 4) then
 *    seq.overwriteClip(pi, targetSec, vTrack, aTrack) — the placed clip
 *    carries the exact source in/out (probed 3601..3603 s -> 2 s span);
 *    a video-only constituent places nothing on the audio track;
 *  - placing a sequence via overwriteClip ALWAYS auto-places an audio half
 *    (even for an empty-audio nest); it is linked (getLinkedItems) and is
 *    removed together with the video instance;
 *  - USER RULE (2026-12-07, live-reported): unnesting never overwrites or
 *    deletes anything foreign — a video-only nest returns video only and
 *    leaves the original audio (which stayed on its track after the half
 *    was nested away) untouched, wherever it sits; an A/V nest returns both
 *    halves onto tracks free in the range. When the instance has no own
 *    half of a kind, the output base is the lowest run of tracks free in
 *    the instance's span (locked tracks skipped); NOTHING FREE IS NOT A
 *    REFUSAL — a track is added for the output (QE addTracks, the Smart
 *    Nest scratch recipe: inserts at index 0, identified by signature
 *    diff). An added track STAYS when it carries real output, and is
 *    removed again when it only hosted the auto half or brought junk. The
 *    instance is refused only when the add itself fails. The old fallback
 *    to track 0 is gone;
 *  - an A/V constituent brings its own sound with itself: the brought half
 *    is the LINKED counterpart of the placed clip, so the cleanup follows
 *    the link from our placed clips (a counterpart that is itself one of
 *    the intentional placements survives). The old name+span sweep killed
 *    the same-name same-span original audio that stayed behind — the live
 *    report behind the rule above;
 *  - the linked counterpart half resolves through getLinkedItems: items
 *    carry mediaType and parentTrackIndex (the Smart Nest grouping recipe);
 *    a UI-nest video-only instance has no half and getLinkedItems may even
 *    throw — the name+span scan stays as the fallback;
 *  - a UI-nest (right-click > Nest) of video-only content is different: the
 *    instance has NO linked audio half (getLinkedItems may even throw) while
 *    the nest still keeps an empty audio track (the Premiere minimum) —
 *    empty nest tracks are skipped BEFORE the track-base checks (the first
 *    live run refused exactly such an instance);
 *  - when the nest carries no audio content, an A/V constituent (a .mov
 *    with sound) may bring audio the nest never had via overwriteClip —
 *    swept off the audio track it was aimed at (name+span match);
 *  - setInPoint(-1, 4) / setOutPoint(-1, 4) reset the projectItem in/out —
 *    reset after EVERY placement: linked A/V constituents share one pi, a
 *    first-reset-only scheme leaves the second placement's marks on it;
 *  - projectItem.inPoint/.outPoint are NOT readable on 26.2.2 (only
 *    writable), so the original values cannot be restored — the reset is
 *    the (-1, 4) clear;
 *  - trackItem.remove(false, false) is non-ripple; reference equality of
 *    trackItems is unreliable — clips are matched by name+span signatures;
 *  - ES3: `in`/`out` are reserved words — object keys are sIn/sOut.
 *
 * Known limits: timeline effects, keyframes and speed on the nest's content
 * are not transferred (the UXP-only clone path is out of reach from CEP) —
 * per user decision the rebuild is silent about that; independently trimmed
 * picture/sound halves are placed with the shared in/out and are skipped
 * when their windows disagree; one undo step per placement and per removal.
 */

var unPlaced = 0;
var unNests = 0;
var unSkipped = 0;
var unSkipReasons = [];
var unErrors = 0;

function unErr(reason) {
  unSkipped++;
  unSkipReasons.push(reason);
}

/* ---------- guards ---------- */

if (typeof app === 'undefined' || !app.project) {
  return { ok: false, message: 'Unnest: no project open.' };
}
var unSeq = app.project.activeSequence;
if (!unSeq) {
  return { ok: false, message: 'Unnest: no active sequence.' };
}
var unSeqName = '';
try { unSeqName = String(unSeq.name); } catch (eSN) { unSeqName = '?'; }
var unProj = app.project;

var unTPS = 254016000000;
var unTol = 2000; /* ticks: rounding / sliver tolerance */

/* ---------- selection (EF_selectedClips with a manual fallback) ---------- */

var unSel = [];
try {
  if (typeof EF_selectedClips === 'function') {
    unSel = EF_selectedClips(unSeq) || [];
  }
} catch (eSel) { unSel = []; }
if (unSel.length === 0) {
  /* manual scan: per-track per-clip isSelected() (seq.selection READ throws) */
  var unGroups2 = [{ list: unSeq.videoTracks, t: 'video' }, { list: unSeq.audioTracks, t: 'audio' }];
  for (var ug = 0; ug < unGroups2.length; ug++) {
    var unNT = 0;
    try { unNT = Number(unGroups2[ug].list.numTracks); } catch (eNT) { unNT = 0; }
    for (var ut = 0; ut < unNT; ut++) {
      var unTr = null;
      try { unTr = unGroups2[ug].list[ut]; } catch (eTr) { unTr = null; }
      if (!unTr) continue;
      var unN = 0;
      try { unN = Number(unTr.clips.numItems); } catch (eC) { unN = 0; }
      for (var ui = 0; ui < unN; ui++) {
        var unC = null;
        try { unC = unTr.clips[ui]; } catch (eC2) { unC = null; }
        if (!unC) continue;
        var unIsSel = false;
        try { unIsSel = unC.isSelected() === true; } catch (eS) { unIsSel = false; }
        if (unIsSel) unSel.push({ clip: unC, trackIndex: ut, trackType: unGroups2[ug].t });
      }
    }
  }
}
if (unSel.length === 0) {
  return { ok: false, message: 'Unnest: no clips selected on the timeline.' };
}

/* ---------- small helpers ---------- */

function unTicks(t) { try { return Number(t.ticks); } catch (e) { return NaN; } }
function unName(c) { try { return String(c.name); } catch (e) { return ''; } }

/* the instance's own signature: same nest name and same span (reference
   equality of trackItems is unreliable on 26.2.2) */
function unSigName(c) { return unName(c); }
function unIsOurs(c, instName, sT, eT) {
  if (!c) return false;
  if (unSigName(c) !== instName) return false;
  var cs = unTicks(c.start), ce = unTicks(c.end);
  if (isNaN(cs) || isNaN(ce)) return false;
  return Math.abs(cs - sT) <= unTol && Math.abs(ce - eT) <= unTol;
}

function unTrackList(type) { return type === 'audio' ? unSeq.audioTracks : unSeq.videoTracks; }
function unTrackCount(type) {
  try { return Number(unTrackList(type).numTracks); } catch (e) { return 0; }
}
function unClipCount(type, idx) {
  try { return Number(unTrackList(type)[idx].clips.numItems); } catch (e) { return 0; }
}
function unClipAt(type, idx, i) {
  try { return unTrackList(type)[idx].clips[i]; } catch (e) { return null; }
}
function unLocked(type, idx) {
  try { return unTrackList(type)[idx].isLocked() === true; } catch (e) { return false; }
}

/* clear the projectItem in/out — after EVERY placement of it (linked A/V
   constituents share one pi: a first-reset-only scheme leaves the second
   placement's marks on the source) and best-effort on the failure paths
   (setInPoint ran before the failed overwrite). setInPoint(-1, 4) is the
   probed reset. */
function unResetPi(pi2) {
  try { pi2.setInPoint(-1, 4); pi2.setOutPoint(-1, 4); } catch (eRS) { /* best-effort */ }
}

/* first track index holding a clip with this name+span on the given type */
function unFindTrackIdx(type, instName, sT, eT) {
  var nT = unTrackCount(type);
  for (var t = 0; t < nT; t++) {
    var n = unClipCount(type, t);
    for (var i = 0; i < n; i++) {
      var c = unClipAt(type, t, i);
      if (unIsOurs(c, instName, sT, eT)) return t;
    }
  }
  return -1;
}

/* lowest base index such that every base+offset (offsets = the nest's track
   indices that will place something, or [0] for the auto half) exists, is
   unlocked, and has no clip overlapping the range; -1 = none. Used when the
   instance has no own half of the kind: the output must land on tracks
   nothing of ours occupies, so a foreign clip is never overwritten (the
   2026-12-07 rule: unnesting a video-only nest must leave the original
   audio untouched wherever it sits). An unreadable clip counts as busy. */
function unFreeBase(kind, offsets, sT, eT) {
  var nT = unTrackCount(kind);
  var maxOff = 0;
  for (var o = 0; o < offsets.length; o++) {
    if (offsets[o] > maxOff) maxOff = offsets[o];
  }
  for (var base = 0; base + maxOff < nT; base++) {
    var fits = true;
    for (var j = 0; j < offsets.length && fits; j++) {
      var idx = base + offsets[j];
      if (unLocked(kind, idx)) { fits = false; break; }
      var n = unClipCount(kind, idx);
      for (var c = 0; c < n; c++) {
        var cc = unClipAt(kind, idx, c);
        if (!cc) continue;
        var cs = unTicks(cc.start), ce = unTicks(cc.end);
        if (isNaN(cs) || isNaN(ce)) { fits = false; break; }
        if (cs < eT && ce > sT) { fits = false; break; }
      }
    }
    if (fits) return base;
  }
  return -1;
}

/* per-track clip signature (the Smart Nest recipe): the only safe way to
   spot the track QE addTracks just added — it INSERTS AT INDEX 0, shifting
   every existing track, so the new track is found by diffing signatures,
   never by position */
function unHasOwn(obj, key) {
  try { return Object.prototype.hasOwnProperty.call(obj, key); } catch (eH) { return false; }
}

function unTrackSignature(kind, idx) {
  var tracks = unTrackList(kind);
  var parts = [];
  try {
    var clips = tracks[idx].clips;
    var n = Number(clips.numItems);
    for (var c = 0; c < n; c++) {
      var cl = clips[c];
      parts.push(unName(cl) + '|' + unTicks(cl.start) + '|' + unTicks(cl.end));
    }
  } catch (eS) {
    parts.push('UNREADABLE');
  }
  return parts.join(';');
}

/* add a fresh track of the given kind for the output; returns its index in
   the post-insertion track list, or -1. No free track is not a refusal —
   the track is added (user rule 2026-12-07); -1 means the add itself
   failed (QE unavailable, the count did not grow, the new track could not
   be identified — the just-added track is taken back out at index 0 when
   that is certain, it is empty and absent from the pre-add signatures). */
function unAddScratchTrack(kind) {
  var tracks = unTrackList(kind);
  var nT0 = 0;
  try { nT0 = Number(tracks.numTracks); } catch (eC) { return -1; }
  var before = {};
  for (var t0 = 0; t0 < nT0; t0++) before[unTrackSignature(kind, t0)] = true;
  try {
    app.enableQE();
    if (typeof qe === 'undefined') return -1;
    var q = qe.project.getActiveSequence();
    if (!q || String(q.name) !== unSeqName) return -1;
    q.addTracks(kind === 'video' ? 1 : 0, kind === 'audio' ? 1 : 0);
  } catch (eAT) { return -1; }
  var nT1 = 0;
  try { nT1 = Number(tracks.numTracks); } catch (eC2) { return -1; }
  if (nT1 !== nT0 + 1) return -1;
  var found = -1;
  var ambiguous = false;
  for (var t1 = 0; t1 < nT1; t1++) {
    var sig = unTrackSignature(kind, t1);
    if (!unHasOwn(before, sig)) {
      if (found >= 0) ambiguous = true;
      found = t1;
    }
  }
  if (found < 0 || ambiguous) {
    try {
      var sig0 = unTrackSignature(kind, 0);
      var n0 = -1;
      try { n0 = Number(tracks[0].clips.numItems); } catch (eN0) { n0 = -1; }
      if (!unHasOwn(before, sig0) && n0 === 0) {
        app.enableQE();
        if (typeof qe !== 'undefined') {
          var q2 = qe.project.getActiveSequence();
          if (q2 && String(q2.name) === unSeqName) {
            if (kind === 'audio') q2.removeAudioTrack(0); else q2.removeVideoTrack(0);
          }
        }
      }
    } catch (eRC) { /* best-effort recovery */ }
    return -1;
  }
  return found;
}

/* remove a freshly added track. It only ever holds what this instance
   placed (it did not exist before), so emptiness is not required — a
   leftover brought half goes with the track. False = the removal failed
   (the caller reports; the count stays +1, later instances self-heal their
   indices through the name+span fallbacks). */
function unRemoveScratchTrack(kind, idx) {
  if (idx < 0) return true;
  try {
    var tracks = unTrackList(kind);
    var nT = 0;
    try { nT = Number(tracks.numTracks); } catch (eC) { return false; }
    if (idx >= nT) return false;
    app.enableQE();
    if (typeof qe === 'undefined') return false;
    var q = qe.project.getActiveSequence();
    if (!q || String(q.name) !== unSeqName) return false;
    if (kind === 'audio') q.removeAudioTrack(idx); else q.removeVideoTrack(idx);
    return Number(tracks.numTracks) === nT - 1;
  } catch (eRS) { return false; }
}

/* does the ONE given track hold a clip with this name+span */
function unTrackHasOurs(type, idx, instName, sT, eT) {
  var n = unClipCount(type, idx);
  for (var i = 0; i < n; i++) {
    if (unIsOurs(unClipAt(type, idx, i), instName, sT, eT)) return true;
  }
  return false;
}

/* the linked counterpart half of a nest instance: probed getLinkedItems
   (array-like; items carry mediaType and parentTrackIndex — the Smart Nest
   recipe). A UI-nest video-only instance has no half and getLinkedItems may
   even throw. Returns the counterpart's track index, or -1 when there is
   none. The name+span scan stays as the fallback for a throwing or silent
   API; a real links collection without a matching half means there is none. */
function unCounterpartTrackIdx(inst, otherType, instName, instS, instE) {
  var links = null;
  try { links = inst.getLinkedItems(); } catch (eL) { links = null; }
  if (links && links.length) {
    var seenHalf = false;
    var ti = -1;
    for (var i = 0; i < links.length; i++) {
      var lc = null;
      try { lc = links[i]; } catch (eL2) { lc = null; }
      if (!lc) continue;
      var lt = 'video';
      try { lt = String(lc.mediaType) === 'Audio' ? 'audio' : 'video'; } catch (eM) { lt = 'video'; }
      if (lt !== otherType) continue;
      if (!unIsOurs(lc, instName, instS, instE)) continue;
      seenHalf = true;
      try { ti = Number(lc.parentTrackIndex); } catch (ePT) { ti = -1; }
      break;
    }
    if (seenHalf) {
      if (ti >= 0 && ti < unTrackCount(otherType)) return ti;
      return unFindTrackIdx(otherType, instName, instS, instE);
    }
    return -1;
  }
  /* getLinkedItems threw or came back empty — scan by name+span, but only a
     clip linked back to the instance qualifies as the half: a same-name
     same-span survivor (the original audio left on its track after its
     video was nested away) is not the half and must never be swept as one
     (live-reported 2026-12-07). Unverifiable (links throw/empty) = not the
     half; the free-base routing keeps every track safe in that case. */
  var nT = unTrackCount(otherType);
  for (var t = 0; t < nT; t++) {
    var n = unClipCount(otherType, t);
    for (var c = 0; c < n; c++) {
      var cand = unClipAt(otherType, t, c);
      if (!unIsOurs(cand, instName, instS, instE)) continue;
      var bl = null;
      try { bl = cand.getLinkedItems(); } catch (eB) { bl = null; }
      if (!bl || !bl.length) continue;
      var back = false;
      for (var b2 = 0; b2 < bl.length; b2++) {
        var bitem = null;
        try { bitem = bl[b2]; } catch (eB3) { bitem = null; }
        if (!bitem) continue;
        if (unName(bitem) !== instName) continue;
        var bs = unTicks(bitem.start), be = unTicks(bitem.end);
        if (isNaN(bs) || isNaN(be)) continue;
        if (Math.abs(bs - instS) <= unTol && Math.abs(be - instE) <= unTol) { back = true; break; }
      }
      if (!back) continue;
      return t;
    }
  }
  return -1;
}

/* remove nest-named clips on ONE track that overlap ANY of the given ranges.
   Used for the instance halves sweep: on the instance's own tracks the ranges
   are the instance span (a foreign clip cannot overlap the instance on its
   own track), on placement targets the ranges are the PLACED ranges only (a
   same-named foreign clip outside the placed ranges is never touched).
   excludePlaced (the placedSigs list, or null) keeps freshly placed clips
   whose name+span may coincide with the instance's (a nest named after its
   own source) out of the sweep. Backward iteration: removal shifts the
   collection. */
function unSweepTrack(kind, idx, ranges, instName, excludePlaced) {
  var removedN = 0;
  var n = unClipCount(kind, idx);
  var doomed = [];
  for (var i = 0; i < n; i++) {
    var c = unClipAt(kind, idx, i);
    if (!c) continue;
    if (unSigName(c) !== instName) continue;
    var cs = unTicks(c.start), ce = unTicks(c.end);
    if (isNaN(cs) || isNaN(ce)) continue;
    if (unMatchesPlaced(excludePlaced, kind, idx, instName, cs, ce)) continue;
    for (var r = 0; r < ranges.length; r++) {
      if (cs < ranges[r].e && ce > ranges[r].s) { doomed.push(c); break; }
    }
  }
  for (var d = 0; d < doomed.length; d++) {
    try { doomed[d].remove(false, false); removedN++; } catch (eR) { /* verified below */ }
  }
  return removedN;
}

/* true when (kind, idx, name, span) is one of the placements we just made */
function unMatchesPlaced(excludePlaced, kind, idx, name, cs, ce) {
  if (!excludePlaced) return false;
  for (var p = 0; p < excludePlaced.length; p++) {
    var ps = excludePlaced[p];
    if (ps.kind !== kind || ps.idx !== idx || ps.nm !== name) continue;
    if (Math.abs(ps.s - cs) <= unTol && Math.abs(ps.e - ce) <= unTol) return true;
  }
  return false;
}

/* does the clip carry exactly this placed signature (name + span) */
function unMatchesSig(c, sig) {
  if (!c) return false;
  if (unName(c) !== sig.nm) return false;
  var cs = unTicks(c.start), ce = unTicks(c.end);
  if (isNaN(cs) || isNaN(ce)) return false;
  return Math.abs(cs - sig.s) <= unTol && Math.abs(ce - sig.e) <= unTol;
}

/* remove the half an A/V constituent brought with itself: the brought half
   is the LINKED counterpart of the clip we placed — follow the link from
   our own placed clips instead of sweeping by name+span. The old sweep
   killed same-name same-span survivors too: an audio that stayed on its
   track after its video was nested away carries the very same name+span
   and is NOT ours to touch (live-reported 2026-12-07). A counterpart that
   is itself one of the intentional placements (the nest's own content
   placed beside it) survives. */
function unRemoveBroughtHalves(placedSigs2) {
  for (var lf = 0; lf < placedSigs2.length; lf++) {
    var sig = placedSigs2[lf];
    var pc = null;
    var nP = unClipCount(sig.kind, sig.idx);
    for (var pp = 0; pp < nP; pp++) {
      var cand = unClipAt(sig.kind, sig.idx, pp);
      if (unMatchesSig(cand, sig)) { pc = cand; break; }
    }
    if (!pc) continue;
    var links = null;
    try { links = pc.getLinkedItems(); } catch (eL) { links = null; }
    if (!links || !links.length) continue;
    for (var lj = 0; lj < links.length; lj++) {
      var lm = null;
      try { lm = links[lj]; } catch (eL2) { lm = null; }
      if (!lm) continue;
      var lmt = 'video';
      try { lmt = String(lm.mediaType) === 'Audio' ? 'audio' : 'video'; } catch (eM) { lmt = 'video'; }
      var lti = -1;
      try { lti = Number(lm.parentTrackIndex); } catch (ePT) { lti = -1; }
      if (isNaN(lti)) lti = -1;
      var lnm = '';
      try { lnm = String(lm.name); } catch (eLN) { lnm = ''; }
      var ls = NaN, le = NaN;
      try { ls = Number(lm.start.ticks); } catch (eLS) { ls = NaN; }
      try { le = Number(lm.end.ticks); } catch (eLE) { le = NaN; }
      var intentional = false;
      for (var ps = 0; ps < placedSigs2.length; ps++) {
        var psig = placedSigs2[ps];
        if (psig.kind !== lmt || psig.nm !== lnm) continue;
        if (lti >= 0 && psig.idx !== lti) continue;
        if (!isNaN(ls) && !isNaN(le) && (Math.abs(psig.s - ls) > unTol || Math.abs(psig.e - le) > unTol)) continue;
        intentional = true;
        break;
      }
      if (intentional) continue;
      try { lm.remove(false, false); } catch (eRL) { unErrors++; }
    }
  }
}

/* true when a nest-named clip still overlaps the instance span on the
   instance's own tracks (placed clips excluded — see unSweepTrack) */
function unHalvesLeft(instName, instS, instE, instVIdx, instAIdx, excludePlaced) {
  if (instVIdx >= 0 && unSweepTrackCount(instName, instS, instE, 'video', instVIdx, excludePlaced) > 0) return true;
  if (instAIdx >= 0 && unSweepTrackCount(instName, instS, instE, 'audio', instAIdx, excludePlaced) > 0) return true;
  return false;
}

/* count-only variant of the sweep matcher */
function unSweepTrackCount(instName, sT, eT, kind, idx, excludePlaced) {
  var n = unClipCount(kind, idx);
  var cnt = 0;
  for (var i = 0; i < n; i++) {
    var c = unClipAt(kind, idx, i);
    if (!c) continue;
    if (unSigName(c) !== instName) continue;
    var cs = unTicks(c.start), ce = unTicks(c.end);
    if (isNaN(cs) || isNaN(ce)) continue;
    if (unMatchesPlaced(excludePlaced, kind, idx, instName, cs, ce)) continue;
    if (cs < eT && ce > sT) cnt++;
  }
  return cnt;
}

/* ---------- nest resolution ---------- */

/* one-time nodeId -> Sequence map: the per-instance scan used to cost
   O(#sequences) per unnest, and Smart Nest creates one sequence per clip,
   so nests×sequences grows quadratically. No sequence is created or
   removed during the run, so the map stays valid for the whole pass. */
var unSeqByNode = null;
function unSeqMap() {
  if (unSeqByNode) return unSeqByNode;
  unSeqByNode = {};
  try {
    var ss = unProj.sequences;
    var nS = 0;
    try { if (typeof ss.numSequences === 'function') nS = Number(ss.numSequences()); else nS = Number(ss.numSequences); } catch (eNS) { nS = 0; }
    for (var si = 0; si < nS; si++) {
      var s2 = null;
      try { s2 = ss[si]; } catch (eSS) { s2 = null; }
      if (!s2) continue;
      var nid = '';
      try { nid = String(s2.projectItem.nodeId); } catch (eND) { nid = ''; }
      if (nid !== '') unSeqByNode[nid] = s2;
    }
  } catch (eSeq) { unSeqByNode = {}; }
  return unSeqByNode;
}

function unResolveNest(nodeId) {
  if (nodeId === '') return null;
  var nest = null;
  try { nest = unSeqMap()[nodeId] || null; } catch (eMap) { nest = null; }
  return nest;
}

function unNestMaxEnd(nest) {
  var maxEnd = 0;
  var lists = [{ l: nest.videoTracks }, { l: nest.audioTracks }];
  for (var g = 0; g < lists.length; g++) {
    var nT = 0;
    try { nT = Number(lists[g].l.numTracks); } catch (eT) { nT = 0; }
    for (var t = 0; t < nT; t++) {
      var tr = null;
      try { tr = lists[g].l[t]; } catch (eTR) { tr = null; }
      if (!tr) continue;
      var n = 0;
      try { n = Number(tr.clips.numItems); } catch (eC) { n = 0; }
      for (var i = 0; i < n; i++) {
        var c = null;
        try { c = tr.clips[i]; } catch (eC2) { c = null; }
        if (!c) continue;
        var eT = unTicks(c.end);
        if (!isNaN(eT) && eT > maxEnd) maxEnd = eT;
      }
    }
  }
  return maxEnd;
}

/* ---------- one instance ---------- */

function unUnnestOne(inst, instName, instS, instE, instIn, instOut, instVIdx, instAIdx) {
  var pi = null;
  try { pi = inst.projectItem; } catch (eP) { pi = null; }
  if (!pi) { unErr('no projectItem'); return false; }
  var nodeId = '';
  try { nodeId = String(pi.nodeId); } catch (eND) { nodeId = ''; }
  var nest = unResolveNest(nodeId);
  if (!nest) { unErr('sequence not resolved'); return false; }

  /* retime check: the instance span must equal its source window
     (writing in/out refits content into the unchanged span = speed change) */
  if (isNaN(instS) || isNaN(instE) || isNaN(instIn) || isNaN(instOut)) { unErr('unreadable span'); return false; }
  if (Math.abs((instE - instS) - (instOut - instIn)) > unTol) { unErr('retime'); return false; }

  var nestDur = unNestMaxEnd(nest);
  if (nestDur <= 0) { unErr('empty nest'); return false; }

  /* which of the nest's tracks carry real content (empty tracks are the
     Premiere minimum, not content); the offsets drive the free-base search */
  var videoContentOffsets = [];
  var audioContentOffsets = [];
  var nVT = 0;
  try { nVT = Number(nest.videoTracks.numTracks); } catch (eNV) { nVT = 0; }
  for (var vt3 = 0; vt3 < nVT; vt3++) {
    var vn3 = 0;
    try { vn3 = Number(nest.videoTracks[vt3].clips.numItems); } catch (eNV2) { vn3 = 0; }
    if (vn3 > 0) videoContentOffsets.push(vt3);
  }
  var nAT = 0;
  try { nAT = Number(nest.audioTracks.numTracks); } catch (eNA) { nAT = 0; }
  for (var at3 = 0; at3 < nAT; at3++) {
    var an3 = 0;
    try { an3 = Number(nest.audioTracks[at3].clips.numItems); } catch (eNA3) { an3 = 0; }
    if (an3 > 0) audioContentOffsets.push(at3);
  }
  var nestVideoContent = videoContentOffsets.length > 0;
  var nestAudioContent = audioContentOffsets.length > 0;

  /* own half tracks when they exist; otherwise the output (and the auto
     half a constituent may bring) must land on tracks free in the range —
     nothing foreign is ever overwritten, and a same-name survivor (the
     original audio that stayed behind) is never aimed at. Nothing free is
     NOT a refusal: a track is added (user rule 2026-12-07) — it STAYS when
     it carries real output, and is removed again when it only hosted the
     auto half or brought junk. A refusal happens only when the add itself
     fails. */
  var videoBase = instVIdx;
  var scratchV = -1;
  var keepScratchV = false;
  if (videoBase < 0) {
    videoBase = unFreeBase('video', nestVideoContent ? videoContentOffsets : [0], instS, instE);
    if (videoBase < 0) {
      keepScratchV = nestVideoContent;
      scratchV = unAddScratchTrack('video');
      if (scratchV < 0) { unErr('cannot add a video track for the nest output'); return false; }
      videoBase = scratchV;
    }
  }
  var audioBase = instAIdx;
  var scratchA = -1;
  var keepScratchA = false;
  if (audioBase < 0) {
    audioBase = unFreeBase('audio', nestAudioContent ? audioContentOffsets : [0], instS, instE);
    if (audioBase < 0) {
      keepScratchA = nestAudioContent;
      scratchA = unAddScratchTrack('audio');
      if (scratchA < 0) { unErr('cannot add an audio track for the nest output'); return false; }
      audioBase = scratchA;
    }
  }

  /* build the plan: nest vi -> videoBase+i, nest aj -> audioBase+j */
  var plan = [];
  var lists = [
    { l: nest.videoTracks, kind: 'video', base: videoBase },
    { l: nest.audioTracks, kind: 'audio', base: audioBase }
  ];

  for (var g = 0; g < lists.length; g++) {
    var nT = 0;
    try { nT = Number(lists[g].l.numTracks); } catch (eT2) { nT = 0; }
    for (var t = 0; t < nT; t++) {
      var tr = null;
      try { tr = lists[g].l[t]; } catch (eTR2) { tr = null; }
      if (!tr) continue;
      var n = 0;
      try { n = Number(tr.clips.numItems); } catch (eC3) { n = 0; }
      /* an EMPTY nest track needs no target track at all — a UI-nested
         video-only instance has no audio half, and every nest keeps at
         least one (empty) audio track that must not refuse the job */
      if (n === 0) continue;
      var tgtIdx = lists[g].base + t;
      if (tgtIdx < 0) { unErr('nest has content but no ' + lists[g].kind + ' half on the instance'); return false; }
      for (var i = 0; i < n; i++) {
        var c = null;
        try { c = tr.clips[i]; } catch (eC4) { c = null; }
        if (!c) continue;
        var cp = null;
        try { cp = c.projectItem; } catch (eCP) { cp = null; }
        if (!cp) { unErr('constituent without projectItem'); return false; }
        var cs = unTicks(c.start), ce = unTicks(c.end);
        var cin = unTicks(c.inPoint), cout = unTicks(c.outPoint);
        if (isNaN(cs) || isNaN(ce) || isNaN(cin) || isNaN(cout)) { unErr('unreadable constituent'); return false; }
        var tgtS = instS + (cs - instIn);
        var tgtE = instS + (ce - instIn);
        var srcIn = cin, srcOut = cout;
        /* clamp into the instance window at the projectItem level */
        if (tgtS < instS) { srcIn = cin + (instS - tgtS); tgtS = instS; }
        if (tgtE > instE) { srcOut = cout - (tgtE - instE); tgtE = instE; }
        if (tgtS < instS - unTol || tgtE > instE + unTol) { unErr('outside window'); return false; }
        if (tgtE - tgtS <= unTol) continue; /* sliver */
        plan.push({ pi: cp, nm: unName(c), kind: lists[g].kind, tgtIdx: tgtIdx, tgtS: tgtS, tgtE: tgtE, sIn: srcIn, sOut: srcOut });
      }
    }
  }
  if (plan.length === 0) { unErr('nothing visible in the window'); return false; }

  /* hard rule: nothing foreign may overlap the target ranges; the instance
     and its linked audio are ours. Also capacity + lock checks. */
  for (var p = 0; p < plan.length; p++) {
    var item = plan[p];
    if (item.tgtIdx >= unTrackCount(item.kind)) { unErr('not enough tracks'); return false; }
    if (unLocked(item.kind, item.tgtIdx)) { unErr('track locked'); return false; }
    var nF = unClipCount(item.kind, item.tgtIdx);
    for (var f = 0; f < nF; f++) {
      var fc = unClipAt(item.kind, item.tgtIdx, f);
      if (!fc) continue;
      if (unIsOurs(fc, instName, instS, instE)) continue;
      var fs = unTicks(fc.start), fe = unTicks(fc.end);
      if (isNaN(fs) || isNaN(fe)) continue;
      if (fs < item.tgtE && fe > item.tgtS) { unErr('foreign content on target track'); return false; }
    }
  }

  /* the collateral half of overwriteClip: the 4-arg form places BOTH halves,
     and the other media type's track is chosen per plan item as
     (instVIdx/instAIdx >= 0 ? it : 0) at placement time. Pre-flight that
     track too — a silent overwrite of a foreign clip there (music on A1
     under a video-only instance) is exactly the data loss this guard
     exists for. With the guard in place the rollback below only ever
     removes what we placed ourselves. */
  for (var p2 = 0; p2 < plan.length; p2++) {
    var item2 = plan[p2];
    var colKind = item2.kind === 'video' ? 'audio' : 'video';
    var colIdx = colKind === 'audio' ? audioBase : videoBase;
    if (colIdx >= unTrackCount(colKind)) { unErr('not enough tracks (collateral ' + colKind + ')'); return false; }
    if (unLocked(colKind, colIdx)) { unErr('collateral ' + colKind + ' track locked'); return false; }
    var nC = unClipCount(colKind, colIdx);
    for (var f2 = 0; f2 < nC; f2++) {
      var fc2 = unClipAt(colKind, colIdx, f2);
      if (!fc2) continue;
      if (unIsOurs(fc2, instName, instS, instE)) continue;
      var fs2 = unTicks(fc2.start), fe2 = unTicks(fc2.end);
      if (isNaN(fs2) || isNaN(fe2)) continue;
      if (fs2 < item2.tgtE && fe2 > item2.tgtS) { unErr('foreign content on the collateral ' + colKind + ' track'); return false; }
    }
  }

  /* place */
  var placedHere = 0;
  var placedRanges = {}; /* 'video:3' -> [{s,e}, ...] for the sliver sweep */
  var placedSigs = [];
  for (var q = 0; q < plan.length; q++) {
    var it = plan[q];
    var vArg = it.kind === 'video' ? it.tgtIdx : videoBase;
    var aArg = it.kind === 'audio' ? it.tgtIdx : audioBase;
    var placeOk = false;
    try {
      it.pi.setInPoint(it.sIn / unTPS, 4);
      it.pi.setOutPoint(it.sOut / unTPS, 4);
      placeOk = unSeq.overwriteClip(it.pi, it.tgtS / unTPS, vArg, aArg) === true;
    } catch (ePL) {
      unErr('overwriteClip failed (' + it.nm + '): ' + String(ePL));
      unErrors++;
      unResetPi(it.pi);
      continue;
    }
    if (!placeOk) { unErr('overwriteClip returned false (' + it.nm + ')'); unErrors++; unResetPi(it.pi); continue; }
    placedHere++;
    placedSigs.push({ kind: it.kind, idx: it.tgtIdx, nm: it.nm, s: it.tgtS, e: it.tgtE });
    var rKey = it.kind + ':' + it.tgtIdx;
    if (!placedRanges[rKey]) placedRanges[rKey] = [];
    placedRanges[rKey].push({ s: it.tgtS, e: it.tgtE });
    unResetPi(it.pi);
  }
  if (placedHere < plan.length) {
    /* partial placement: roll back what landed and keep the nest intact —
       removing the instance now would lose the content that failed to place.
       The brought halves go first (the link-follow needs the placed clips
       findable), then the placements themselves; the added tracks go last —
       nothing of the run stays. */
    unRemoveBroughtHalves(placedSigs);
    for (var rb = 0; rb < placedSigs.length; rb++) {
      var sig = placedSigs[rb];
      unSweepTrack(sig.kind, sig.idx, [{ s: sig.s, e: sig.e }], sig.nm, null);
    }
    if (scratchA >= 0 && !unRemoveScratchTrack('audio', scratchA)) unErrors++;
    if (scratchV >= 0 && !unRemoveScratchTrack('video', scratchV)) unErrors++;
    unErr('partial placement — rolled back, nest kept');
    unErrors++;
    return false;
  }

  /* remove every half of the instance: the video wrapper and the linked audio
     half on the instance's own tracks (name+instance-span match), plus any
     slivers the placements clobbered on the target tracks (name+placed-range
     match). A fully clobbered instance leaves nothing to remove — success. */
  if (instVIdx >= 0) unSweepTrack('video', instVIdx, [{ s: instS, e: instE }], instName, placedSigs);
  if (instAIdx >= 0) unSweepTrack('audio', instAIdx, [{ s: instS, e: instE }], instName, placedSigs);
  for (var rKey2 in placedRanges) {
    if (!placedRanges.hasOwnProperty(rKey2)) continue;
    var parts = rKey2.split(':');
    unSweepTrack(parts[0], Number(parts[1]), placedRanges[rKey2], instName, placedSigs);
  }
  /* an A/V constituent brings its own sound with itself — it is the LINKED
     counterpart of the placed clip, so it is followed by link and removed
     (from wherever it landed). Same-name same-span clips that are not
     linked to our placements — above all the original audio that stayed on
     its track — are never touched. */
  unRemoveBroughtHalves(placedSigs);
  /* an added track that only hosted the auto half or brought junk goes
     away; one carrying real output stays with the output on it */
  if (scratchA >= 0 && !keepScratchA) {
    if (!unRemoveScratchTrack('audio', scratchA)) unErrors++;
  }
  if (scratchV >= 0 && !keepScratchV) {
    if (!unRemoveScratchTrack('video', scratchV)) unErrors++;
  }
  if (unHalvesLeft(instName, instS, instE, instVIdx, instAIdx, placedSigs)) {
    unErr('instance halves still present after removal');
    unErrors++;
    return false;
  }
  unPlaced += placedHere;
  unNests++;
  return true;
}

/* ---------- group the selection into unique instances ---------- */

/* one nest instance = the video half plus its linked audio half (or vice
   versa). Probed getLinkedItems (the Smart Nest grouping recipe) decides
   membership: the old nodeId|start|end key collapsed two same-span
   instances of one nest on different tracks into a single entry, so only
   one of them was ever unnested. A linked item is matched to a selection
   entry by mediaType + parentTrackIndex + name+span (reference equality of
   trackItems is unreliable); the same-source same-span scan is the fallback
   when getLinkedItems is unavailable or silent (a UI-nest video-only
   instance — it may even throw). Twins of the same nest with identical
   spans cannot be told apart there — the old key-based dedup merged them
   the same way. */

function unSamePi(a, b) {
  var na = '', nb = '';
  try { na = String(a.projectItem.nodeId); } catch (eN1) { na = ''; }
  try { nb = String(b.projectItem.nodeId); } catch (eN2) { nb = ''; }
  return na !== '' && na === nb;
}

function unSelSig(entry) {
  var c = entry.clip;
  var mt = 'video';
  try { mt = String(c.mediaType) === 'Audio' ? 'audio' : 'video'; } catch (eM) { mt = 'video'; }
  return { mt: mt, idx: entry.trackIndex, name: unName(c), s: unTicks(c.start), e: unTicks(c.end) };
}

function unSameSpan(aS, aE, bS, bE) {
  if (isNaN(aS) || isNaN(aE) || isNaN(bS) || isNaN(bE)) return false;
  return Math.abs(aS - bS) <= unTol && Math.abs(aE - bE) <= unTol;
}

var unInsts = [];
for (var s = 0; s < unSel.length; s++) {
  if (unSel[s]._claimed) continue;
  var lead = unSel[s].clip;
  if (!lead) continue;
  var spi = null;
  try { spi = lead.projectItem; } catch (eSP) { spi = null; }
  var sIsSeq = false;
  try { sIsSeq = spi && typeof spi.isSequence === 'function' && spi.isSequence() === true; } catch (eIS) { sIsSeq = false; }
  if (!sIsSeq) { unErr('not a nest'); unSel[s]._claimed = true; continue; }
  var leadSig = unSelSig(unSel[s]);
  var sNode = '';
  try { sNode = String(spi.nodeId); } catch (eSN2) { sNode = ''; }
  unSel[s]._claimed = true;

  var links = null;
  try { links = lead.getLinkedItems(); } catch (eLK) { links = null; }
  if (links && links.length) {
    for (var lj = 0; lj < links.length; lj++) {
      var lm = null;
      try { lm = links[lj]; } catch (eLJ) { lm = null; }
      if (!lm) continue;
      var lmt = 'video';
      try { lmt = String(lm.mediaType) === 'Audio' ? 'audio' : 'video'; } catch (eMT2) { lmt = 'video'; }
      var lti = -1;
      try { lti = Number(lm.parentTrackIndex); } catch (ePT2) { lti = -1; }
      if (isNaN(lti)) lti = -1; /* unreadable on some hosts — span decides */
      var lname = '';
      try { lname = String(lm.name); } catch (eLN2) { lname = ''; }
      var ls = NaN, le = NaN;
      try { ls = Number(lm.start.ticks); } catch (eLS) { ls = NaN; }
      try { le = Number(lm.end.ticks); } catch (eLE) { le = NaN; }
      for (var j2 = 0; j2 < unSel.length; j2++) {
        if (unSel[j2]._claimed) continue;
        var sig2 = unSelSig(unSel[j2]);
        if (sig2.mt !== lmt) continue;
        if (lti >= 0 && sig2.idx !== lti) continue;
        if (sig2.name !== lname || !unSameSpan(sig2.s, sig2.e, ls, le)) continue;
        unSel[j2]._claimed = true;
        break;
      }
    }
  } else {
    /* getLinkedItems unavailable or silent — the same-source same-span
       selection entry of the other media type is the counterpart */
    for (var j3 = 0; j3 < unSel.length; j3++) {
      if (unSel[j3]._claimed) continue;
      var sig3 = unSelSig(unSel[j3]);
      if (sig3.mt === leadSig.mt) continue;
      if (!unSameSpan(sig3.s, sig3.e, leadSig.s, leadSig.e)) continue;
      if (!unSamePi(lead, unSel[j3].clip)) continue;
      unSel[j3]._claimed = true;
      break;
    }
  }
  unInsts.push({ clip: lead, mt: leadSig.mt, trackIndex: leadSig.idx, node: sNode });
}
if (unInsts.length === 0) {
  return { ok: false, message: 'Unnest: no nested-sequence clips in the selection.' };
}

/* ---------- process each instance ---------- */

for (var k = 0; k < unInsts.length; k++) {
  var inst = unInsts[k].clip;
  var instName = unName(inst);
  var instS = unTicks(inst.start), instE = unTicks(inst.end);
  var instIn = unTicks(inst.inPoint), instOut = unTicks(inst.outPoint);

  /* the primary half's track: the one the user actually selected (the group
     keeps the selection's trackIndex). The lowest-track scan is only a
     staleness fallback — it used to steal the primary from the selection
     (a nest on V1 and V5 unnested the unselected V1 instance). */
  var primaryType = unInsts[k].mt;
  var primaryIdx = -1;
  if (unInsts[k].trackIndex >= 0 && unInsts[k].trackIndex < unTrackCount(primaryType) &&
      unTrackHasOurs(primaryType, unInsts[k].trackIndex, instName, instS, instE)) {
    primaryIdx = unInsts[k].trackIndex;
  }
  if (primaryIdx < 0) { primaryIdx = unFindTrackIdx(primaryType, instName, instS, instE); }

  /* the linked counterpart half's track — resolved from getLinkedItems
     (probed: the auto audio half of a nest instance is linked, and linked
     items carry parentTrackIndex); both halves carry the same name+span */
  var instVIdx = -1;
  var instAIdx = -1;
  if (primaryType === 'video') {
    instVIdx = primaryIdx;
    instAIdx = unCounterpartTrackIdx(inst, 'audio', instName, instS, instE);
  } else {
    instAIdx = primaryIdx;
    instVIdx = unCounterpartTrackIdx(inst, 'video', instName, instS, instE);
  }

  unUnnestOne(inst, instName, instS, instE, instIn, instOut, instVIdx, instAIdx);
}

/* ---------- clear the selection ---------- */

try { unSeq.setSelection([]); } catch (eSelC) { /* best-effort */ }

/* ---------- report ---------- */

function unJoinReasons() {
  var seen = {};
  var out = [];
  for (var r = 0; r < unSkipReasons.length; r++) {
    var rr = unSkipReasons[r];
    if (!seen[rr]) { seen[rr] = true; out.push(rr); }
  }
  return out.join(', ');
}

if (unNests === 0) {
  var unMsg = 'Unnest: nothing unnested';
  if (unSkipped > 0) unMsg += ' — ' + unSkipped + ' skipped (' + unJoinReasons() + ')';
  return { ok: false, message: unMsg + '.' };
}
var unMsg2 = 'Unnested ' + unNests + ' nest(s) — ' + unPlaced + ' clip(s) placed.';
if (unSkipped > 0) unMsg2 += ' ' + unSkipped + ' skipped (' + unJoinReasons() + ').';
if (unErrors > 0) unMsg2 += ' ' + unErrors + ' error(s).';
unMsg2 += ' One undo step per placement/removal.';
return { ok: true, message: unMsg2, counts: { nests: unNests, placed: unPlaced, skipped: unSkipped, errors: unErrors } };
