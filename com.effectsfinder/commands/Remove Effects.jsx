// Remove Effects — remove all injected effects from every selected clip (the fixed components survive).
/*
 * Built-in EffectsFinder command. For every selected clip on the timeline
 * (video and audio tracks alike) all injected effects are removed — like
 * manually selecting the clip and choosing Remove Effects. The clip's fixed
 * components (AE.ADBE Opacity / AE.ADBE Motion on video) are kept.
 *
 * The recipe was probed live on Premiere 26.2.2 through the bridge mailbox:
 *  - QE clip.removeEffects() is the only removal path: DOM
 *    clip.components[i].remove is undefined on 26.2.2 (HANDOFF §2.10);
 *  - removeEffects() strips the injected effects and KEEPS the fixed
 *    components (probe: a Gaussian Blur was added and removed with
 *    AE.ADBE Opacity / AE.ADBE Motion intact — net-zero probe);
 *  - QE track items are NOT the DOM clip list once gaps exist: QE counts
 *    gaps too (hetpatel-11 live report on 26.0.2: 3 clips + 1 gap = 5 QE
 *    items), so the QE clip is found by matching start.ticks and skipping
 *    non-Clip items (the EF_qeClipAt recipe from ppro.jsx); on a gap-free
 *    track the indices coincide (our original probe: getItemAt(1) hit the
 *    second DOM clip); the name cross-check stays as a second guard;
 *  - component.name and component.enabled are undefined on 26.2.2 — only
 *    matchName identifies a component;
 *  - seq.selection READ throws TypeError on 26.2.2 — selection is detected
 *    per clip with isSelected() (a function).
 *
 * Known limits: one undo step per clip (no beginTransaction on 26.2.2);
 * the audio side uses the same QE path but no audio clip existed in the
 * probe project — audio clips are guarded by typeof checks and reported
 * when the API is unavailable.
 */

var reSelClips = 0;
var reSelLocked = 0;
var reCleared = 0;
var reRemoved = 0;
var reFailed = 0;
var reSkipped = 0;
var reNoQe = 0;

function reLocked(track) {
  try { return track.isLocked() === true; } catch (eL) { return false; }
}

/* Find the QE track item matching a DOM clip's start ticks. QE items include
   GAPS (3 clips + 1 gap = 5 QE items — hetpatel-11 live report), so the DOM
   index cannot address the QE track directly. Same recipe as EF_qeClipAt in
   ppro.jsx: skip gaps by type ('Empty' is the probed gap type; any other
   non-Clip type is skipped too, but an unreadable type falls through to the
   ticks match) and compare start.ticks with the caller's tolerance — under
   half a frame (reHalfFrameTicks), so a flash-frame neighbour cannot fall
   into the window. */

function reQeClipAt(qeTrack, startTicks, epsTicks) {
  var n = 0;
  try { n = qeTrack.numItems; } catch (eN) { return null; }
  for (var i = 0; i < n; i++) {
    var item = null;
    try { item = qeTrack.getItemAt(i); } catch (eI) { item = null; }
    if (!item) continue;
    var type = '';
    try { type = String(item.type); } catch (eT) { type = ''; }
    if (type === 'Empty' || (type !== '' && type !== 'Clip')) continue;
    var ticks = NaN;
    try { ticks = Number(item.start.ticks); } catch (eTk) { ticks = NaN; }
    if (isNaN(ticks)) continue;
    if (Math.abs(ticks - Number(startTicks)) <= epsTicks) return item;
  }
  return null;
}

/* ---------- guards ---------- */

if (typeof app === 'undefined' || !app.project) {
  return { ok: false, message: 'Remove Effects: no project open.' };
}
var reSeq = app.project.activeSequence;
if (!reSeq) {
  return { ok: false, message: 'Remove Effects: no active sequence.' };
}
/* Half-frame window in ticks for the QE matcher (the EF_qeClipAt rule:
   neighbours start no closer than one full frame, so a window under half a
   frame cannot reach them). Computed from the sequence — a fixed 20 ms
   window covers a whole frame at ≥50 fps; the 1/25 s fallback inside
   EF_frameSeconds matches the core's fallback. */
var reHalfFrameTicks = EF_frameSeconds(reSeq) * EF_TICKS_PER_SECOND / 2;

/* ---------- QE side ---------- */

var reHaveQe = false;
var reQseq = null;
try {
  /* app.enableQE() runs FIRST, unconditionally: the qe global does not
     exist until it runs (the Smart Nest recipe). Gating it behind a
     typeof qe check left a QE-cold session with a false "unavailable". */
  app.enableQE();
  if (typeof qe !== 'undefined' && typeof qe.project !== 'undefined') {
    reQseq = qe.project.getActiveSequence();
    reHaveQe = !!reQseq && typeof reQseq.getVideoTrackAt === 'function' && typeof reQseq.getAudioTrackAt === 'function';
  }
} catch (eQ) { reHaveQe = false; }
if (!reHaveQe) {
  return { ok: false, message: 'Remove Effects: QE DOM is unavailable — cannot remove effects.' };
}

/* ---------- main pass: per selected clip ---------- */

var reGroups = [
  { list: reSeq.videoTracks, qeGet: 'getVideoTrackAt' },
  { list: reSeq.audioTracks, qeGet: 'getAudioTrackAt' }
];
for (var reG = 0; reG < reGroups.length; reG++) {
  var reTracksList = reGroups[reG].list;
  var reGet = reGroups[reG].qeGet;
  var reNT = 0;
  try { reNT = reTracksList.numTracks; } catch (eT) { reNT = 0; }
  for (var reT = 0; reT < reNT; reT++) {
    var reTrack = null;
    try { reTrack = reTracksList[reT]; } catch (eTr) { reTrack = null; }
    if (!reTrack) continue;
    var reLockedTrack = reLocked(reTrack);
    var reN = 0;
    try { reN = reTrack.clips.numItems; } catch (eC) { reN = 0; }
    if (reN < 1) continue;

    /* selection scan on the DOM track comes FIRST, on locked tracks too —
       the honest counters: every selected clip is counted where it lives */
    var reSelOnTrack = [];
    for (var reI = 0; reI < reN; reI++) {
      var reClip = null;
      try { reClip = reTrack.clips[reI]; } catch (eC2) { reClip = null; }
      if (!reClip) continue;
      var reSel = false;
      try { reSel = reClip.isSelected() === true; } catch (eS) { reSel = false; }
      if (!reSel) continue;
      reSelOnTrack.push({ clip: reClip, idx: reI });
    }
    if (reSelOnTrack.length === 0) continue;
    if (reLockedTrack) { reSelLocked += reSelOnTrack.length; continue; }
    reSelClips += reSelOnTrack.length;

    var reQtr = null;
    try { reQtr = reQseq[reGet](reT); } catch (eQ2) { reQtr = null; }
    if (!reQtr) { reNoQe += reSelOnTrack.length; continue; }

    for (var reI2 = 0; reI2 < reSelOnTrack.length; reI2++) {
      var reItem = reSelOnTrack[reI2];
      var reClip2 = reItem.clip;

      var reBefore = -1;
      try { reBefore = reClip2.components.numItems; } catch (eB) { reBefore = -1; }
      var reName = '';
      try { reName = String(reClip2.name); } catch (eN) { reName = ''; }

      var reQclip = null;
      var reStartTicks = NaN;
      try { reStartTicks = Number(reClip2.start.ticks); } catch (eST) { reStartTicks = NaN; }
      if (!isNaN(reStartTicks)) {
        try { reQclip = reQeClipAt(reQtr, reStartTicks, reHalfFrameTicks); } catch (eQ3) { reQclip = null; }
      }
      if (!reQclip) { reSkipped++; continue; }
      var reQname = '';
      try { reQname = String(reQclip.name); } catch (eQ4) { reQname = ''; }
      if (reName !== '' && reQname !== '' && reName !== reQname) {
        /* ordering mismatch between the DOM track and the QE track */
        reSkipped++;
        continue;
      }
      var reCanRemove = false;
      try { reCanRemove = (typeof reQclip.removeEffects === 'function'); } catch (eQ5) { reCanRemove = false; }
      if (!reCanRemove) { reNoQe++; continue; }

      var reGone = false;
      try { reQclip.removeEffects(); reGone = true; } catch (eR) { reGone = false; }
      if (!reGone) { reFailed++; continue; }

      /* verify against the live component count (a fresh DOM read) */
      var reAfter = -1;
      try { reAfter = reTrack.clips[reItem.idx].components.numItems; } catch (eA) { reAfter = -1; }
      if (reBefore >= 0 && reAfter >= 0 && reAfter < reBefore) {
        reCleared++;
        reRemoved += (reBefore - reAfter);
      }
    }
  }
}

/* ---------- report ---------- */

if (reSelClips === 0) {
  if (reSelLocked > 0) {
    return { ok: false, message: 'Remove Effects: the selection is on locked track(s) — unlock them first.' };
  }
  return { ok: false, message: 'Remove Effects: no clips selected on the timeline.' };
}
if (reRemoved === 0) {
  var reMsg = 'Remove Effects: nothing removed.';
  if (reFailed > 0) reMsg += ' ' + reFailed + ' clip(s) failed.';
  if (reNoQe > 0) reMsg += ' ' + reNoQe + ' clip(s) skipped — no removeEffects API.';
  if (reSkipped > 0) reMsg += ' ' + reSkipped + ' clip(s) skipped — QE clip mismatch.';
  if (reSelLocked > 0) reMsg += ' ' + reSelLocked + ' selected clip(s) on locked track(s) not touched.';
  return { ok: false, message: reMsg };
}
var reMsg2 = 'Removed ' + reRemoved + ' effect component(s) from ' + reCleared + ' clip(s).';
if (reFailed > 0) reMsg2 += ' ' + reFailed + ' failed.';
if (reNoQe > 0) reMsg2 += ' ' + reNoQe + ' skipped (no removeEffects API).';
if (reSkipped > 0) reMsg2 += ' ' + reSkipped + ' skipped (QE clip mismatch).';
if (reSelLocked > 0) reMsg2 += ' ' + reSelLocked + ' selected on locked track(s) not touched.';
reMsg2 += ' One undo step per clip.';
return { ok: true, message: reMsg2 };
