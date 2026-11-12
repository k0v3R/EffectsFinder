// Close Gaps — close the gaps between clips on every selected track by shifting the following clips left.
/*
 * Built-in EffectsFinder command. On each unlocked track (video or audio)
 * that has at least one selected clip, every gap BETWEEN clips is closed:
 * each following clip is moved left to butt against the end of the previous
 * one. The first clip anchors the walk — a gap before it (track head) stays.
 * Each selected track closes independently; linked tracks are never touched
 * unless they have their own selection.
 *
 * The recipe was probed live on Premiere 26.2.2 through the bridge mailbox:
 *  - trackItem.move(Time) on 26.2.2 is a RELATIVE shift: start += arg and
 *    end += arg (a move to an "absolute" target landed at start + target) —
 *    the command therefore passes the negative gap delta and verifies the
 *    resulting span by re-reading track.clips[i];
 *  - negative deltas work; the move does not ripple or shift other clips
 *    (verified with before/after span snapshots);
 *  - getLinkedItems() returns null for clips without counterparts;
 *  - seq.selection READ throws TypeError on 26.2.2 — selection is detected
 *    per clip with isSelected() (a function);
 *  - track.isLocked is a METHOD (isLocked(), not a property);
 *  - no QE DOM and no createNewSequence involved (createNewSequence opens
 *    the modal New Sequence dialog on 26.2.2).
 *
 * Known limits: one undo step per moved clip (no beginTransaction on
 * 26.2.2); transitions sitting at the moved boundaries are not adjusted —
 * run Remove Transitions afterwards if they get in the way.
 */

var cgMoved = 0;
var cgGaps = 0;
var cgFailed = 0;
var cgOverlaps = 0;
var cgTracks = 0;
var cgSelClips = 0;
var cgSkipped = 0;

function cgLocked(track) {
  try { return track.isLocked() === true; } catch (eL) { return false; }
}

/* A Time object carrying ticks (the only probed move() argument form). */
function cgTime(ticks) {
  var t = new Time();
  t.ticks = String(ticks);
  return t;
}

/* ---------- guards ---------- */

if (typeof app === 'undefined' || !app.project) {
  return { ok: false, message: 'Close Gaps: no project open.' };
}
var cgSeq = app.project.activeSequence;
if (!cgSeq) {
  return { ok: false, message: 'Close Gaps: no active sequence.' };
}

/* ---------- main pass: per track with a selection, walk clips left to right ---------- */

var cgGroups = [
  { list: cgSeq.videoTracks, type: 'video' },
  { list: cgSeq.audioTracks, type: 'audio' }
];
for (var cgG = 0; cgG < cgGroups.length; cgG++) {
  var cgTracksList = cgGroups[cgG].list;
  var cgNT = 0;
  try { cgNT = cgTracksList.numTracks; } catch (eT) { cgNT = 0; }
  for (var cgT = 0; cgT < cgNT; cgT++) {
    var cgTrack = null;
    try { cgTrack = cgTracksList[cgT]; } catch (eTr) { cgTrack = null; }
    if (!cgTrack || cgLocked(cgTrack)) continue;

    var cgN = 0;
    try { cgN = cgTrack.clips.numItems; } catch (eC) { cgN = 0; }
    if (cgN < 1) continue; /* the walk below simply does not run for a single clip */

    /* selection check + span snapshot (ticks; moves do not shift other clips,
       so the snapshot stays valid for the whole walk) */
    var cgSpans = [];
    var cgHasSel = false;
    var cgReadable = true;
    for (var cgI = 0; cgI < cgN; cgI++) {
      var cgClip = null;
      try { cgClip = cgTrack.clips[cgI]; } catch (eC2) { cgClip = null; }
      if (!cgClip) { cgReadable = false; break; }
      var cgSel = false;
      try { cgSel = cgClip.isSelected() === true; } catch (eS) { cgSel = false; }
      if (cgSel) { cgHasSel = true; cgSelClips++; }
      var cgS = NaN, cgE = NaN;
      try { cgS = Number(cgClip.start.ticks); } catch (eS2) {}
      try { cgE = Number(cgClip.end.ticks); } catch (eS3) {}
      if (isNaN(cgS) || isNaN(cgE)) { cgReadable = false; break; }
      cgSpans.push([cgS, cgE]);
    }
    if (!cgReadable) { cgSkipped++; continue; }
    if (!cgHasSel) continue;

    var cgCursor = cgSpans[0][1];
    var cgTrackMoved = 0;
    for (var cgI2 = 1; cgI2 < cgN; cgI2++) {
      var cgS2 = cgSpans[cgI2][0];
      var cgE2 = cgSpans[cgI2][1];
      var cgDur = cgE2 - cgS2;
      if (cgS2 > cgCursor) {
        /* a gap: shift the clip left by the gap size (move() is relative) */
        var cgDelta = cgCursor - cgS2;
        var cgOk = false;
        try {
          var cgTarget = cgTrack.clips[cgI2];
          if (cgTarget && typeof cgTarget.move === 'function') {
            cgTarget.move(cgTime(cgDelta));
            cgOk = true;
          }
        } catch (eM) { cgOk = false; }
        var cgNewS = NaN;
        try { cgNewS = Number(cgTrack.clips[cgI2].start.ticks); } catch (eV) {}
        if (cgOk && cgNewS === cgCursor) {
          cgMoved++;
          cgGaps++;
          cgTrackMoved++;
          cgSpans[cgI2][0] = cgNewS;
          cgSpans[cgI2][1] = cgCursor + cgDur;
          cgCursor = cgSpans[cgI2][1];
        } else {
          /* a silent no-op or a throw: keep the original span, do not trust it */
          cgFailed++;
          cgCursor = isNaN(cgNewS) ? cgE2 : (cgNewS + cgDur);
        }
      } else if (cgS2 < cgCursor) {
        /* already overlapping the previous content: leave it alone */
        cgOverlaps++;
        if (cgE2 > cgCursor) cgCursor = cgE2;
      } else {
        cgCursor = cgCursor + cgDur;
      }
    }
    if (cgTrackMoved > 0) cgTracks++;
  }
}

/* ---------- report ---------- */

if (cgSelClips === 0) {
  return { ok: false, message: 'Close Gaps: no clips selected on the timeline.' };
}
if (cgGaps === 0) {
  var cgMsg = 'Close Gaps: nothing to close.';
  if (cgFailed > 0) cgMsg += ' ' + cgFailed + ' move(s) failed.';
  if (cgSkipped > 0) cgMsg += ' ' + cgSkipped + ' track(s) skipped — unreadable spans.';
  return { ok: false, message: cgMsg };
}
var cgMsg2 = 'Closed ' + cgGaps + ' gap(s) on ' + cgTracks + ' track(s).';
if (cgFailed > 0) cgMsg2 += ' ' + cgFailed + ' move(s) failed.';
if (cgOverlaps > 0) cgMsg2 += ' ' + cgOverlaps + ' overlap(s) left as is.';
if (cgSkipped > 0) cgMsg2 += ' ' + cgSkipped + ' track(s) skipped — unreadable spans.';
cgMsg2 += ' One undo step per moved clip.';
return { ok: true, message: cgMsg2 };
