/*
 * EffectsFinder — host script (ExtendScript) for Adobe Premiere Pro.
 * Loaded automatically via <ScriptPath> in the CEP panel manifest.
 *
 * Applying effects and transitions is only possible through the undocumented
 * QE DOM (app.enableQE() + qe.project.*). The calls and techniques used are
 * proven by the community and open-source projects (PPro-Panel, pymiere,
 * adobe-premiere-cc-mcp, verified on Premiere Pro 26.x):
 *   - qe.project.getVideoEffectList() / getAudioEffectList() /
 *     getVideoTransitionList() / getAudioTransitionList()  → name arrays;
 *   - qe.project.getVideoEffectByName(n) / getAudioEffectByName(n) /
 *     getVideoTransitionByName(n) / getAudioTransitionByName(n) → object;
 *     for an unknown name Premiere returns an object WITHOUT a name — this
 *     must always be checked (otherwise Cross Dissolve is applied silently);
 *   - qeClip.addVideoEffect(fx) / qeClip.addAudioEffect(fx);
 *   - qeClip.addTransition(fx, atStartBool, durationFramesString) — the third
 *     argument is the duration in FRAMES passed as a STRING (verified on
 *     26.2.2: addTransition(fx, true, '6') → a 6-frame transition);
 *   - transition at an edit point: addTransition on the clip that starts at
 *     the cut — QE centers it on the cut. Scripting cannot see a clicked
 *     edit-point selection (verified on 26.2.2: getSelection()/isSelected()
 *     do not change), so edit targets come from the playhead on targeted
 *     tracks (getPlayerPosition/isTargeted) or from the selection itself
 *     (the start and the end of every selected clip, deduped per track);
 *   - selection: standard DOM, trackItem.isSelected();
 *   - matching a standard clip and a QE item — by start (in ticks).
 *
 * Reply protocol (the panel parses JSON):
 *   '{"ok":true,"data":{...}}'  |  '{"ok":false,"error":"..."}'
 * ExtendScript has no built-in JSON, so a custom serializer is used.
 */

var EF_TICKS_PER_SECOND = 254016000000;

function EF_safeCall(fn) {
  try { return fn(); } catch (e) { return null; }
}

function EF_hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function EF_escapeJson(s) {
  s = String(s);
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    var code = s.charCodeAt(i);
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code < 32) out += ' ';
    else out += ch;
  }
  return out;
}

function EF_json(value) {
  if (value === null || value === undefined) return 'null';
  var t = typeof value;
  if (t === 'number') return isFinite(value) ? String(value) : 'null';
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'string') return '"' + EF_escapeJson(value) + '"';
  if (value instanceof Array) {
    var parts = [];
    for (var i = 0; i < value.length; i++) parts.push(EF_json(value[i]));
    return '[' + parts.join(',') + ']';
  }
  var fields = [];
  for (var key in value) {
    if (!EF_hasOwn(value, key)) continue;
    fields.push('"' + EF_escapeJson(key) + '":' + EF_json(value[key]));
  }
  return '{' + fields.join(',') + '}';
}

function EF_ok(data) { return '{"ok":true,"data":' + EF_json(data || {}) + '}'; }
function EF_err(message) { return '{"ok":false,"error":"' + EF_escapeJson(String(message)) + '"}'; }

function EF_qeSequence() {
  app.enableQE();
  return qe.project.getActiveSequence();
}

function EF_ticksToSeconds(ticks) { return Number(ticks) / EF_TICKS_PER_SECOND; }

/*
 * Extension data folder: %APPDATA%\EffectsFinder (or
 * ~/Library/Application Support/EffectsFinder). Nothing is ever written into
 * the extension folder itself: Premiere checks the ZXP signature on every
 * start, and any write into the bundle breaks the signature — the extension
 * then silently stops loading.
 */
function EF_dataFolder() {
  var folder = new Folder(Folder.userData + "/EffectsFinder");
  if (!folder.exists) {
    try { folder.create(); } catch (e) {}
  }
  return folder;
}

/*
 * Extension folder path, captured while this file is being evaluated
 * ($.fileName is the path of ppro.jsx when it is loaded through $.evalFile —
 * the launcher and the page fallback loader both do that; later evals, e.g. a
 * running command, change $.fileName, so it must be captured once).
 *
 * When Premiere loads the file via <ScriptPath> instead, $.fileName is NOT
 * the script path and the capture comes out empty — EF_extFolder() then
 * resolves the folder from the standard CEP extension locations.
 */
var EF_EXT_FOLDER = (function () {
  try {
    var p = String($.fileName);
    var at = p.lastIndexOf('/jsx/ppro.jsx');
    if (at < 0) at = p.lastIndexOf('\\jsx\\ppro.jsx');
    if (at >= 0) return p.substring(0, at);
  } catch (e) {}
  return '';
})();

/* Standard CEP extension install locations (user first, then machine). */
function EF_extFolderCandidates() {
  var list = [];
  try { list.push(Folder.userData + '/Adobe/CEP/extensions/com.effectsfinder'); } catch (e1) {}
  list.push('C:/Program Files (x86)/Common Files/Adobe/CEP/extensions/com.effectsfinder');
  list.push('C:/Program Files/Common Files/Adobe/CEP/extensions/com.effectsfinder');
  return list;
}

var EF_EXT_FOLDER_RESOLVED = null; /* '' — resolved as missing, string — found */

/* The folder of the installed extension that ships ppro.jsx (read-only:
   commands are read from <ext>/commands/, nothing is ever written there). */
function EF_extFolder() {
  if (EF_EXT_FOLDER_RESOLVED !== null) return EF_EXT_FOLDER_RESOLVED;
  var candidates = EF_extFolderCandidates();
  if (EF_EXT_FOLDER) candidates.unshift(EF_EXT_FOLDER);
  EF_EXT_FOLDER_RESOLVED = '';
  for (var i = 0; i < candidates.length; i++) {
    var p = String(candidates[i] || '');
    if (!p) continue;
    var marker = new File(p + '/jsx/ppro.jsx');
    if (marker.exists) { EF_EXT_FOLDER_RESOLVED = p; break; }
  }
  return EF_EXT_FOLDER_RESOLVED;
}

/* %APPDATA%\EffectsFinder\commands — user-defined commands (created on demand). */
function EF_commandsUserFolder() {
  var folder = new Folder(EF_dataFolder().fsName + "/commands");
  if (!folder.exists) {
    try { folder.create(); } catch (e) {}
  }
  return folder;
}

/*
 * Description of a command file = its first non-empty line when it is a //
 * comment ("// Smart Bins — sort project sources…"). Empty when the file does
 * not follow the convention.
 */
function EF_commandDesc(text) {
  var lines = String(text).split(/\r\n|\n|\r/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/^\s+/, '');
    if (line.length === 0) continue;
    if (line.indexOf('//') === 0) return line.substring(2).replace(/^\s+|\s+$/g, '');
    return '';
  }
  return '';
}

/* Read a UTF-8 text file, strip the BOM; null when missing/unreadable. */
function EF_readTextFile(path) {
  try {
    var f = new File(path);
    if (!f.exists) return null;
    f.encoding = 'UTF-8';
    if (!f.open('r')) return null;
    var txt = String(f.read());
    f.close();
    if (txt.charAt(0) === '\uFEFF') txt = txt.substring(1);
    return txt;
  } catch (e) {
    return null;
  }
}

/*
 * Collect command entries from one folder into out[] ({name, source, desc}).
 * seen{} dedupes across the two folders — the user folder is listed first,
 * so a user file with the same name overrides the built-in one.
 */
function EF_collectCommands(folder, source, seen, out) {
  if (!folder || !folder.exists) return;
  var files = EF_safeCall(function () { return folder.getFiles('*.jsx'); });
  if (!files) return;
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    if (!(f instanceof File)) continue;
    var name = File.decode(String(f.name)).replace(/\.jsx$/i, ''); /* File.name is the URI-encoded last path element in ExtendScript (a space comes back as "%20" — exposed by the "Smart Bins.jsx" rename), so decode it back */
    if (!name || EF_hasOwn(seen, name)) continue;
    seen[name] = true;
    var text = EF_readTextFile(f.fsName);
    out.push({ name: name, source: source, desc: text === null ? '' : EF_commandDesc(text) });
  }
}

/*
 * Premiere version stamp in the cache (db-app.txt). null — file missing or
 * unreadable.
 */
function EF_cacheStamp(folder) {
  var stampFile = new File(folder.fsName + "/db-app.txt");
  if (!stampFile.exists) return null;
  stampFile.encoding = "UTF-8";
  if (!stampFile.open("r")) return null;
  var stamp = String(stampFile.read()).replace(/\s+$/, '');
  stampFile.close();
  return stamp;
}

/*
 * Per-kind cache (db-<kind>.json): a JSON array string, or null.
 */
function EF_readKindCache(folder, kind) {
  var file = new File(folder.fsName + "/db-" + kind + ".json");
  if (!file.exists) return null;
  file.encoding = "UTF-8";
  if (!file.open("r")) return null;
  var text = String(file.read());
  file.close();
  if (text.length < 2) return null;
  return text;
}

/*
 * Find the QE track item whose start matches startSeconds (20 ms tolerance).
 * QE also enumerates gaps between clips (type === 'Empty') — those are skipped.
 */
function EF_qeClipAt(qeTrack, startSeconds) {
  var numItems = 0;
  try { numItems = qeTrack.numItems; } catch (eNum) { return null; }
  for (var i = 0; i < numItems; i++) {
    var item = null;
    try { item = qeTrack.getItemAt(i); } catch (eItem) { item = null; }
    if (!item) continue;
    var type = '';
    try { type = String(item.type); } catch (eType) { type = ''; }
    if (type === 'Empty') continue;
    var ticks = null;
    try { ticks = item.start.ticks; } catch (eStart) { ticks = null; }
    if (ticks === null) continue;
    if (Math.abs(EF_ticksToSeconds(ticks) - startSeconds) < 0.02) return item;
  }
  return null;
}

function EF_kindLabel(kind) {
  if (kind === 'vfx') return 'video effects';
  if (kind === 'afx') return 'audio effects';
  if (kind === 'vtr') return 'video transitions';
  if (kind === 'atr') return 'audio transitions';
  return 'the effect list';
}

/* Selected clips of the active sequence: [{ clip, trackIndex, trackType }] */
function EF_selectedClips(seq) {
  var found = [];
  var groups = [
    { list: seq.videoTracks, type: 'video' },
    { list: seq.audioTracks, type: 'audio' }
  ];
  for (var g = 0; g < groups.length; g++) {
    var tracks = groups[g].list;
    var numTracks = 0;
    try { numTracks = tracks.numTracks; } catch (eT) { numTracks = 0; }
    for (var t = 0; t < numTracks; t++) {
      var clips = tracks[t].clips;
      var numClips = 0;
      try { numClips = clips.numItems; } catch (eC) { numClips = 0; }
      for (var c = 0; c < numClips; c++) {
        var clip = null;
        try { clip = clips[c]; } catch (eCl) { clip = null; }
        if (!clip) continue;
        var selected = false;
        try { selected = clip.isSelected(); } catch (eS) { selected = false; }
        if (selected) found.push({ clip: clip, trackIndex: t, trackType: groups[g].type });
      }
    }
  }
  return found;
}

/* Number of transitions on a track (standard DOM); -1 if unavailable. */
function EF_trackTransitionsCount(seq, trackType, trackIndex) {
  var res = EF_safeCall(function () {
    var track = trackType === 'video' ? seq.videoTracks[trackIndex] : seq.audioTracks[trackIndex];
    if (!track || !track.transitions) return -1;
    return track.transitions.numItems;
  });
  return (typeof res === 'number') ? res : -1;
}

/*
 * Seconds per frame of the sequence (timebase is ticks per frame);
 * 1/25 s as a conservative fallback.
 */
function EF_frameSeconds(seq) {
  var tb = -1;
  try { tb = Number(seq.timebase); } catch (eT) { tb = -1; }
  if (tb > 0) return tb / EF_TICKS_PER_SECOND;
  return 1 / 25;
}

/* Frames per second of the sequence. */
function EF_fps(seq) {
  var fs = EF_frameSeconds(seq);
  if (fs > 0) return 1 / fs;
  return 25;
}

/*
 * addTransition wrapper: the third argument is the duration in FRAMES passed
 * as a string (verified on 26.2.2: addTransition(fx, true, '6') → a 6-frame
 * transition). Without it QE uses its own fixed default duration.
 */
function EF_addTransition(qeClip, fx, atStart, durationFrames) {
  if (durationFrames === null || durationFrames === undefined) {
    qeClip.addTransition(fx, atStart);
  } else {
    qeClip.addTransition(fx, atStart, String(durationFrames));
  }
}

/*
 * Default transition duration in FRAMES, read from the Premiere preferences
 * file (Documents/Adobe/Premiere Pro/<ver>/Profile-<name>/Adobe Premiere Pro
 * Prefs). The file is XML; the relevant keys:
 *   BE.Prefs.DefaultVideoTransitionDuration (+ ...DurationUnit, 0 = frames,
 *     1 = seconds — then the value is seconds);
 *   BE.Prefs.DefaultAudioTransitionDurationInFrames / ...InSeconds (+ ...Unit).
 * null — the file or the keys are unavailable. Note: Premiere flushes the
 * preferences file on exit, so a duration changed in Preferences may be
 * picked up after a restart.
 */

/*
 * Session cache for EF_prefsTransitionFrames. Premiere flushes the
 * preferences file only on exit, so the value cannot change while the app
 * runs — re-reading and regex-parsing the XML on every apply would only
 * block the ExtendScript thread. Keyed by (wantAudio, fps): fps converts
 * seconds to frames. Failures (null) are cached too — they are just as
 * stable within a session.
 */
var EF_prefsDurCache = {};

function EF_prefsTransitionFrames(wantAudio, fps) {
  var key = (wantAudio ? 'a' : 'v') + ':' + fps;
  if (EF_hasOwn(EF_prefsDurCache, key)) return EF_prefsDurCache[key];
  var res = EF_prefsTransitionFramesRead(wantAudio, fps);
  EF_prefsDurCache[key] = res;
  return res;
}

function EF_prefsTransitionFramesRead(wantAudio, fps) {
  try {
    var ppRoot = new Folder(Folder.myDocuments + '/Adobe/Premiere Pro');
    if (!ppRoot.exists) return null;
    var major = parseInt(app.version, 10);
    var entries = ppRoot.getFiles();
    var dirs = [];
    for (var i = 0; i < entries.length; i++) {
      var f = entries[i];
      if (!(f instanceof Folder)) continue;
      var m = String(f.name).match(/^(\d+)\.(\d+)$/);
      if (!m) continue;
      if (parseInt(m[1], 10) !== major) continue;
      dirs.push({ name: String(f.name), minor: parseInt(m[2], 10) });
    }
    dirs.sort(function (a, b) { return b.minor - a.minor; });
    var prefsFile = null;
    for (var d = 0; d < dirs.length && prefsFile === null; d++) {
      var profRoot = new Folder(ppRoot.fsName + '/' + dirs[d].name);
      var profiles = profRoot.getFiles();
      var best = null;
      for (var p = 0; p < profiles.length; p++) {
        var pf = profiles[p];
        if (!(pf instanceof Folder)) continue;
        if (String(pf.name).indexOf('Profile-') !== 0) continue;
        var cand = new File(pf.fsName + '/Adobe Premiere Pro Prefs');
        if (cand.exists && (best === null || cand.modified > best.modified)) best = cand;
      }
      if (best !== null) prefsFile = best;
    }
    if (prefsFile === null) return null;
    prefsFile.encoding = 'UTF-8';
    if (!prefsFile.open('r')) return null;
    var text = prefsFile.read();
    prefsFile.close();
    function tagNum(key) {
      var safeKey = key.replace(/\./g, '\\.');
      var m2 = text.match(new RegExp('<' + safeKey + '>([-0-9.]+)</' + safeKey + '>'));
      return m2 ? parseFloat(m2[1]) : null;
    }
    if (!wantAudio) {
      var vUnit = tagNum('BE.Prefs.DefaultVideoTransitionDurationUnit');
      var vInFrames = tagNum('BE.Prefs.DefaultVideoTransitionDurationInFrames');
      var vInSeconds = tagNum('BE.Prefs.DefaultVideoTransitionDurationInSeconds');
      if (vUnit === 1 && vInSeconds !== null) return Math.round(vInSeconds * fps);
      if (vInFrames !== null && (vUnit === null || vUnit === 0)) return Math.round(vInFrames);
      if (vInSeconds !== null && vUnit === null) return Math.round(vInSeconds * fps);
      var vDur = tagNum('BE.Prefs.DefaultVideoTransitionDuration');
      if (vDur === null) return null;
      if (vUnit === 1) return Math.round(vDur * fps);
      return Math.round(vDur);
    }
    var aUnit = tagNum('BE.Prefs.DefaultAudioTransitionDurationUnit');
    var aFrames = tagNum('BE.Prefs.DefaultAudioTransitionDurationInFrames');
    var aSeconds = tagNum('BE.Prefs.DefaultAudioTransitionDurationInSeconds');
    if (aUnit === 1 && aSeconds !== null) return Math.round(aSeconds * fps);
    if (aFrames !== null) return Math.round(aFrames);
    if (aSeconds !== null) return Math.round(aSeconds * fps);
    return null;
  } catch (e) {
    return null;
  }
}

/*
 * First transition on the track covering cutSeconds (± half a frame):
 * { name, s, e, dSec } or null. dSec — duration in seconds, null if unreadable.
 */
function EF_coveringTransition(seq, trackType, trackIndex, cutSeconds, tol) {
  var res = EF_safeCall(function () {
    var track = trackType === 'video' ? seq.videoTracks[trackIndex] : seq.audioTracks[trackIndex];
    if (!track || !track.transitions) return null;
    var num = track.transitions.numItems;
    for (var i = 0; i < num; i++) {
      var t = track.transitions[i];
      var s = t.start.seconds;
      var e = t.end.seconds;
      if (s <= cutSeconds + tol && e >= cutSeconds - tol) {
        var d = null;
        try { d = t.duration.seconds; } catch (eD) { d = null; }
        return { name: String(t.name), s: s, e: e, dSec: d };
      }
    }
    return null;
  });
  return (res && typeof res === 'object') ? res : null;
}

/*
 * Edit point at cutSeconds on one classic track:
 * { trackType, trackIndex, time, hasLeft, hasRight, leftClip, rightClip, locked }
 * hasLeft — a clip ends at the cut; hasRight — a clip starts at the cut.
 * Locked tracks are reported back so the caller can skip them honestly.
 * null — no edit point on this track at cutSeconds.
 */
function EF_cutOnTrack(seq, trackType, trackIndex, cutSeconds, tol) {
  var track = EF_safeCall(function () {
    return trackType === 'video' ? seq.videoTracks[trackIndex] : seq.audioTracks[trackIndex];
  });
  if (!track) return null;
  var locked = false;
  try { locked = track.isLocked() === true; } catch (eL) { locked = false; }
  var clips = EF_safeCall(function () { return track.clips; });
  if (!clips) return null;
  var num = 0;
  try { num = clips.numItems; } catch (eN) { return null; }
  var left = null;
  var right = null;
  for (var i = 0; i < num; i++) {
    var cl = null;
    try { cl = clips[i]; } catch (eC) { cl = null; }
    if (!cl) continue;
    var s = -1;
    var e = -1;
    try { s = cl.start.seconds; e = cl.end.seconds; } catch (eT) { continue; }
    if (Math.abs(e - cutSeconds) < tol) left = cl;
    if (Math.abs(s - cutSeconds) < tol) right = cl;
  }
  if (!left && !right) return null;
  return {
    trackType: trackType,
    trackIndex: trackIndex,
    time: cutSeconds,
    hasLeft: !!left,
    hasRight: !!right,
    leftClip: left,
    rightClip: right,
    locked: locked
  };
}

/*
 * Edit points of the wanted media kind exactly under the playhead on
 * targeted tracks (isTargeted), top-down. Empty array — the playhead is not
 * on a cut.
 */
function EF_cutTargetsAtPlayhead(seq, wantAudio) {
  var res = [];
  var cut = -1;
  try { cut = seq.getPlayerPosition().seconds; } catch (eP) { return res; }
  var tol = EF_frameSeconds(seq) / 2;
  var tracks = null;
  try { tracks = wantAudio ? seq.audioTracks : seq.videoTracks; } catch (eG) { return res; }
  var type = wantAudio ? 'audio' : 'video';
  var numTracks = 0;
  try { numTracks = tracks.numTracks; } catch (eT2) { numTracks = 0; }
  for (var t = 0; t < numTracks; t++) {
    var targeted = false;
    try { targeted = tracks[t].isTargeted() === true; } catch (eTG) { targeted = false; }
    if (!targeted) continue;
    var cut1 = EF_cutOnTrack(seq, type, t, cut, tol);
    if (cut1) res.push(cut1);
  }
  return res;
}

/*
 * Edit points touched by the selection: the start and the end of every
 * selected clip, deduped per track (two adjacent selected clips share their
 * joint — one cut, not two). A block of N adjacent clips therefore yields
 * N+1 cuts (the head of the first + every joint + the tail of the last); a
 * single clip yields its start and its end. Returns the same cut shape as
 * EF_cutOnTrack (no track scan needed: every boundary of a selected clip is
 * an edit point by definition; QE centers the transition on the cut either
 * way). isLocked() is read once per track.
 */
function EF_cutsFromSelection(seq, targets, tol) {
  var byTrack = {};
  for (var m = 0; m < targets.length; m++) {
    var s = -1;
    var e = -1;
    try { s = targets[m].clip.start.seconds; e = targets[m].clip.end.seconds; } catch (eT) { continue; }
    var key = targets[m].trackType + targets[m].trackIndex;
    if (!EF_hasOwn(byTrack, key)) {
      byTrack[key] = { type: targets[m].trackType, index: targets[m].trackIndex, times: [] };
    }
    if (s >= 0) byTrack[key].times.push({ t: s, leftClip: null, rightClip: targets[m].clip });
    if (e >= 0) byTrack[key].times.push({ t: e, leftClip: targets[m].clip, rightClip: null });
  }
  var cuts = [];
  for (var key2 in byTrack) {
    if (!EF_hasOwn(byTrack, key2)) continue;
    var info = byTrack[key2];
    info.times.sort(function (a, b) { return a.t - b.t; });
    /* Dedup within the track: a merged cut keeps both clips when the joint
       of two adjacent selected clips produced the two neighbours. */
    var merged = [];
    for (var i = 0; i < info.times.length; i++) {
      var cur = info.times[i];
      var last = merged.length ? merged[merged.length - 1] : null;
      if (last !== null && Math.abs(cur.t - last.time) < tol) {
        if (!last.leftClip && cur.leftClip) { last.leftClip = cur.leftClip; last.hasLeft = true; }
        if (!last.rightClip && cur.rightClip) { last.rightClip = cur.rightClip; last.hasRight = true; }
      } else {
        merged.push({
          trackType: info.type,
          trackIndex: info.index,
          time: cur.t,
          hasLeft: !!cur.leftClip,
          hasRight: !!cur.rightClip,
          leftClip: cur.leftClip,
          rightClip: cur.rightClip,
          locked: false
        });
      }
    }
    if (merged.length === 0) continue;
    var locked = false;
    try {
      var track = info.type === 'video' ? seq.videoTracks[info.index] : seq.audioTracks[info.index];
      locked = track.isLocked() === true;
    } catch (eL) { locked = false; }
    for (var j = 0; j < merged.length; j++) merged[j].locked = locked;
    cuts = cuts.concat(merged);
  }
  return cuts;
}

/*
 * Transition object by kind. An unknown name returns an object without a
 * name — the caller must check it (otherwise Cross Dissolve is applied
 * silently).
 */
function EF_transitionByName(kind, name) {
  if (kind === 'vtr') return EF_safeCall(function () { return qe.project.getVideoTransitionByName(name); });
  return EF_safeCall(function () { return qe.project.getAudioTransitionByName(name); });
}

/*
 * Add one transition at an edit point. When a clip starts at the cut, the
 * transition goes on that (right) clip with atStart=true and QE centers it
 * on the cut; otherwise (end of a track) it goes on the left clip with
 * atStart=false. Verified by the transition covering the cut afterwards
 * (by name) plus the classic counter delta — this also reports an honest
 * failure when Premiere silently replaced nothing.
 */
function EF_applyTransitionAtCut(seq, qeSeq, fx, cut, tol, durationFrames, fps, qeTrackCache) {
  var fxName = '';
  try { fxName = String(fx.name); } catch (eN) { fxName = ''; }
  var before = EF_trackTransitionsCount(seq, cut.trackType, cut.trackIndex);
  var coverBefore = EF_coveringTransition(seq, cut.trackType, cut.trackIndex, cut.time, tol);

  /* One QE track lookup per track per apply, not per cut. */
  var cacheKey = cut.trackType + cut.trackIndex;
  var qeTrack = null;
  if (qeTrackCache && EF_hasOwn(qeTrackCache, cacheKey)) {
    qeTrack = qeTrackCache[cacheKey];
  } else {
    qeTrack = (cut.trackType === 'video')
      ? qeSeq.getVideoTrackAt(cut.trackIndex)
      : qeSeq.getAudioTrackAt(cut.trackIndex);
    if (qeTrackCache) qeTrackCache[cacheKey] = qeTrack;
  }
  if (!qeTrack) return { ok: false, unverified: false, reason: 'QE track not found.' };

  var qeClip = null;
  var atStart = false;
  if (cut.hasRight) {
    qeClip = EF_qeClipAt(qeTrack, cut.rightClip.start.seconds);
    atStart = true;
  } else if (cut.hasLeft) {
    qeClip = EF_qeClipAt(qeTrack, cut.leftClip.start.seconds);
    atStart = false;
  }
  if (!qeClip) return { ok: false, unverified: false, reason: 'QE clip not found at the edit point.' };

  var hasAdd = false;
  try { hasAdd = typeof qeClip.addTransition === 'function'; } catch (eA) { hasAdd = false; }
  if (!hasAdd) return { ok: false, unverified: false, durationMatched: null, reason: 'addTransition is unavailable.' };

  EF_addTransition(qeClip, fx, atStart, durationFrames);

  /* Transitions may appear with a delay. Poll briefly instead of a fixed
     sleep: an immediate first check, then every ~60 ms up to ~1.2 s — the
     success path usually finishes in one or two steps, a failure is still
     bounded. */
  var coverAfter = EF_coveringTransition(seq, cut.trackType, cut.trackIndex, cut.time, tol);
  if (coverAfter === null || coverAfter.name !== fxName) {
    for (var wait = 0; wait < 20; wait++) {
      try { $.sleep(60); } catch (eSl) {}
      coverAfter = EF_coveringTransition(seq, cut.trackType, cut.trackIndex, cut.time, tol);
      if (coverAfter !== null && coverAfter.name === fxName) break;
    }
  }

  var after = EF_trackTransitionsCount(seq, cut.trackType, cut.trackIndex);
  if (coverAfter === null || coverAfter.name !== fxName) {
    return { ok: false, unverified: false, durationMatched: null, reason: 'the transition did not appear at the edit point' };
  }
  var durationMatched = null;
  if (durationFrames !== null && durationFrames !== undefined && coverAfter.dSec !== null && fps > 0) {
    durationMatched = Math.abs(coverAfter.dSec - durationFrames / fps) <= 0.5 / fps + 0.001;
  }
  if (before >= 0 && after >= 0) {
    var delta = after - before;
    if (delta === 1 || (delta === 0 && coverBefore !== null)) {
      return { ok: true, unverified: false, durationMatched: durationMatched, reason: '' };
    }
    return { ok: false, unverified: false, durationMatched: durationMatched, reason: 'unexpected transition count change' };
  }
  /* Counter unavailable — the requested name covering the cut is the only
     proof we can get. */
  return { ok: true, unverified: true, durationMatched: durationMatched, reason: '' };
}

/*
 * Transition mode with no clips selected: apply at the edit point(s) under
 * the playhead on targeted tracks — mirrors the native Ctrl+D behavior.
 * In Trim mode the playhead always sits on the edited cut, so the trim flow
 * is covered too.
 */
function EF_applyAtEdit(kind, name, seq) {
  var qeSeq = EF_qeSequence();
  if (!qeSeq) return EF_err('QE DOM is unavailable (qe.project.getActiveSequence).');

  var fx = EF_transitionByName(kind, name);
  if (!fx) return EF_err('"' + name + '" not found in ' + EF_kindLabel(kind) + '.');
  var fxName = '';
  try { fxName = String(fx.name); } catch (eN) { fxName = ''; }
  if (fxName.length === 0) {
    return EF_err('"' + name + '" not found in ' + EF_kindLabel(kind) + ' (the name must exactly match the Premiere list).');
  }

  var tol = EF_frameSeconds(seq) / 2;
  var fps = EF_fps(seq);
  var durationFrames = EF_prefsTransitionFrames(kind === 'atr', fps);
  var cuts = EF_cutTargetsAtPlayhead(seq, kind === 'atr');
  if (cuts.length === 0) {
    return EF_err('No edit point under the playhead. Place the playhead exactly on a cut between clips, or select clips first.');
  }

  var applied = 0;
  var failed = 0;
  var skippedLocked = 0;
  var verified = true;
  var durationMatchedAny = false;
  var durationMatchedAll = true;
  var firstReason = '';
  var qeTrackCache = {};
  for (var i = 0; i < cuts.length; i++) {
    var cut = cuts[i];
    if (cut.locked) { skippedLocked++; continue; }
    var r = EF_applyTransitionAtCut(seq, qeSeq, fx, cut, tol, durationFrames, fps, qeTrackCache);
    if (r.ok) {
      applied++;
      if (r.unverified) verified = false;
      if (r.durationMatched === false) durationMatchedAll = false;
      if (r.durationMatched === true) durationMatchedAny = true;
    } else {
      failed++;
      if (!firstReason) firstReason = r.reason;
    }
  }

  if (applied > 0) {
    return EF_ok({
      applied: applied,
      failed: failed,
      skippedByType: 0,
      skippedLocked: skippedLocked,
      name: fxName,
      kind: kind,
      verified: verified,
      durationFrames: durationFrames,
      durationMatched: (durationFrames === null || durationFrames === undefined) ? null : (durationMatchedAll ? (durationMatchedAny ? true : null) : false),
      mode: 'edit'
    });
  }
  var extra = firstReason ? ' (' + firstReason + ')' : '';
  return EF_err('Premiere did not apply "' + fxName + '" (' + failed + ' edit point(s))' + extra +
    '. Possible causes: no free frames (handles) for the transition, a locked track, or a QE DOM limitation.');
}

$._EFF_ = {

  version: '0.8.6',

  ping: function () {
    try {
      return EF_ok({ version: this.version, appVersion: String(app.version) });
    } catch (e) {
      return EF_err(e.toString());
    }
  },

  /*
   * Full list of effects and transitions installed in this Premiere.
   * Names are returned exactly as getXXXByName expects them
   * (i.e. correct for any UI locale).
   */
  /*
   * Effect list. Enumerating through QE takes tens of seconds on some
   * Premiere builds, therefore:
   *   - read the per-kind cache (db-<kind>.json) — instant;
   *   - if there is no cache, the page requests kinds (listKind) and gets
   *     results as they become ready;
   *   - a cache from a previous Premiere version (db-app.txt) is not thrown
   *     away: it is returned with stale:true — the page shows it and quietly
   *     rebuilds the database;
   *   - a full reset happens only via "refresh" (resetCache).
   */
  getDatabase: function () {
    try {
      var folder = EF_dataFolder();
      var appVersion = String(app.version);
      var stamp = EF_cacheStamp(folder);
      if (stamp === null) return EF_ok({ missing: true });

      var parts = [];
      var order = ['vfx', 'afx', 'vtr', 'atr'];
      for (var i = 0; i < order.length; i++) {
        var text = EF_readKindCache(folder, order[i]);
        if (text === null) return EF_ok({ missing: true });
        parts.push('"' + order[i] + '":' + text);
      }

      var payload = '{"app":"' + EF_escapeJson(appVersion) + '","kinds":{' + parts.join(",") + '}}';
      return EF_ok({ json: payload, stale: stamp !== appVersion });
    } catch (e) {
      return EF_err('Effect list cache: ' + e.toString());
    }
  },

  /* One effect kind: a fresh cache answers instantly; otherwise enumerate
     through QE, return the names and store them in the cache. An EMPTY
     enumeration is a host anomaly (no Premiere kind is legitimately empty;
     leancoderkavy reported getVideoTransitionList() coming back empty on
     some PPro 2026 hosts) — it is refused and NOT cached, so a stale cache
     survives instead of an empty list stamped as fresh. */
  listKind: function (kind) {
    try {
      var folder = EF_dataFolder();
      /* A fresh kind cache answers instantly — QE is not started at all. */
      if (EF_cacheStamp(folder) === String(app.version)) {
        var cached = EF_readKindCache(folder, kind);
        if (cached !== null) return EF_ok({ kind: kind, namesJson: cached, cached: true });
      }

      app.enableQE();
      var list = null;
      if (kind === 'vfx') list = EF_safeCall(function () { return qe.project.getVideoEffectList(); });
      else if (kind === 'afx') list = EF_safeCall(function () { return qe.project.getAudioEffectList(); });
      else if (kind === 'vtr') list = EF_safeCall(function () { return qe.project.getVideoTransitionList(); });
      else if (kind === 'atr') list = EF_safeCall(function () { return qe.project.getAudioTransitionList(); });

      var names = [];
      if (list && list.length) {
        for (var i = 0; i < list.length; i++) {
          var name = String(list[i]);
          if (name.length > 0) names.push(name);
        }
      }

      if (names.length === 0) {
        return EF_err('listKind(' + kind + '): enumeration returned an empty list — possible host API change; the cache was not updated');
      }

      try {
        var writer = new File(folder.fsName + "/db-" + kind + ".json");
        writer.encoding = "UTF-8";
        if (writer.open("w")) {
          writer.write(EF_json(names));
          writer.close();
        }
        var stamp = new File(folder.fsName + "/db-app.txt");
        stamp.encoding = "UTF-8";
        if (stamp.open("w")) {
          stamp.write(String(app.version));
          stamp.close();
        }
      } catch (eWrite) { /* cache is not critical */ }

      return EF_ok({ kind: kind, names: names });
    } catch (e) {
      return EF_err('listKind(' + kind + '): ' + e.toString());
    }
  },

  /* Cache reset (the "refresh" button). */
  resetCache: function () {
    try {
      var folder = EF_dataFolder();
      var names = ["db-app.txt", "db-vfx.json", "db-afx.json", "db-vtr.json", "db-atr.json"];
      for (var i = 0; i < names.length; i++) {
        try {
          var file = new File(folder.fsName + "/" + names[i]);
          if (file.exists) file.remove();
        } catch (e) { /* ignore */ }
      }
      return EF_ok({ cleared: true });
    } catch (e) {
      return EF_err(e.toString());
    }
  },
  /*
   * Panel settings (favorites, recents, filters) — one file shared by all
   * panel windows. Returns a JSON string; the panel parses it.
   */
  loadPrefs: function () {
    try {
      var f = new File(EF_dataFolder().fsName + "/prefs.json");
      if (!f.exists) return EF_ok({ json: null });
      f.encoding = "UTF-8";
      if (!f.open("r")) return EF_err('Failed to open prefs.json');
      var txt = f.read();
      f.close();
      return EF_ok({ json: String(txt) });
    } catch (e) {
      return EF_err('prefs: ' + e.toString());
    }
  },

  /* Current combo from hotkey.txt — shown by the settings panel.
     slot 2 is the command hotkey (hotkey2.txt). */
  getHotkeyText: function (slot) {
    try {
      var name = (Number(slot) === 2) ? "/hotkey2.txt" : "/hotkey.txt";
      var f = new File(EF_dataFolder().fsName + name);
      if (!f.exists) return EF_ok({ text: '' });
      f.encoding = "UTF-8";
      if (!f.open("r")) return EF_ok({ text: '' });
      var txt = String(f.read());
      f.close();
      return EF_ok({ text: txt.split("\n")[0].replace(/^\s+|\s+$/g, '') });
    } catch (e) {
      return EF_err('hotkey: ' + e.toString());
    }
  },

  /* Save the hotkey combo (for the CEP panel mode: it takes effect after
     Premiere restarts — the native window re-registers it).
     slot 2 is the command hotkey (hotkey2.txt). */
  saveHotkeyText: function (text, slot) {
    try {
      var name = (Number(slot) === 2) ? "/hotkey2.txt" : "/hotkey.txt";
      var f = new File(EF_dataFolder().fsName + name);
      f.encoding = "UTF-8";
      if (!f.open("w")) return EF_err("Failed to write " + name);
      f.write(String(text) + "\n");
      f.close();
      return EF_ok({ saved: true });
    } catch (e) {
      return EF_err("hotkey: " + e.toString());
    }
  },

  savePrefs: function (jsonText) {
    try {
      var f = new File(EF_dataFolder().fsName + "/prefs.json");
      f.encoding = "UTF-8";
      if (!f.open("w")) return EF_err('Failed to write prefs.json');
      f.write(String(jsonText));
      f.close();
      return EF_ok({ saved: true });
    } catch (e) {
      return EF_err('prefs: ' + e.toString());
    }
  },

  /*
   * Commands (the ` mode in the search window). A command is a .jsx file:
   *   - built-in ones ship in <extension>/commands/;
   *   - user ones live in %APPDATA%\EffectsFinder\commands\ and override
   *     built-ins with the same name.
   * A file's first non-empty // comment line is its description for the UI.
   * listCommands re-reads both folders on every call (they are tiny).
   */
  listCommands: function () {
    try {
      var out = [];
      var seen = {};
      EF_collectCommands(EF_commandsUserFolder(), 'user', seen, out);
      var extFolder = EF_extFolder();
      if (extFolder) {
        EF_collectCommands(new Folder(extFolder + '/commands'), 'builtin', seen, out);
      }
      out.sort(function (a, b) {
        var an = a.name.toLowerCase();
        var bn = b.name.toLowerCase();
        if (an < bn) return -1;
        if (an > bn) return 1;
        return 0;
      });
      return EF_ok({ commands: out, extFolder: extFolder });
    } catch (e) {
      return EF_err('listCommands: ' + e.toString());
    }
  },

  /*
   * Run a command by name: read its .jsx, wrap the body into an anonymous
   * function (so the body may use `return`) and eval it. The return value is
   * normalized: {ok:boolean, message:string} per contract, a plain string, or
   * nothing. Only the two command folders are read; path tricks in the name
   * are rejected.
   */
  runCommand: function (rawName) {
    try {
      var name = String(rawName === undefined || rawName === null ? '' : rawName);
      if (!name.length || name.length > 100 ||
          /[\\\/:*?"<>|]/.test(name) || name.charAt(0) === '.') {
        return EF_err('Invalid command name: "' + name + '"');
      }

      var userPath = EF_commandsUserFolder().fsName + '/' + name + '.jsx';
      var text = EF_readTextFile(userPath);
      var source = 'user';
      if (text === null) {
        var extFolder = EF_extFolder();
        if (extFolder) {
          text = EF_readTextFile(extFolder + '/commands/' + name + '.jsx');
          source = 'builtin';
        }
      }
      if (text === null) {
        return EF_err('Command not found: "' + name + '" (looked in %APPDATA%\\EffectsFinder\\commands' +
          (EF_extFolder() ? ' and <extension>\\commands' : '') + ')');
      }

      var rcWrapped = '(function(){' + text + '\n})()';
      var rcRes;
      try {
        rcRes = eval(rcWrapped);
      } catch (eRun) {
        var where = '';
        try { if (eRun.line) where = ' (line ' + eRun.line + ')'; } catch (eL) {}
        return EF_err('Command "' + name + '" failed: ' + (eRun.message || eRun.toString()) + where);
      }

      var rcOk = true;
      var rcMessage = '';
      if (rcRes === undefined || rcRes === null) {
        rcOk = true;
      } else if (typeof rcRes === 'string') {
        rcMessage = rcRes;
      } else if (typeof rcRes === 'object') {
        if (typeof rcRes.ok === 'boolean') rcOk = rcRes.ok;
        if (typeof rcRes.message === 'string') rcMessage = rcRes.message;
        else if (typeof rcRes.error === 'string') {
          rcMessage = rcRes.error;
          if (typeof rcRes.ok !== 'boolean') rcOk = false;
        }
      }
      if (!rcOk) return EF_err(rcMessage || ('Command "' + name + '" failed.'));
      return EF_ok({ name: name, source: source, message: rcMessage });
    } catch (e) {
      return EF_err('runCommand: ' + e.toString());
    }
  },

  /*
   * Apply an effect or a transition.
   * kind: 'vfx' | 'afx' | 'vtr' | 'atr'. The atStart argument is ignored for
   * transitions. Transitions with no clips selected go to the edit point(s)
   * under the playhead on targeted tracks (native Ctrl+D behavior); with
   * clips selected, a transition goes to every edit point the selection
   * touches — the start and the end of each selected clip, deduped per
   * track (the joint of two adjacent selected clips is one cut).
   */
  apply: function (kind, name, atStart) {
    try {
      var seq = app.project ? app.project.activeSequence : null;
      if (!seq) {
        return EF_err('No active sequence. Open a timeline and select a clip.');
      }

      var selected = EF_selectedClips(seq);
      var isTransition = (kind === 'vtr' || kind === 'atr');
      if (selected.length === 0) {
        /* No clips selected: for transitions, apply at the edit point under
           the playhead on targeted tracks (native Ctrl+D behavior). Effects
           still require a selected clip. */
        if (!isTransition) {
          return EF_err('No clips selected on the timeline.');
        }
        return EF_applyAtEdit(kind, name, seq);
      }

      var fps = EF_fps(seq);
      var durationFrames = null;
      if (isTransition) {
        durationFrames = EF_prefsTransitionFrames(kind === 'atr', fps);
      }

      var wantAudio = (kind === 'afx' || kind === 'atr');
      var targets = [];
      var skippedByType = 0;
      for (var i = 0; i < selected.length; i++) {
        if ((selected[i].trackType === 'audio') === wantAudio) {
          targets.push(selected[i]);
        } else {
          skippedByType++;
        }
      }
      if (targets.length === 0) {
        return EF_err(wantAudio
          ? 'Only video clips are selected: an audio ' + (kind === 'atr' ? 'transition' : 'effect') + ' applies to audio clips.'
          : 'Only audio clips are selected: a video ' + (kind === 'vtr' ? 'transition' : 'effect') + ' applies to video clips.');
      }

      var qeSeq = EF_qeSequence();
      if (!qeSeq) return EF_err('QE DOM is unavailable (qe.project.getActiveSequence).');

      var fx = null;
      if (kind === 'vfx') fx = EF_safeCall(function () { return qe.project.getVideoEffectByName(name); });
      else if (kind === 'afx') fx = EF_safeCall(function () { return qe.project.getAudioEffectByName(name); });
      else if (kind === 'vtr') fx = EF_safeCall(function () { return qe.project.getVideoTransitionByName(name); });
      else if (kind === 'atr') fx = EF_safeCall(function () { return qe.project.getAudioTransitionByName(name); });
      else return EF_err('Unknown kind: ' + kind);

      if (!fx) return EF_err('"' + name + '" not found in ' + EF_kindLabel(kind) + '.');

      /* Important QE quirk: for an unknown name an object without a name is
         returned, and applying it silently yields Cross Dissolve. Check it. */
      var fxName = '';
      try { fxName = String(fx.name); } catch (eN) { fxName = ''; }
      if (fxName.length === 0) {
        return EF_err('"' + name + '" not found in ' + EF_kindLabel(kind) + ' (the name must exactly match the Premiere list).');
      }

      var applied = 0;
      var failed = 0;
      var verified = true;
      var skippedLocked = 0;
      var durationMatchedAny = false;
      var durationMatchedAll = true;
      var firstReason = '';

      if (isTransition) {
        /* Selection mode: the transition goes to every edit point the
           selection touches — the start and the end of each selected clip,
           deduped per track (a block of N adjacent clips gets N+1 cuts: the
           head of the first + every joint + the tail of the last; a single
           clip gets its start and its end). The atStart argument is not
           used for transitions anymore. */
        var tol = EF_frameSeconds(seq) / 2;
        var cuts = EF_cutsFromSelection(seq, targets, tol);
        if (cuts.length === 0) {
          return EF_err('Could not read the boundaries of the selected clips.');
        }
        var qeTrackCache = {};
        for (var m = 0; m < cuts.length; m++) {
          var cut = cuts[m];
          if (cut.locked) { skippedLocked++; continue; }
          var r = EF_applyTransitionAtCut(seq, qeSeq, fx, cut, tol, durationFrames, fps, qeTrackCache);
          if (r.ok) {
            applied++;
            if (r.unverified) verified = false;
            if (r.durationMatched === false) durationMatchedAll = false;
            if (r.durationMatched === true) durationMatchedAny = true;
          } else {
            failed++;
            if (!firstReason) firstReason = r.reason;
          }
        }
      } else {
        for (var e = 0; e < targets.length; e++) {
          var t2 = targets[e];
          var before2 = -1;
          try { before2 = t2.clip.components.numItems; } catch (eB) { before2 = -1; }

          var qeTrack2 = t2.trackType === 'video'
            ? qeSeq.getVideoTrackAt(t2.trackIndex)
            : qeSeq.getAudioTrackAt(t2.trackIndex);
          var qeClip2 = EF_qeClipAt(qeTrack2, t2.clip.start.seconds);
          if (!qeClip2) { failed++; continue; }

          var addWorked = false;
          if (kind === 'vfx') {
            try { qeClip2.addVideoEffect(fx); addWorked = true; } catch (eV) { addWorked = false; }
          } else {
            try { qeClip2.addAudioEffect(fx); addWorked = true; } catch (eA2) { addWorked = false; }
          }
          if (!addWorked) { failed++; continue; }

          var after2 = -1;
          try { after2 = t2.clip.components.numItems; } catch (eA3) { after2 = -1; }
          if (before2 < 0 || after2 < 0) {
            applied++; /* component count unavailable — count the attempt as successful */
            verified = false;
          } else if (after2 > before2) {
            applied++;
          } else {
            /* Premiere accepted the call, but the effect did not attach. */
            failed++;
          }
        }
      }

      if (applied > 0) {
        return EF_ok({
          applied: applied,
          failed: failed,
          skippedByType: skippedByType,
          skippedLocked: skippedLocked,
          name: fxName,
          kind: kind,
          verified: verified,
          durationFrames: durationFrames,
          durationMatched: (isTransition && durationFrames !== null && durationFrames !== undefined)
            ? (durationMatchedAll ? (durationMatchedAny ? true : null) : false)
            : null,
          mode: isTransition ? 'selection' : 'clips'
        });
      }

      if (isTransition) {
        var extra = firstReason ? ' (' + firstReason + ')' : '';
        return EF_err('Premiere did not apply "' + fxName + '" (' + failed + ' edit point(s))' + extra +
          '. Possible causes: no free frames (handles) for the transition, a locked track, or a QE DOM limitation.');
      }
      return EF_err('Premiere did not apply "' + fxName + '" (' + failed + ' clip(s)). ' +
        'Possible causes: a locked track, or a QE DOM limitation.');
    } catch (e) {
      return EF_err('ExtendScript error: ' + e.toString());
    }
  },

  /*
   * Diagnostics for support: version, presence of QE audio methods,
   * full list of qe.project methods (reflect).
   */
  diagnostics: function () {
    try {
      app.enableQE();
      var names = [];
      var methods = EF_safeCall(function () { return qe.project.reflect.methods; });
      if (methods) {
        for (var i = 0; i < methods.length; i++) {
          var nm = '';
          try { nm = String(methods[i].name); } catch (eN) { nm = ''; }
          if (nm.length) names.push(nm);
        }
      }
      return EF_ok({
        appVersion: String(app.version),
        build: String(app.build),
        hasGetAudioTransitionList: (typeof qe.project.getAudioTransitionList === 'function'),
        hasGetAudioTransitionByName: (typeof qe.project.getAudioTransitionByName === 'function'),
        hasGetAudioEffectList: (typeof qe.project.getAudioEffectList === 'function'),
        qeProjectMethods: names
      });
    } catch (e) {
      return EF_err(e.toString());
    }
  }
};
