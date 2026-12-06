// Remove Transitions — remove every video/audio transition whose span touches a selected clip on the same track.
/*
 * Built-in EffectsFinder command. Like manually selecting every transition
 * and pressing Delete, but scoped to the selection: on each track that has
 * at least one selected clip, every transition whose span intersects a
 * selected clip's span is removed (head, joint and tail transitions of the
 * selection). Video and audio tracks are handled identically; locked tracks
 * are skipped; nothing on other tracks is touched.
 *
 * The recipe was probed live on Premiere 26.2.2 through the bridge mailbox:
 *  - track.transitions exists on every track (numItems + index access);
 *    it is NOT in the official scripting docs (no TrackTransition class) —
 *    the only public code found using it is leancoderkavy/premiere-pro-mcp
 *    and the Captioneer "Remove All Transitions" sample;
 *  - a transition exposes start.seconds / end.seconds / name and remove();
 *    remove(true, true) deleted the transition and left every clip span on
 *    the track byte-identical (no ripple, no shift) — remove() requires
 *    exactly two arguments, a bare remove() throws;
 *  - track.isLocked is a METHOD on 26.2.2 (isLocked(), not a property);
 *  - no QE DOM is needed — plain DOM only; no createNewSequence either
 *    (it opens the modal New Sequence dialog on 26.2.2 and returns null
 *    when cancelled).
 *
 * Known limits: every remove() is its own undo step (no beginTransaction on
 * 26.2.2) — press Ctrl+Z once per removed transition to roll back. The
 * (true, true) form is primary; on throw the (false, false) fallback runs
 * (the documented non-ripple form for trackItems, but never probed on a
 * transition) — after the walk every affected track's clip spans are
 * re-read against the pre-removal snapshot, and any drift (a ripple or a
 * transition-side span adjustment) fails the run honestly. Selection on
 * locked tracks is counted best-effort (isSelected() on a locked track is
 * not live-verified; if it reads false there, the locked-selection report
 * simply never fires).
 */

var RT_EPS = 0.000001; /* seconds; span intersection epsilon */

var rtRemoved = 0;
var rtFailed = 0;
var rtNoRemoveApi = 0;
var rtTracks = 0;
var rtSelClips = 0;
var rtSelLocked = 0;
var rtDriftTracks = 0;

function rtLocked(track) {
  try { return track.isLocked() === true; } catch (eL) { return false; }
}

/* count selected clips on one track (the locked-track reporter) */
function rtCountSelected(track) {
  var n = 0;
  var nc = 0;
  try { nc = track.clips.numItems; } catch (eC) { return 0; }
  for (var c = 0; c < nc; c++) {
    var cl = null;
    try { cl = track.clips[c]; } catch (e2) { cl = null; }
    if (!cl) continue;
    var sel = false;
    try { sel = cl.isSelected() === true; } catch (e3) { sel = false; }
    if (sel) n++;
  }
  return n;
}

/* clip spans [start,end] seconds of one track, positionally; null = the
   span was unreadable (the drift check cannot judge it) */
function rtSpanSnapshot(track) {
  var snap = [];
  var nc = 0;
  try { nc = track.clips.numItems; } catch (eC) { return snap; }
  for (var c = 0; c < nc; c++) {
    var cl = null;
    try { cl = track.clips[c]; } catch (e2) { cl = null; }
    if (!cl) { snap.push(null); continue; }
    var s = NaN, e = NaN;
    try { s = Number(cl.start.seconds); } catch (e3) {}
    try { e = Number(cl.end.seconds); } catch (e4) {}
    snap.push(isNaN(s) || isNaN(e) ? null : [s, e]);
  }
  return snap;
}

/* how many clip spans moved against the snapshot (a ripple from the
   (false,false) fallback, or any span adjustment). An unreadable current
   span or a changed clip count counts as drift — the honest direction. */
function rtCountDrift(track, snap) {
  var nc = 0;
  try { nc = track.clips.numItems; } catch (eC) { return snap.length; }
  var drifted = Math.abs(nc - snap.length);
  var n = nc < snap.length ? nc : snap.length;
  for (var c = 0; c < n; c++) {
    var prev = snap[c];
    if (prev === null) continue;
    var cl = null;
    try { cl = track.clips[c]; } catch (e2) { cl = null; }
    var s = NaN, e = NaN;
    if (cl) {
      try { s = Number(cl.start.seconds); } catch (e3) {}
      try { e = Number(cl.end.seconds); } catch (e4) {}
    }
    if (isNaN(s) || isNaN(e) || Math.abs(s - prev[0]) > RT_EPS || Math.abs(e - prev[1]) > RT_EPS) drifted++;
  }
  return drifted;
}

/* Selected-clip spans [start,end] in seconds on one track. */
function rtSelectedSpans(track) {
  var spans = [];
  var nc = 0;
  try { nc = track.clips.numItems; } catch (eC) { return spans; }
  for (var c = 0; c < nc; c++) {
    var cl = null;
    try { cl = track.clips[c]; } catch (e2) { cl = null; }
    if (!cl) continue;
    var sel = false;
    try { sel = cl.isSelected() === true; } catch (e3) { sel = false; }
    if (!sel) continue;
    rtSelClips++;
    var s = NaN, e = NaN;
    try { s = Number(cl.start.seconds); } catch (e4) {}
    try { e = Number(cl.end.seconds); } catch (e5) {}
    if (!isNaN(s) && !isNaN(e)) spans.push([s, e]);
  }
  return spans;
}

function rtIntersects(spans, s, e) {
  for (var i = 0; i < spans.length; i++) {
    if (s < spans[i][1] - RT_EPS && e > spans[i][0] + RT_EPS) return true;
  }
  return false;
}

/* ---------- guards ---------- */

if (typeof app === 'undefined' || !app.project) {
  return { ok: false, message: 'Remove Transitions: no project open.' };
}
var rtSeq = app.project.activeSequence;
if (!rtSeq) {
  return { ok: false, message: 'Remove Transitions: no active sequence.' };
}

/* ---------- main pass: per track with a selection, walk transitions backward ---------- */

var rtGroups = [
  { list: rtSeq.videoTracks, type: 'video' },
  { list: rtSeq.audioTracks, type: 'audio' }
];
for (var g = 0; g < rtGroups.length; g++) {
  var tracks = rtGroups[g].list;
  var nt = 0;
  try { nt = tracks.numTracks; } catch (eT) { nt = 0; }
  for (var t = 0; t < nt; t++) {
    var track = null;
    try { track = tracks[t]; } catch (eTr) { track = null; }
    if (!track) continue;
    if (rtLocked(track)) { rtSelLocked += rtCountSelected(track); continue; }
    var spans = rtSelectedSpans(track);
    if (!spans.length) continue;
    var trans = null;
    try { trans = track.transitions; } catch (eTr2) { trans = null; }
    if (!trans) continue;
    var before = 0;
    try { before = trans.numItems; } catch (eTr3) { before = 0; }
    if (before <= 0) continue;
    var snap = rtSpanSnapshot(track);
    var trackRemoved = 0;
    for (var k = before - 1; k >= 0; k--) {
      var tr = null;
      try { tr = trans[k]; } catch (eTr4) { tr = null; }
      if (!tr) continue;
      var ts = NaN, te = NaN;
      try { ts = Number(tr.start.seconds); } catch (eTs) {}
      try { te = Number(tr.end.seconds); } catch (eTe) {}
      if (isNaN(ts) || isNaN(te)) continue;
      if (!rtIntersects(spans, ts, te)) continue;
      var canRemove = false;
      try { canRemove = (typeof tr.remove === 'function'); } catch (eR0) { canRemove = false; }
      if (!canRemove) { rtNoRemoveApi++; continue; }
      var gone = false;
      try { tr.remove(true, true); gone = true; } catch (eR) {
        try { tr.remove(false, false); gone = true; } catch (eR2) { gone = false; }
      }
      if (gone) { trackRemoved++; rtRemoved++; } else { rtFailed++; }
    }
    if (trackRemoved > 0) {
      rtTracks++;
      /* Verify against the live count: a silent no-op (removed without
         effect) would otherwise be reported as success. */
      var after = trackRemoved;
      try { after = trans.numItems; } catch (eTr5) { after = before - trackRemoved; }
      if (after > before - trackRemoved) {
        var silent = after - (before - trackRemoved);
        if (silent > trackRemoved) silent = trackRemoved;
        rtFailed += silent;
        rtRemoved -= silent;
        trackRemoved -= silent;
      }
      /* span verification: the probed (true,true) leaves every clip span
         byte-identical; the (false,false) fallback is not probed on
         transitions and may ripple — any drift fails the run honestly */
      if (rtCountDrift(track, snap) > 0) rtDriftTracks++;
    }
  }
}

/* ---------- report ---------- */

if (rtSelClips === 0) {
  if (rtSelLocked > 0) {
    return { ok: false, message: 'Remove Transitions: the selection is on locked track(s) — unlock them first.' };
  }
  return { ok: false, message: 'Remove Transitions: no clips selected on the timeline.' };
}
if (rtRemoved === 0) {
  var rtMsg = 'Remove Transitions: nothing removed.';
  if (rtNoRemoveApi > 0) rtMsg += ' ' + rtNoRemoveApi + ' transition(s) skipped — remove() unavailable.';
  if (rtFailed > 0) rtMsg += ' ' + rtFailed + ' removal(s) failed.';
  if (rtDriftTracks > 0) rtMsg += ' ' + rtDriftTracks + ' track(s) had clip spans shift — the removal rippled.';
  if (rtSelLocked > 0) rtMsg += ' ' + rtSelLocked + ' selected clip(s) on locked track(s) not touched.';
  return { ok: false, message: rtMsg };
}
if (rtDriftTracks > 0) {
  var rtMsg3 = 'Removed ' + rtRemoved + ' transition(s) on ' + rtTracks + ' track(s).';
  rtMsg3 += ' ' + rtDriftTracks + ' track(s) had clip spans shift — the removal rippled.';
  if (rtFailed > 0) rtMsg3 += ' ' + rtFailed + ' failed.';
  if (rtNoRemoveApi > 0) rtMsg3 += ' ' + rtNoRemoveApi + ' skipped (no remove API).';
  if (rtSelLocked > 0) rtMsg3 += ' ' + rtSelLocked + ' selected on locked track(s) not touched.';
  return { ok: false, message: rtMsg3 };
}
var rtMsg2 = 'Removed ' + rtRemoved + ' transition(s) on ' + rtTracks + ' track(s).';
if (rtFailed > 0) rtMsg2 += ' ' + rtFailed + ' failed.';
if (rtNoRemoveApi > 0) rtMsg2 += ' ' + rtNoRemoveApi + ' skipped (no remove API).';
if (rtSelLocked > 0) rtMsg2 += ' ' + rtSelLocked + ' selected on locked track(s) not touched.';
rtMsg2 += ' One undo step per transition.';
return { ok: true, message: rtMsg2 };
