'use strict';
/*
 * EffectsFinder Remove Transitions command tests
 * (com.effectsfinder/commands/Remove Transitions.jsx).
 * The real command body runs against a Node mock of the Premiere API whose
 * behaviour mirrors the live-probed 26.2.2 facts (bridge mailbox; the
 * command was live-verified twice before this suite existed):
 *  - track.transitions exists on every DOM track (numItems + index access);
 *  - a transition exposes start.seconds / end.seconds / name and remove();
 *    remove() requires exactly two arguments, a bare remove() throws
 *    "Not Enough Parameters";
 *  - remove(true, true) is the primary (probed: deletes the transition and
 *    leaves every clip span byte-identical); remove(false, false) is the
 *    documented non-ripple form for trackItems — the command falls back to
 *    it on throw, and the span snapshot verifies it afterwards;
 *  - track.isLocked is a METHOD on 26.2.2;
 *  - selection comes from per-clip isSelected() (seq.selection READ throws).
 * Run: node tools/test-remove-transitions.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'commands', 'Remove Transitions.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');
var runRemoveTransitions = new Function('app', src);

var lib = require('./test-lib.js');
var ok = lib.ok;
var eq = lib.eq;
var mkCollection = lib.mkCollection;

/* ---------- mock primitives (probed semantics) ---------- */

function MockClip(name, sSec, eSec, opts) {
  opts = opts || {};
  return {
    name: name,
    start: { seconds: sSec },
    end: { seconds: eSec },
    _selected: !!opts.selected,
    isSelected: function () { return this._selected === true; }
  };
}

function MockTransition(name, sSec, eSec, opts) {
  opts = opts || {};
  var t = {
    name: name,
    start: { seconds: sSec },
    end: { seconds: eSec },
    _present: true,
    removeCalls: 0
  };
  if (!opts.noApi) {
    t.remove = function (a, b) {
      t.removeCalls += 1;
      if (arguments.length !== 2) throw new Error('Not Enough Parameters');
      if (opts.primaryThrows && a === true && b === true) throw new Error('remove boom');
      if (opts.silentNoop) return; /* remove() succeeds but nothing happens */
      if (opts.ripples && a === false) {
        /* the unprobed fallback ripples: every clip that starts at or after
           the transition's position shifts left by the transition span */
        for (var i = 0; i < t._track.clips.length; i++) {
          var cl = t._track.clips[i];
          if (cl.start.seconds >= sSec) {
            cl.start.seconds -= 0.5;
            cl.end.seconds -= 0.5;
          }
        }
      }
      t._present = false;
      var arr = t._track.transitions;
      var idx = arr.indexOf(t);
      if (idx >= 0) arr.splice(idx, 1);
    };
  }
  return t;
}

function MockTrack(name, clips, transitions, opts) {
  opts = opts || {};
  var tr = {
    _name: name,
    clips: mkCollection(clips),
    transitions: mkCollection(transitions),
    _locked: !!opts.locked,
    isLocked: function () { return tr._locked === true; }
  };
  for (var i = 0; i < tr.transitions.length; i++) tr.transitions[i]._track = tr;
  return tr;
}

function MockSeq(videoTracks, audioTracks) {
  var s = {
    videoTracks: mkCollection(videoTracks),
    audioTracks: mkCollection(audioTracks)
  };
  return s;
}

function makeApp(seq) {
  return { project: { activeSequence: seq } };
}

function run(appMock) {
  return runRemoveTransitions(appMock);
}

function transitionNames(track) {
  var out = [];
  for (var i = 0; i < track.transitions.length; i++) out.push(track.transitions[i].name);
  return out.join(',');
}

/* ---------- guards ---------- */

console.log('guards:');
var r = run(undefined);
ok(r.ok === false && r.message.indexOf('no project') !== -1, 'no app → honest failure', JSON.stringify(r));
r = run(makeApp(null));
ok(r.ok === false && r.message.indexOf('no active sequence') !== -1, 'no active sequence → honest failure');

var emptySeq = MockSeq([MockTrack('V0', [], [])], [MockTrack('A0', [], [])]);
r = run(makeApp(emptySeq));
ok(r.ok === false && r.message.indexOf('no clips selected') !== -1, 'empty selection → honest failure', JSON.stringify(r));

/* ---------- core ---------- */

console.log('core:');
/* a transition at a cut straddles it ([cut − d/2, cut + d/2]) — head and
   tail transitions of the selection overlap the selected clip's span;
   transitions on unselected clips stay */
var cA = MockClip('A', 5, 10, { selected: true });
var cB = MockClip('B', 10, 15);
var cC = MockClip('C', 20, 25);
var tHead = MockTransition('Head', 4.5, 5.5);
var tJoint = MockTransition('Joint', 9.5, 10.5);
var tFarTail = MockTransition('FarTail', 14.5, 15.5); /* inside unselected B */
var tFar = MockTransition('Iris', 20.5, 21.5); /* inside unselected C */
var v0 = MockTrack('V0', [cA, cB, cC], [tHead, tJoint, tFarTail, tFar]);
var seq1 = MockSeq([v0], [MockTrack('A0', [], [])]);
r = run(makeApp(seq1));
ok(r.ok === true, 'transitions touching the selection removed with ok:true', JSON.stringify(r));
ok(r.message.indexOf('Removed 2 transition(s) on 1 track(s).') === 0, 'message counts the transitions and the track', r.message);
eq(transitionNames(v0), 'FarTail,Iris', 'transitions off the selection survive');
ok(r.message.indexOf('One undo step per transition.') !== -1, 'message carries the undo note');

/* an unselected clip's transitions are not touched */
var cD = MockClip('D', 0, 5);
var cE = MockClip('E', 5, 10, { selected: true });
var tD = MockTransition('Wipe', 4.5, 5.5); /* straddles the joint with the selected E */
var v1 = MockTrack('V1', [cD, cE], [tD]);
var seq2 = MockSeq([v1], []);
r = run(makeApp(seq2));
ok(r.ok === true && v1.transitions.length === 0, 'a transition at a joint is removed when either side is selected');

/* audio track transitions are handled the same way */
var avA = MockClip('aA', 0, 4, { selected: true });
var at0 = MockTrack('A0', [avA], [MockTransition('Constant Power', 3.5, 4.5), MockTransition('Exponential Fade', 2, 2.5)]);
var seq3 = MockSeq([], [at0]);
r = run(makeApp(seq3));
ok(r.ok === true && at0.transitions.length === 0, 'audio-track transitions are removed too');

/* ---------- failures ---------- */

console.log('failures:');
/* remove() throws on both forms → failed */
var cF = MockClip('F', 0, 5, { selected: true });
var tThrow = MockTransition('Boom', 2.5, 3, { primaryThrows: true });
tThrow.remove = function (a, b) {
  tThrow.removeCalls += 1;
  if (arguments.length !== 2) throw new Error('Not Enough Parameters');
  throw new Error('remove boom');
};
var v2 = MockTrack('V2', [cF], [tThrow]);
var seq4 = MockSeq([v2], []);
r = run(makeApp(seq4));
ok(r.ok === false && r.message.indexOf('1 removal(s) failed.') !== -1, 'a throwing remove() is reported as failed', JSON.stringify(r));
eq(transitionNames(v2), 'Boom', 'the failed transition survives');

/* silent no-op: remove() succeeds but the transition stays → the count
   verification catches it */
var cG = MockClip('G', 0, 5, { selected: true });
var tNoop = MockTransition('Noop', 2, 3, { silentNoop: true });
var v3 = MockTrack('V3', [cG], [tNoop]);
var seq5 = MockSeq([v3], []);
r = run(makeApp(seq5));
ok(r.ok === false && r.message.indexOf('nothing removed') !== -1, 'a silent no-op is reported honestly', JSON.stringify(r));
eq(transitionNames(v3), 'Noop', 'the no-op transition survives');

/* no remove API at all → skipped */
var cH = MockClip('H', 0, 5, { selected: true });
var tNoApi = MockTransition('NoApi', 2, 3, { noApi: true });
var v4 = MockTrack('V4', [cH], [tNoApi]);
var seq6 = MockSeq([v4], []);
r = run(makeApp(seq6));
ok(r.ok === false && r.message.indexOf('remove() unavailable') !== -1, 'a missing remove() is reported as skipped', JSON.stringify(r));

/* ---------- span verification ---------- */

console.log('span verification:');
/* the (false,false) fallback runs when (true,true) throws — and when it
   ripples, the snapshot catches the drifted spans and fails the run */
var cI = MockClip('I', 0, 5, { selected: true });
var cJ = MockClip('J', 5, 10);
var tRipple = MockTransition('Ripple', 4.5, 5.5, { primaryThrows: true, ripples: true });
var v5 = MockTrack('V5', [cI, cJ], [tRipple]);
var seq7 = MockSeq([v5], []);
r = run(makeApp(seq7));
ok(tRipple.removeCalls === 2, 'the fallback ran after the primary threw', String(tRipple.removeCalls));
ok(r.ok === false && /clip spans shift/.test(r.message), 'a rippled fallback fails the run honestly', JSON.stringify(r));
ok(r.message.indexOf('Removed 1 transition(s) on 1 track(s).') !== -1, 'the removal itself is still counted', r.message);
ok(cJ.start.seconds === 4.5, 'the mock ripple moved the neighbour', String(cJ.start.seconds));

/* the probed (true, true) path leaves every span byte-identical → ok:true */
var cK = MockClip('K', 0, 5, { selected: true });
var cL = MockClip('L', 5, 10);
var tClean = MockTransition('Clean', 4.5, 5.5);
var v6 = MockTrack('V6', [cK, cL], [tClean]);
var seq8 = MockSeq([v6], []);
r = run(makeApp(seq8));
ok(r.ok === true, 'a clean (true,true) removal keeps ok:true', JSON.stringify(r));
ok(cK.start.seconds === 0 && cL.start.seconds === 5 && cL.end.seconds === 10, 'no clip moved');

/* ---------- scoping ---------- */

console.log('scoping:');
/* locked tracks are skipped */
var cM = MockClip('M', 0, 5, { selected: true });
var tM = MockTransition('LockedT', 2, 3);
var v7 = MockTrack('V7', [cM], [tM], { locked: true });
var seq9 = MockSeq([v7], []);
r = run(makeApp(seq9));
ok(r.ok === false && r.message.indexOf('locked track(s)') !== -1, 'a locked-only selection reports the lock, not "no clips selected"', JSON.stringify(r));
eq(transitionNames(v7), 'LockedT', 'locked track untouched');

/* mixed: the unlocked track is processed, the locked one is reported */
var cN = MockClip('N', 0, 5, { selected: true });
var tN = MockTransition('NT', 2, 3);
var v8 = MockTrack('V8', [cN], [tN]);
var cO = MockClip('O', 0, 5, { selected: true });
var tO = MockTransition('OT', 2, 3);
var v9 = MockTrack('V9', [cO], [tO], { locked: true });
var seq10 = MockSeq([v8, v9], []);
r = run(makeApp(seq10));
ok(r.ok === true && v8.transitions.length === 0, 'the unlocked half of a mixed selection is processed', JSON.stringify(r));
eq(transitionNames(v9), 'OT', 'the locked track is untouched');
ok(r.message.indexOf('1 selected on locked track(s) not touched.') !== -1, 'the locked selection is counted in the report', r.message);

/* other tracks are never touched */
var cP = MockClip('P', 0, 5, { selected: true });
var cQ = MockClip('Q', 0, 5);
var tQ = MockTransition('QT', 2, 3);
var v10 = MockTrack('V10', [cP], []);
var v11 = MockTrack('V11', [cQ], [tQ]);
var seq11 = MockSeq([v10, v11], []);
r = run(makeApp(seq11));
eq(transitionNames(v11), 'QT', 'a track without a selection is never touched');

lib.finish();
