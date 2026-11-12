'use strict';
/*
 * EffectsFinder Close Gaps command tests (com.effectsfinder/commands/Close Gaps.jsx).
 * The real command body runs against a Node mock of the Premiere API whose
 * behaviour mirrors the live-probed 26.2.2 facts (bridge mailbox, 2026-11-09):
 *  - trackItem.move(Time) is a RELATIVE shift: start += arg, end += arg
 *    (a move to an "absolute" target landed at start + target on 26.2.2);
 *  - the move does not ripple or shift other clips;
 *  - seq.selection READ throws TypeError — selection comes from per-clip
 *    isSelected();
 *  - track.isLocked is a method.
 * Run: node tools/test-close-gaps.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'commands', 'Close Gaps.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');

var TPS = 254016000000;

var passed = 0;
var failed = 0;

function ok(cond, name, extra) {
  if (cond) {
    passed++;
    console.log('  \u2713 ' + name);
  } else {
    failed++;
    console.log('  \u2717 ' + name + (extra !== undefined ? ' \u2014 ' + extra : ''));
  }
}

/* ---------- mock primitives (probed semantics) ---------- */

function MockTime() {}
/* the command builds `new Time()` and assigns .ticks — relative move reads ticks */

function mkTime(ticks) { return { ticks: String(ticks), seconds: Number(ticks) / TPS }; }

function collection(arr) {
  Object.defineProperty(arr, 'numItems', { get: function () { return arr.length; } });
  return arr;
}

function MockClip(name, startTicks, endTicks, opts) {
  opts = opts || {};
  this.name = name;
  this.start = mkTime(startTicks);
  this.end = mkTime(endTicks);
  this._selected = !!opts.selected;
  this.moveCalls = 0;
  var self = this;
  this.move = function (t) {
    self.moveCalls++;
    if (opts.moveError) throw new Error(opts.moveError);
    if (opts.moveNoop) return; /* silent no-op: verification must catch it */
    var d = Number(t.ticks); /* RELATIVE, like the live probe */
    self.start = mkTime(Number(self.start.ticks) + d);
    self.end = mkTime(Number(self.end.ticks) + d);
  };
  this.isSelected = function () {
    if (opts.selThrows) throw new Error('isSelected broken');
    return self._selected;
  };
}

function MockTrack(clips, opts) {
  opts = opts || {};
  this.clips = collection(clips);
  this.isLocked = function () { return !!opts.locked; };
}

function MockSeq(videoTracks, audioTracks) {
  this.videoTracks = collection(videoTracks);
  Object.defineProperty(this.videoTracks, 'numTracks', { get: function () { return this.length; } });
  this.audioTracks = collection(audioTracks);
  Object.defineProperty(this.audioTracks, 'numTracks', { get: function () { return this.length; } });
}

function makeApp(seq) {
  return { project: { activeSequence: seq } };
}

function runCommand(appMock) {
  var fn = new Function('app', 'qe', 'Time', src);
  return fn(appMock, undefined, MockTime);
}

/* ---------- guards ---------- */

console.log('guards:');
var r = runCommand(undefined);
ok(r.ok === false && r.message.indexOf('no project') !== -1, 'no app → honest failure', JSON.stringify(r));
r = runCommand({});
ok(r.ok === false && r.message.indexOf('no project') !== -1, 'no project → honest failure');
r = runCommand(makeApp(null));
ok(r.ok === false && r.message.indexOf('no active sequence') !== -1, 'no active sequence → honest failure');

var emptySeq = new MockSeq([new MockTrack([], {})], [new MockTrack([], {})]);
r = runCommand(makeApp(emptySeq));
ok(r.ok === false && r.message.indexOf('no clips selected') !== -1, 'no selection → honest failure', JSON.stringify(r));

var singleSeq = new MockSeq(
  [new MockTrack([new MockClip('solo', 0, 5 * TPS, { selected: true })], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(singleSeq));
ok(r.ok === false && r.message.indexOf('nothing to close') !== -1, 'a single clip cannot have gaps', JSON.stringify(r));

/* ---------- core: gap closing ---------- */

console.log('core:');
/* clip1 0..5s, clip2 7..12s → 2 s gap */
var seq1 = new MockSeq(
  [new MockTrack([
    new MockClip('1', 0, 5 * TPS, {}),
    new MockClip('2', 7 * TPS, 12 * TPS, { selected: true })
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq1));
var t1 = seq1.videoTracks[0].clips;
ok(r.ok === true, 'a single gap closes with ok:true', JSON.stringify(r));
ok(Number(t1[1].start.ticks) === 5 * TPS && Number(t1[1].end.ticks) === 10 * TPS, 'clip 2 now butts against clip 1 (5..10 s)');
ok(t1[1].moveCalls === 1, 'exactly one move call', String(t1[1].moveCalls));
ok(r.message.indexOf('Closed 1 gap(s) on 1 track(s).') === 0, 'message reports one gap on one track', r.message);
ok(r.message.indexOf('One undo step per moved clip.') !== -1, 'message carries the undo note');

/* three clips, two gaps: 0..5 | 7..12 | 14..20 → 0..5 | 5..10 | 10..16 */
var seq2 = new MockSeq(
  [new MockTrack([
    new MockClip('a', 0, 5 * TPS, { selected: true }),
    new MockClip('b', 7 * TPS, 12 * TPS, {}),
    new MockClip('c', 14 * TPS, 20 * TPS, {})
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq2));
var t2 = seq2.videoTracks[0].clips;
ok(r.ok === true && r.message.indexOf('Closed 2 gap(s)') !== -1, 'two gaps close in one pass', r.message);
ok(Number(t2[1].start.ticks) === 5 * TPS && Number(t2[1].end.ticks) === 10 * TPS, 'clip b at 5..10 s');
ok(Number(t2[2].start.ticks) === 10 * TPS && Number(t2[2].end.ticks) === 16 * TPS, 'clip c at 10..16 s (cursor walk)');
ok(t2[0].moveCalls === 0, 'the anchor clip never moves');

/* head gap stays: clip1 starts at 5 s */
var seq3 = new MockSeq(
  [new MockTrack([
    new MockClip('a', 5 * TPS, 9 * TPS, { selected: true }),
    new MockClip('b', 9 * TPS, 12 * TPS, {})
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq3));
var t3 = seq3.videoTracks[0].clips;
ok(r.ok === false && r.message.indexOf('nothing to close') !== -1, 'a head gap is not a closeable gap', JSON.stringify(r));
ok(Number(t3[0].start.ticks) === 5 * TPS && t3[0].moveCalls === 0, 'the first clip stays anchored');

/* butt-joined clips: no move calls at all */
var seq4 = new MockSeq(
  [new MockTrack([
    new MockClip('a', 0, 5 * TPS, { selected: true }),
    new MockClip('b', 5 * TPS, 9 * TPS, {})
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq4));
ok(seq4.videoTracks[0].clips[1].moveCalls === 0, 'butt-joined clips are not moved');

/* ---------- scoping: tracks, locks, overlaps ---------- */

console.log('scoping:');
/* selection on v0 only — the audio track with gaps must stay untouched */
var vTrack = new MockTrack([
  new MockClip('v1', 0, 5 * TPS, { selected: true }),
  new MockClip('v2', 7 * TPS, 10 * TPS, {})
], {});
var aTrack = new MockTrack([
  new MockClip('a1', 0, 2 * TPS, {}),
  new MockClip('a2', 5 * TPS, 8 * TPS, {})
], {});
var seq5 = new MockSeq([vTrack], [aTrack]);
r = runCommand(makeApp(seq5));
ok(Number(aTrack.clips[1].start.ticks) === 5 * TPS && aTrack.clips[1].moveCalls === 0, 'an unselected track is never touched', JSON.stringify(r));
ok(r.message.indexOf('on 1 track(s).') !== -1, 'only the selected track counts', r.message);

/* selection on both v0 and a0 → both close */
var vTrack2 = new MockTrack([
  new MockClip('v1', 0, 5 * TPS, { selected: true }),
  new MockClip('v2', 7 * TPS, 10 * TPS, {})
], {});
var aTrack2 = new MockTrack([
  new MockClip('a1', 0, 2 * TPS, { selected: true }),
  new MockClip('a2', 4 * TPS, 8 * TPS, {})
], {});
var seq6 = new MockSeq([vTrack2], [aTrack2]);
r = runCommand(makeApp(seq6));
ok(r.message.indexOf('on 2 track(s).') !== -1, 'both selected tracks close', r.message);
ok(Number(aTrack2.clips[1].start.ticks) === 2 * TPS, 'audio clip moved to its own neighbour end');

/* locked track with selection → skipped entirely */
var lockedTrack = new MockTrack([
  new MockClip('l1', 0, 5 * TPS, { selected: true }),
  new MockClip('l2', 7 * TPS, 10 * TPS, {})
], { locked: true });
var seq7 = new MockSeq([lockedTrack], [new MockTrack([], {})]);
r = runCommand(makeApp(seq7));
ok(r.ok === false && r.message.indexOf('no clips selected') !== -1, 'a locked track does not count as a selection', JSON.stringify(r));
ok(lockedTrack.clips[1].moveCalls === 0, 'locked track untouched');

/* overlap: second clip starts before the first ends → left as is */
var seq8 = new MockSeq(
  [new MockTrack([
    new MockClip('o1', 0, 5 * TPS, { selected: true }),
    new MockClip('o2', 3 * TPS, 8 * TPS, {})
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq8));
ok(r.ok === false && r.message.indexOf('nothing to close') !== -1, 'an overlap is not a gap', JSON.stringify(r));
ok(seq8.videoTracks[0].clips[1].moveCalls === 0, 'overlapping clip is not moved');

/* overlap then gap: the overlap is skipped, the following gap still closes */
var seq9 = new MockSeq(
  [new MockTrack([
    new MockClip('p1', 0, 5 * TPS, { selected: true }),
    new MockClip('p2', 3 * TPS, 8 * TPS, {}),
    new MockClip('p3', 11 * TPS, 14 * TPS, {})
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq9));
var t9 = seq9.videoTracks[0].clips;
ok(r.message.indexOf('1 overlap(s) left as is.') !== -1, 'the overlap is reported', r.message);
ok(Number(t9[2].start.ticks) === 8 * TPS, 'the clip after the overlap moves to the overlap end', String(Number(t9[2].start.ticks) / TPS));

/* ---------- failure paths ---------- */

console.log('failures:');
/* move throws → the gap is not counted, the walk continues conservatively */
var seq10 = new MockSeq(
  [new MockTrack([
    new MockClip('f1', 0, 5 * TPS, { selected: true }),
    new MockClip('f2', 7 * TPS, 10 * TPS, { moveError: 'boom' }),
    new MockClip('f3', 20 * TPS, 24 * TPS, {})
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq10));
var t10 = seq10.videoTracks[0].clips;
ok(r.message.indexOf('1 move(s) failed.') !== -1, 'a throwing move is reported as failed', r.message);
ok(Number(t10[1].start.ticks) === 7 * TPS, 'the failed clip keeps its original span');
ok(Number(t10[2].start.ticks) === 10 * TPS, 'the next clip still closes to the failed clip end');

/* silent no-op move → verification catches it */
var seq11 = new MockSeq(
  [new MockTrack([
    new MockClip('n1', 0, 5 * TPS, { selected: true }),
    new MockClip('n2', 7 * TPS, 10 * TPS, { moveNoop: true })
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq11));
ok(r.ok === false && r.message.indexOf('nothing to close') !== -1 && r.message.indexOf('1 move(s) failed.') !== -1, 'a silent no-op move counts as failed', JSON.stringify(r));

/* isSelected throwing → the clip counts as unselected */
var seq12 = new MockSeq(
  [new MockTrack([
    new MockClip('s1', 0, 5 * TPS, { selThrows: true }),
    new MockClip('s2', 7 * TPS, 10 * TPS, {})
  ], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq12));
ok(r.ok === false && r.message.indexOf('no clips selected') !== -1, 'a broken isSelected counts as no selection');

/* unreadable span → the whole track is skipped */
var brokenClip = new MockClip('x1', 0, 5 * TPS, { selected: true });
brokenClip.start = { ticks: 'not-a-number', seconds: 0 };
var seq13 = new MockSeq(
  [new MockTrack([brokenClip, new MockClip('x2', 7 * TPS, 10 * TPS, {})], {})],
  [new MockTrack([], {})]
);
r = runCommand(makeApp(seq13));
ok(r.ok === false && r.message.indexOf('unreadable spans') !== -1, 'an unreadable span skips the track', JSON.stringify(r));
ok(seq13.videoTracks[0].clips[1].moveCalls === 0, 'the skipped track is not moved');

console.log('');
if (failed) {
  console.log('FAILED: ' + failed + ', passed: ' + passed);
  process.exit(1);
}
console.log('All tests passed: ' + passed);
