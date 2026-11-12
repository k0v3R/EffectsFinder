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
 *  - a UI-nest (right-click > Nest) of video-only content is different: the
 *    instance has NO linked audio half (getLinkedItems may even throw) while
 *    the nest still keeps an empty audio track (the Premiere minimum) —
 *    empty nest tracks are skipped BEFORE the track-base checks (the first
 *    live run refused exactly such an instance);
 *  - when the nest carries no audio content, an A/V constituent (a .mov
 *    with sound) may bring audio the nest never had via overwriteClip —
 *    swept off the audio track it was aimed at (name+span match);
 *  - setInPoint(-1, 4) / setOutPoint(-1, 4) reset the projectItem in/out;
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

function unResolveNest(nodeId) {
  var nest = null;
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
      if (nid === nodeId) { nest = s2; break; }
    }
  } catch (eSeq) { nest = null; }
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

  /* build the plan: nest vi -> vIdx+i, nest aj -> aIdx+j */
  var plan = [];
  var lists = [
    { l: nest.videoTracks, kind: 'video', base: instVIdx },
    { l: nest.audioTracks, kind: 'audio', base: instAIdx }
  ];
  /* does the nest carry real audio content? (empty nest audio tracks are the
     Premiere minimum, not content) */
  var nestAudioContent = false;
  try {
    var nAT = 0;
    try { nAT = Number(nest.audioTracks.numTracks); } catch (eNA) { nAT = 0; }
    for (var at3 = 0; at3 < nAT; at3++) {
      var atr3 = null;
      try { atr3 = nest.audioTracks[at3]; } catch (eNA2) { atr3 = null; }
      if (!atr3) continue;
      var an3 = 0;
      try { an3 = Number(atr3.clips.numItems); } catch (eNA3) { an3 = 0; }
      if (an3 > 0) { nestAudioContent = true; break; }
    }
  } catch (eNA4) { nestAudioContent = false; }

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

  /* place */
  var placedHere = 0;
  var placedRanges = {}; /* 'video:3' -> [{s,e}, ...] for the sliver sweep */
  var placedSigs = [];
  var resetDone = {};
  for (var q = 0; q < plan.length; q++) {
    var it = plan[q];
    var vArg = it.kind === 'video' ? it.tgtIdx : (instVIdx >= 0 ? instVIdx : 0);
    var aArg = it.kind === 'audio' ? it.tgtIdx : (instAIdx >= 0 ? instAIdx : 0);
    var placeOk = false;
    try {
      it.pi.setInPoint(it.sIn / unTPS, 4);
      it.pi.setOutPoint(it.sOut / unTPS, 4);
      placeOk = unSeq.overwriteClip(it.pi, it.tgtS / unTPS, vArg, aArg) === true;
    } catch (ePL) {
      unErr('overwriteClip failed (' + it.nm + '): ' + String(ePL));
      unErrors++;
      continue;
    }
    if (!placeOk) { unErr('overwriteClip returned false (' + it.nm + ')'); unErrors++; continue; }
    placedHere++;
    placedSigs.push({ kind: it.kind, idx: it.tgtIdx, nm: it.nm, s: it.tgtS, e: it.tgtE });
    var rKey = it.kind + ':' + it.tgtIdx;
    if (!placedRanges[rKey]) placedRanges[rKey] = [];
    placedRanges[rKey].push({ s: it.tgtS, e: it.tgtE });
    try {
      var pid = '';
      try { pid = String(it.pi.nodeId); } catch (eID) { pid = '_' + q; }
      if (!resetDone[pid]) {
        it.pi.setInPoint(-1, 4);
        it.pi.setOutPoint(-1, 4);
        resetDone[pid] = true;
      }
    } catch (eRS) { /* reset is best-effort */ }
  }
  if (placedHere < plan.length) {
    /* partial placement: roll back what landed and keep the nest intact —
       removing the instance now would lose the content that failed to place */
    for (var rb = 0; rb < placedSigs.length; rb++) {
      var sig = placedSigs[rb];
      unSweepTrack(sig.kind, sig.idx, [{ s: sig.s, e: sig.e }], sig.nm, null);
    }
    unErr('partial placement — rolled back, nest kept');
    unErrors++;
    return false;
  }
  if (placedHere === 0) return false;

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
  /* when the nest carries NO audio content, an A/V constituent (a .mov with
     sound) placed via overwriteClip may bring audio the nest never had —
     sweep it off the audio track it was aimed at (name+span match) */
  if (!nestAudioContent) {
    for (var ar = 0; ar < placedSigs.length; ar++) {
      if (placedSigs[ar].kind !== 'video') continue;
      var aTarget = instAIdx >= 0 ? instAIdx : 0;
      unSweepTrack('audio', aTarget, [{ s: placedSigs[ar].s, e: placedSigs[ar].e }], placedSigs[ar].nm, placedSigs);
    }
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
   versa); both halves match isSequence() and carry the same nodeId+span */
var unDedup = [];
for (var s = 0; s < unSel.length; s++) {
  var sc = unSel[s].clip;
  if (!sc) continue;
  var spi = null;
  try { spi = sc.projectItem; } catch (eSP) { spi = null; }
  var sIsSeq = false;
  try { sIsSeq = spi && typeof spi.isSequence === 'function' && spi.isSequence() === true; } catch (eIS) { sIsSeq = false; }
  if (!sIsSeq) { unErr('not a nest'); continue; }
  var sNode = '';
  try { sNode = String(spi.nodeId); } catch (eSN2) { sNode = ''; }
  var sS = unTicks(sc.start), sE = unTicks(sc.end);
  var sKey = sNode + '|' + sS + '|' + sE;
  var sMt = 'video';
  try { sMt = String(sc.mediaType) === 'Audio' ? 'audio' : 'video'; } catch (eMT) { sMt = 'video'; }
  var found = -1;
  for (var d = 0; d < unDedup.length; d++) { if (unDedup[d].key === sKey) { found = d; break; } }
  if (found >= 0) {
    /* prefer the video half as the primary */
    if (sMt === 'video' && unDedup[found].mt !== 'video') {
      unDedup[found].clip = sc;
      unDedup[found].mt = 'video';
      unDedup[found].trackIndex = unSel[s].trackIndex;
    }
    continue;
  }
  unDedup.push({ key: sKey, clip: sc, mt: sMt, trackIndex: unSel[s].trackIndex, node: sNode });
}
if (unDedup.length === 0) {
  return { ok: false, message: 'Unnest: no nested-sequence clips in the selection.' };
}

/* ---------- process each instance ---------- */

for (var k = 0; k < unDedup.length; k++) {
  var inst = unDedup[k].clip;
  var instName = unName(inst);
  var instS = unTicks(inst.start), instE = unTicks(inst.end);
  var instIn = unTicks(inst.inPoint), instOut = unTicks(inst.outPoint);

  /* the primary half's track index */
  var primaryType = unDedup[k].mt;
  var primaryIdx = unFindTrackIdx(primaryType, instName, instS, instE);
  if (primaryIdx < 0) { primaryIdx = unDedup[k].trackIndex; }

  /* the linked counterpart half's track (the auto audio half of a nest
     instance is linked, so both halves carry the same name+span) */
  var instVIdx = primaryType === 'video' ? primaryIdx : unFindTrackIdx('video', instName, instS, instE);
  var instAIdx = primaryType === 'audio' ? primaryIdx : unFindTrackIdx('audio', instName, instS, instE);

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
unMsg2 += ' One undo step per placement/removal.';
return { ok: true, message: unMsg2, counts: { nests: unNests, placed: unPlaced, skipped: unSkipped } };
