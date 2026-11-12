'use strict';
/*
 * EffectsFinder Smart Bins command tests (com.effectsfinder/commands/Smart Bins.jsx).
 * The real command body runs against a minimal Premiere project mock in Node.
 * Run: node tools/test-smart-bins.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'commands', 'Smart Bins.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');
var runSmartBins = new Function('app', src);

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

/* ---------- minimal Premiere project mock ---------- */

var BIN = 2;
var LEAF = 1;

function collection() {
  var arr = [];
  /* children.numItems is read after createBin through the captured reference,
     so the collection must be live (the same array object). */
  Object.defineProperty(arr, 'numItems', { get: function () { return arr.length; } });
  return arr;
}

function detach(item) {
  if (!item.__parent) return;
  var kids = item.__parent.__kids;
  var i = kids.indexOf(item);
  if (i >= 0) kids.splice(i, 1);
  item.__parent = null;
}

function makeItem(name, type) {
  var it = {
    name: name,
    type: type,
    __parent: null,
    isSequence: function () { return false; },
    isAdjustmentLayer: function () { return false; },
    getMediaPath: function () { return ''; },
    getInPoint: function () { return { seconds: 0 }; },
    /* No duration by default: NaN → "not short". Duration is no longer used
       by classification (kept for mock compatibility). */
    getOutPoint: function () { return { seconds: NaN }; },
    getXMPMetadata: function () { return ''; },
    createBin: function (binName) {
      var b = makeItem(binName, BIN);
      b.__parent = it;
      it.__kids.push(b);
      return b;
    },
    moveBin: function (bin) {
      detach(it);
      bin.__kids.push(it);
      it.__parent = bin;
    },
    /* Premiere API: deletes the bin and all its contents, 0 = success
       (empty sub-bins inside are removed with it). The command only calls
       it on a bin with no leaf items left. */
    deleteBin: function () {
      var hasLeaf = function (b) {
        for (var i = 0; i < b.__kids.length; i++) {
          if (b.__kids[i].type !== BIN) return true;
          if (hasLeaf(b.__kids[i])) return true;
        }
        return false;
      };
      if (hasLeaf(it)) throw new Error('bin not empty');
      detach(it);
      return 0;
    }
  };
  if (type === BIN) it.__kids = collection();
  Object.defineProperty(it, 'children', { get: function () { return it.__kids; } });
  return it;
}

function makeRoot() {
  var root = makeItem('root', BIN);
  return { root: root, app: { project: { rootItem: root } } };
}

function attach(parent, item) {
  item.__parent = parent;
  parent.__kids.push(item);
  return item;
}

function bin(parent, name) { return attach(parent, makeItem(name, BIN)); }

function leaf(parent, name, opts) {
  opts = opts || {};
  var it = makeItem(name, LEAF);
  it.getMediaPath = function () { return opts.path || ('C:\\media\\' + name); };
  if (opts.seconds !== undefined) {
    it.getOutPoint = function () { return { seconds: opts.seconds }; };
  }
  if (opts.seq) it.isSequence = function () { return true; };
  if (opts.adj) it.isAdjustmentLayer = function () { return true; };
  if (opts.mogrt) it.isMGT = function () { return true; };
  return attach(parent, it);
}

function childBin(parent, name) {
  var kids = parent.__kids;
  for (var i = 0; i < kids.length; i++) {
    if (kids[i].type === BIN && kids[i].name === name) return kids[i];
  }
  return null;
}

function childBins(parent) {
  return parent.__kids.filter(function (c) { return c.type === BIN; });
}

function leafNames(binItem) {
  return binItem.__kids.filter(function (c) { return c.type !== BIN; })
    .map(function (c) { return c.name; })
    .sort();
}

function hasLeaves(binItem, names) {
  var got = leafNames(binItem);
  var want = names.slice().sort();
  return JSON.stringify(got) === JSON.stringify(want);
}

var ALL_ROOT_BINS = ['0. Sequences', '1. Video', '2. Graphics', '3. Images', '4. Audio', '9. Other'];

function assertFullSkeleton(root, label) {
  for (var i = 0; i < ALL_ROOT_BINS.length; i++) {
    ok(!!childBin(root, ALL_ROOT_BINS[i]), label + ': bin "' + ALL_ROOT_BINS[i] + '" exists');
  }
  var audio = childBin(root, '4. Audio');
  ok(!!audio && !!childBin(audio, '1. Music'), label + ': "4. Audio/1. Music" exists');
  ok(!!audio && !!childBin(audio, '2. SFX'), label + ': "4. Audio/2. SFX" exists');
  ok(!!audio && !!childBin(audio, '3. Audio Extracted'), label + ': "4. Audio/3. Audio Extracted" exists');
  var gfx = childBin(root, '2. Graphics');
  ok(!!gfx && !!childBin(gfx, '1. Aep'), label + ': "2. Graphics/1. Aep" exists');
  ok(!!gfx && !!childBin(gfx, '2. Mogrt'), label + ': "2. Graphics/2. Mogrt" exists');
  var other = childBin(root, '9. Other');
  ok(!!other && !!childBin(other, '1. Nested Sequences'), label + ': "9. Other/1. Nested Sequences" exists');
  ok(!!other && !!childBin(other, '2. Premiere Items'), label + ': "9. Other/2. Premiere Items" exists');
}

/* ---------- no project ---------- */

console.log('no project:');
var noRes = runSmartBins({});
ok(noRes && noRes.ok === false && /No project open/.test(noRes.message), 'no project → honest error', JSON.stringify(noRes));

/* ---------- fresh project: full sort ---------- */

console.log('fresh project sort:');
var t1 = makeRoot();
leaf(t1.root, 'Main Seq', { seq: true });
leaf(t1.root, 'Nested Sequence 01', { seq: true });
leaf(t1.root, 'Adjustment Layer', { adj: true });
leaf(t1.root, 'clip.mp4');
leaf(t1.root, 'pic.png');
leaf(t1.root, 'logo.aep');
leaf(t1.root, 'packshot_render.mov');
leaf(t1.root, 'Ivanov - Pobeda.mp3', { seconds: 200 });
leaf(t1.root, 'Pobeda - Ivanov.flac', { seconds: 95 });
leaf(t1.root, 'boom.wav', { seconds: 4 });
leaf(t1.root, 'interview.wav', { seconds: 3600 });
leaf(t1.root, 'voice.wav');
var r1 = runSmartBins(t1.app);
ok(r1.ok === true, 'run ok', JSON.stringify(r1));
ok(hasLeaves(childBin(t1.root, '0. Sequences'), ['Main Seq']), 'sequence → "0. Sequences"', JSON.stringify(leafNames(childBin(t1.root, '0. Sequences'))));
var oth1 = childBin(t1.root, '9. Other');
ok(hasLeaves(childBin(oth1, '1. Nested Sequences'), ['Nested Sequence 01']), 'nested sequence → "9. Other/1. Nested Sequences"', JSON.stringify(leafNames(childBin(oth1, '1. Nested Sequences'))));
ok(hasLeaves(childBin(oth1, '2. Premiere Items'), ['Adjustment Layer']), 'adjustment layer → "9. Other/2. Premiere Items"', JSON.stringify(leafNames(childBin(oth1, '2. Premiere Items'))));
ok(leafNames(oth1).length === 0, '"9. Other" root stays empty', JSON.stringify(leafNames(oth1)));
ok(hasLeaves(childBin(t1.root, '1. Video'), ['clip.mp4']), 'video → "1. Video"', JSON.stringify(leafNames(childBin(t1.root, '1. Video'))));
ok(hasLeaves(childBin(t1.root, '3. Images'), ['pic.png']), 'image → "3. Images"', JSON.stringify(leafNames(childBin(t1.root, '3. Images'))));
var gfx1 = childBin(t1.root, '2. Graphics');
ok(hasLeaves(gfx1, ['packshot_render.mov']), 'keyword name (mov) → "2. Graphics" root', JSON.stringify(leafNames(gfx1)));
ok(hasLeaves(childBin(gfx1, '1. Aep'), ['logo.aep']), '.aep → "2. Graphics/1. Aep"', JSON.stringify(leafNames(childBin(gfx1, '1. Aep'))));
var aud1 = childBin(t1.root, '4. Audio');
ok(hasLeaves(childBin(aud1, '1. Music'), ['Ivanov - Pobeda.mp3', 'Pobeda - Ivanov.flac']), 'music mask, both orders → "1. Music"', JSON.stringify(leafNames(childBin(aud1, '1. Music'))));
ok(hasLeaves(childBin(aud1, '2. SFX'), ['boom.wav']), 'sfx name → "2. SFX"', JSON.stringify(leafNames(childBin(aud1, '2. SFX'))));
ok(hasLeaves(aud1, ['interview.wav', 'voice.wav']), 'spoken audio stays in "4. Audio" root', JSON.stringify(leafNames(aud1)));
ok(t1.root.__kids.filter(function (c) { return c.type !== BIN; }).length === 0, 'no loose leaves left at the root');
ok(r1.counts.audio === 5 && r1.counts.music === 2 && r1.counts.sfx === 1, 'counts: audio 5, music 2, sfx 1', JSON.stringify(r1.counts));
ok(r1.counts.aep === 1 && r1.counts.mogrt === 0 && r1.counts.nested === 1 && r1.counts.premiere === 1, 'counts: aep/nested/premiere subtotals', JSON.stringify(r1.counts));
ok(r1.counts.sequences === 1 && r1.counts.other === 2 && r1.counts.video === 1 && r1.counts.graphics === 2 && r1.counts.images === 1, 'counts: other categories', JSON.stringify(r1.counts));
ok(r1.message.indexOf('Audio 5 (Music 2, SFX 1)') >= 0, 'message shows Music/SFX subtotals', r1.message);
ok(r1.message.indexOf('Graphics 2 (Aep 1)') >= 0, 'message shows Aep subtotal', r1.message);
ok(r1.message.indexOf('Other 2 (Nested 1, Premiere 1)') >= 0, 'message shows Nested/Premiere subtotals', r1.message);
assertFullSkeleton(t1.root, 't1');

/* ---------- imported MOGRT: Premiere strips the extension ---------- */

console.log('imported mogrt (no extension in name):');
var tM = makeRoot();
leaf(tM.root, 'Lower Third 3', { mogrt: true }); /* isMGT() → true, empty media path */
leaf(tM.root, 'Logo Sting', { path: 'C:\\Users\\u\\AppData\\Roaming\\Adobe\\Common\\Motion Graphics Template Media\\AB12CD34\\logo.aegraphic' }); /* cache path, no isMGT method on the mock */
var rM = runSmartBins(tM.app);
ok(rM.ok === true, 'run ok', JSON.stringify(rM));
var gfxM = childBin(tM.root, '2. Graphics');
ok(!!gfxM && !!childBin(gfxM, '2. Mogrt'), '"2. Graphics/2. Mogrt" exists');
ok(hasLeaves(childBin(gfxM, '2. Mogrt'), ['Lower Third 3', 'Logo Sting']), 'imported mogrt via isMGT() / .aegraphic → "2. Graphics/2. Mogrt"', JSON.stringify(childBin(gfxM, '2. Mogrt') ? leafNames(childBin(gfxM, '2. Mogrt')) : null));
ok(rM.counts.mogrt === 2, 'counts: mogrt 2', JSON.stringify(rM.counts));

/* ---------- empty project: skeleton is still created ---------- */

console.log('empty project:');
var t2 = makeRoot();
var r2 = runSmartBins(t2.app);
ok(r2.ok === true && r2.message === 'Nothing to organize — no items outside the category bins.', 'nothing to organize', JSON.stringify(r2));
assertFullSkeleton(t2.root, 't2');

/* ---------- legacy "SFX" bin is a user bin (no migration) ---------- */

console.log('legacy "SFX" bin is a user bin:');
var t3 = makeRoot();
var a3 = bin(t3.root, '4. Audio');
var sfx3 = bin(a3, 'SFX');
leaf(sfx3, 'hit.wav', { seconds: 3 });
var r3 = runSmartBins(t3.app);
ok(r3.ok === true, 'run ok', JSON.stringify(r3));
ok(!!childBin(a3, 'SFX') && hasLeaves(childBin(a3, 'SFX'), ['hit.wav']), 'legacy "SFX" bin stays as a user folder with its contents (no migration)');
assertFullSkeleton(t3.root, 't3');

/* ---------- whole folders ---------- */

console.log('whole folders:');
var t6 = makeRoot();
var alb = bin(t6.root, 'Album');
leaf(alb, '01 - Intro.mp3', { seconds: 180 });
leaf(alb, '02 - Theme.mp3', { seconds: 200 });
var r6 = runSmartBins(t6.app);
ok(r6.counts.folders === 1, 'one folder moved', JSON.stringify(r6.counts));
ok(!childBin(t6.root, 'Album'), 'original folder left the root');
ok(!!childBin(childBin(childBin(t6.root, '4. Audio'), '1. Music'), 'Album'), 'all-music folder → "1. Music/Album"');

var t7 = makeRoot();
var hits = bin(t7.root, 'Hits');
leaf(hits, 'boom1.wav', { seconds: 2 });
leaf(hits, 'boom2.wav', { seconds: 3 });
runSmartBins(t7.app);
ok(!!childBin(childBin(childBin(t7.root, '4. Audio'), '2. SFX'), 'Hits'), 'all-sfx folder → "2. SFX/Hits"');

var t8 = makeRoot();
var cam = bin(t8.root, 'Cam01');
leaf(cam, 'day1.mp4');
leaf(cam, 'day2.mp4');
leaf(cam, 'ambient.wav', { seconds: 300 });
runSmartBins(t8.app);
ok(hasLeaves(childBin(childBin(t8.root, '1. Video'), 'Cam01'), ['day1.mp4', 'day2.mp4']), 'mixed split: videos → "1. Video/Cam01"');
ok(hasLeaves(childBin(childBin(t8.root, '4. Audio'), 'Cam01'), ['ambient.wav']), 'mixed split: audio mirror "4. Audio/Cam01" keeps its file (no per-file sub-routing inside mirrors)');

var t17 = makeRoot();
var mix = bin(t17.root, 'Mix');
leaf(mix, 'A - B.mp3', { seconds: 200 });
leaf(mix, 'boom.wav', { seconds: 2 });
runSmartBins(t17.app);
ok(!!childBin(childBin(t17.root, '4. Audio'), 'Mix'), 'mixed all-audio folder moves whole into "4. Audio" (grouping preserved)');

/* ---------- no re-sorting inside the script bins ---------- */

console.log('no re-sorting inside script bins:');
var t9 = makeRoot();
var v9 = bin(t9.root, '1. Video');
leaf(v9, 'Ivanov - Pobeda.mp3', { seconds: 200 });
runSmartBins(t9.app);
ok(hasLeaves(v9, ['Ivanov - Pobeda.mp3']), 'music file inside "1. Video" stays put (no healing)');

var t10 = makeRoot();
var a10 = bin(t10.root, '4. Audio');
leaf(a10, 'boom.wav', { seconds: 2 });
runSmartBins(t10.app);
ok(hasLeaves(a10, ['boom.wav']), 'sfx-name audio inside "4. Audio" root stays put (no healing)');

var t11 = makeRoot();
var a11 = bin(t11.root, '4. Audio');
leaf(bin(a11, '2. SFX'), 'Pobeda - Ivanov.mp3', { seconds: 200 });
runSmartBins(t11.app);
ok(hasLeaves(childBin(a11, '2. SFX'), ['Pobeda - Ivanov.mp3']), 'music file inside "2. SFX" stays put (no healing)');

var t12 = makeRoot();
var a12 = bin(t12.root, '4. Audio');
leaf(bin(a12, '1. Music'), 'whip.wav', { seconds: 2 });
runSmartBins(t12.app);
ok(hasLeaves(childBin(a12, '1. Music'), ['whip.wav']), 'sfx-name file inside "1. Music" stays put (no healing)');

var t13 = makeRoot();
var v13 = bin(t13.root, '1. Video');
leaf(v13, 'beep.wav', { seconds: 2 });
runSmartBins(t13.app);
ok(hasLeaves(v13, ['beep.wav']), 'sfx wav inside "1. Video" stays put (no re-routing)');

/* ---------- audio cascade: music vs sfx masks ---------- */

console.log('audio cascade (music vs sfx masks):');
var t14 = makeRoot();
leaf(t14.root, 'SFX_Whoosh_01.wav');               /* decisive sfx token */
leaf(t14.root, '90_FXRiser_02.wav');               /* fx token prefix */
leaf(t14.root, 'snd_click.wav');                   /* snd token */
leaf(t14.root, 'Whoosh Sound Effect.wav');         /* "sound effect" phrase, dash absent */
leaf(t14.root, 'Cinematic Thunder Hit 01.wav');    /* effect words, no dash */
leaf(t14.root, 'Impact_Concrete_Hit_Deep_02.wav'); /* pack-style underscores */
leaf(t14.root, 'Imagine Dragons - Thunder.mp3');   /* dash mask beats effect words */
leaf(t14.root, 'Daft Punk - Get Lucky (Radio Edit).mp3');
leaf(t14.root, 'Lofi Study 128 BPM.wav');          /* bpm marker */
leaf(t14.root, 'Эпичная музыка битвы.wav');        /* russian music marker */
leaf(t14.root, 'Запись голоса.wav');               /* spoken → root */
leaf(t14.root, 'Интервью - Иван.mp3');             /* spoken beats the dash mask */
leaf(t14.root, 'white.wav');                       /* no markers → root ("hit" must not match inside) */
runSmartBins(t14.app);
var a14 = childBin(t14.root, '4. Audio');
ok(hasLeaves(childBin(a14, '2. SFX'), ['90_FXRiser_02.wav', 'Cinematic Thunder Hit 01.wav',
  'Impact_Concrete_Hit_Deep_02.wav', 'SFX_Whoosh_01.wav', 'Whoosh Sound Effect.wav', 'snd_click.wav']),
  'decisive sfx tokens and bare effect words → "2. SFX"', JSON.stringify(leafNames(childBin(a14, '2. SFX'))));
ok(hasLeaves(childBin(a14, '1. Music'), ['Daft Punk - Get Lucky (Radio Edit).mp3',
  'Imagine Dragons - Thunder.mp3', 'Lofi Study 128 BPM.wav', 'Эпичная музыка битвы.wav']),
  'dash mask and music markers → "1. Music"', JSON.stringify(leafNames(childBin(a14, '1. Music'))));
ok(hasLeaves(a14, ['Запись голоса.wav', 'Интервью - Иван.mp3', 'white.wav']),
  'spoken audio and unmarked audio stay in "4. Audio" root', JSON.stringify(leafNames(a14)));

/* ---------- music mask edges ---------- */

console.log('music mask edges:');
var t15 = makeRoot();
leaf(t15.root, '- lead.wav', { seconds: 3 });      /* empty artist part → broken mask */
leaf(t15.root, 'trail -.wav', { seconds: 3 });     /* empty title part → broken mask */
leaf(t15.root, 'a-b.wav', { seconds: 3 });         /* no spaces around the dash */
leaf(t15.root, 'A - B - C.wav', { seconds: 300 }); /* several dashes */
leaf(t15.root, 'Иванов - Победа.mp3', { seconds: 200 });
leaf(t15.root, 'Artist - Track.mp4');              /* video: mask does not apply */
leaf(t15.root, 'Artist - Jingle.wav', { seconds: 3 }); /* mask + music marker */
leaf(t15.root, 'x - y .mp3', { seconds: 200 });    /* trailing space before the extension */
runSmartBins(t15.app);
var a15 = childBin(t15.root, '4. Audio');
ok(hasLeaves(a15, ['- lead.wav', 'a-b.wav', 'trail -.wav']), 'broken masks without markers stay in "4. Audio" root', JSON.stringify(leafNames(a15)));
ok(hasLeaves(childBin(a15, '1. Music'), ['A - B - C.wav', 'Artist - Jingle.wav', 'Иванов - Победа.mp3', 'x - y .mp3']), 'valid masks → "1. Music" regardless of duration', JSON.stringify(leafNames(childBin(a15, '1. Music'))));
ok(hasLeaves(childBin(t15.root, '1. Video'), ['Artist - Track.mp4']), 'mask does not apply to video extensions');

/* ---------- graphics sub-bins ---------- */

console.log('graphics sub-bins:');
var t16 = makeRoot();
leaf(t16.root, 'интро.aep');        /* keyword + aep */
leaf(t16.root, 'anim.aepx');       /* aepx follows aep */
leaf(t16.root, 'lower_third.mogrt');
leaf(t16.root, 'logo_render.mov'); /* keyword render → graphics root */
leaf(t16.root, 'перебивка_01.mov');  /* keyword перебивка → graphics root */
leaf(t16.root, 'Перебивка 02.mov');  /* keyword is case-insensitive */
leaf(t16.root, 'green_screen_matte.mov'); /* keyword matte → graphics root */
leaf(t16.root, 'Матте 03.png');      /* keyword матте */
runSmartBins(t16.app);
var g16 = childBin(t16.root, '2. Graphics');
ok(hasLeaves(childBin(g16, '1. Aep'), ['anim.aepx', 'интро.aep']), '.aep/.aepx → "2. Graphics/1. Aep"', JSON.stringify(leafNames(childBin(g16, '1. Aep'))));
ok(hasLeaves(childBin(g16, '2. Mogrt'), ['lower_third.mogrt']), '.mogrt → "2. Graphics/2. Mogrt"', JSON.stringify(leafNames(childBin(g16, '2. Mogrt'))));
ok(hasLeaves(g16, ['Матте 03.png', 'Перебивка 02.mov', 'green_screen_matte.mov', 'logo_render.mov', 'перебивка_01.mov']), 'keyword names (render, перебивка, matte/матте) → "2. Graphics" root (case-insensitive)', JSON.stringify(leafNames(g16)));

var t17b = makeRoot();
var assets17 = bin(t17b.root, 'Assets');
leaf(assets17, 'a1.aep');
leaf(assets17, 'a2.aep');
runSmartBins(t17b.app);
ok(!!childBin(childBin(childBin(t17b.root, '2. Graphics'), '1. Aep'), 'Assets'), 'all-aep folder → "2. Graphics/1. Aep/Assets"');

var t18 = makeRoot();
var pack18 = bin(t18.root, 'Pack');
leaf(pack18, 'a.aep');
leaf(pack18, 'm.mogrt');
runSmartBins(t18.app);
ok(!!childBin(childBin(t18.root, '2. Graphics'), 'Pack'), 'mixed aep+mogrt folder moves whole into "2. Graphics" root');

/* ---------- other sub-bins ---------- */

console.log('other sub-bins:');
var t19 = makeRoot();
leaf(t19.root, 'Nested Sequence 03', { seq: true });
leaf(t19.root, 'Color Matte');      /* premiere item without extension */
leaf(t19.root, 'Legacy Title 01');  /* premiere item without extension */
leaf(t19.root, 'notes.txt');        /* unknown extension → other root */
runSmartBins(t19.app);
var o19 = childBin(t19.root, '9. Other');
ok(hasLeaves(childBin(o19, '1. Nested Sequences'), ['Nested Sequence 03']), 'nested sequence → "1. Nested Sequences"', JSON.stringify(leafNames(childBin(o19, '1. Nested Sequences'))));
ok(hasLeaves(childBin(o19, '2. Premiere Items'), ['Color Matte', 'Legacy Title 01']), 'items without extension → "2. Premiere Items"', JSON.stringify(leafNames(childBin(o19, '2. Premiere Items'))));
ok(hasLeaves(o19, ['notes.txt']), 'unknown extension stays in "9. Other" root', JSON.stringify(leafNames(o19)));

var t20 = makeRoot();
var subs20 = bin(t20.root, 'Subs');
leaf(subs20, 'Nested Sequence 01', { seq: true });
leaf(subs20, 'Nested Sequence 02', { seq: true });
runSmartBins(t20.app);
ok(!!childBin(childBin(childBin(t20.root, '9. Other'), '1. Nested Sequences'), 'Subs'), 'all-nested folder → "1. Nested Sequences/Subs"');

/* ---------- no re-sorting: new sub-bins ---------- */

console.log('no re-sorting (graphics/other sub-bins):');
var t21 = makeRoot();
var g21 = bin(t21.root, '2. Graphics');
leaf(g21, 'x.aep');
leaf(bin(g21, '1. Aep'), 'y.mogrt');
var o21 = bin(t21.root, '9. Other');
leaf(o21, 'Nested Sequence 07', { seq: true });
leaf(bin(o21, '2. Premiere Items'), 'notes.txt');
runSmartBins(t21.app);
ok(hasLeaves(g21, ['x.aep']), 'aep in "2. Graphics" root stays put (no healing)', JSON.stringify(leafNames(g21)));
ok(hasLeaves(childBin(g21, '1. Aep'), ['y.mogrt']), 'mogrt in "1. Aep" stays put (no healing)', JSON.stringify(leafNames(childBin(g21, '1. Aep'))));
ok(hasLeaves(o21, ['Nested Sequence 07']), 'nested sequence in "9. Other" root stays put (no healing)', JSON.stringify(leafNames(o21)));
ok(hasLeaves(childBin(o21, '2. Premiere Items'), ['notes.txt']), 'txt in "2. Premiere Items" stays put (no healing)', JSON.stringify(leafNames(childBin(o21, '2. Premiere Items'))));

/* ---------- old duration-rule migration ---------- */

console.log('old duration-rule migration:');
var t22 = makeRoot();
var a22 = bin(t22.root, '4. Audio');
leaf(bin(a22, '2. SFX'), 'voice.wav', { seconds: 2 }); /* placed by the old 15 s rule */
runSmartBins(t22.app);
ok(hasLeaves(childBin(a22, '2. SFX'), ['voice.wav']), 'audio without sfx markers inherited in "2. SFX" stays put (no healing)', JSON.stringify(leafNames(childBin(a22, '2. SFX'))));

/* ---------- idempotency ---------- */

console.log('idempotency:');
var r1b = runSmartBins(t1.app);
ok(r1b.ok === true && r1b.message.indexOf('Nothing to organize') === 0, 'second run is a no-op', r1b.message);
assertFullSkeleton(t1.root, 're-run');
ok(hasLeaves(childBin(childBin(t1.root, '4. Audio'), '1. Music'), ['Ivanov - Pobeda.mp3', 'Pobeda - Ivanov.flac']), 'music files stay put on re-run');
ok(hasLeaves(childBin(childBin(t1.root, '2. Graphics'), '1. Aep'), ['logo.aep']), 'aep stays in "1. Aep" on re-run');
ok(hasLeaves(childBin(childBin(t1.root, '9. Other'), '1. Nested Sequences'), ['Nested Sequence 01']), 'nested sequence stays put on re-run');

/* ---------- user bin named "SFX" at the root ---------- */

console.log('user bin named SFX at the root:');
var t23 = makeRoot();
var sfxRoot = bin(t23.root, 'SFX');
leaf(sfxRoot, 'hit.wav', { seconds: 2 });
var r23 = runSmartBins(t23.app);
ok(r23.counts.folders === 1, 'root "SFX" is a user bin, moved as a folder', JSON.stringify(r23.counts));
ok(!!childBin(childBin(childBin(t23.root, '4. Audio'), '2. SFX'), 'SFX'), 'root "SFX" → "4. Audio/2. SFX/SFX" (all-sfx folder rule)');

/* ---------- MotionBro sound-pack inbox ---------- */

console.log('MotionBro sound-pack inbox:');
var t24 = makeRoot();
var mb24 = bin(t24.root, 'MotionBro');
leaf(mb24, 'AMZA - Hit - Deep Gong.mp3', { seconds: 5 });
leaf(mb24, 'DA - Bells - 1.mp3', { seconds: 2 });
leaf(bin(mb24, 'Dark FX'), 'AMZA - Dark FX - Error.mp3', { seconds: 3 });
var r24 = runSmartBins(t24.app);
ok(r24.ok === true, 'run ok', JSON.stringify(r24));
ok(!childBin(t24.root, 'MotionBro'), 'emptied inbox bin deleted from the root');
var sfx24 = childBin(childBin(childBin(t24.root, '4. Audio'), '2. SFX'), 'MotionBro');
ok(!!sfx24, '"2. SFX/MotionBro" namespace created');
ok(hasLeaves(sfx24, ['AMZA - Hit - Deep Gong.mp3', 'DA - Bells - 1.mp3']), 'pack audio → "2. SFX/MotionBro" regardless of dash-mask names', JSON.stringify(leafNames(sfx24)));
ok(hasLeaves(childBin(sfx24, 'Dark FX'), ['AMZA - Dark FX - Error.mp3']), 'pack subfolder structure preserved', JSON.stringify(leafNames(childBin(sfx24, 'Dark FX'))));
assertFullSkeleton(t24.root, 't24');

var t25 = makeRoot();
var mb25 = bin(t25.root, 'MotionBro');
leaf(mb25, 'USFX - Impact - 3.wav');
leaf(mb25, 'preview.mp4');
runSmartBins(t25.app);
ok(hasLeaves(childBin(childBin(childBin(t25.root, '4. Audio'), '2. SFX'), 'MotionBro'), ['USFX - Impact - 3.wav']), 'audio extracted to "2. SFX/MotionBro"');
ok(hasLeaves(childBin(childBin(t25.root, '1. Video'), 'MotionBro'), ['preview.mp4']), 'non-audio → "1. Video/MotionBro"');
ok(!childBin(t25.root, 'MotionBro'), 'inbox deleted after full extraction');

var t26 = makeRoot();
leaf(bin(t26.root, 'MotionBro'), 'Ivanov - Pobeda.mp3');
runSmartBins(t26.app);
ok(hasLeaves(childBin(childBin(childBin(t26.root, '4. Audio'), '2. SFX'), 'MotionBro'), ['Ivanov - Pobeda.mp3']), 'music-named file in the inbox → SFX (location beats the name)');

var t27 = makeRoot();
leaf(bin(t27.root, 'motionbro'), 'KF - UI Click - 2.mp3');
runSmartBins(t27.app);
ok(!childBin(t27.root, 'motionbro') && hasLeaves(childBin(childBin(childBin(t27.root, '4. Audio'), '2. SFX'), 'motionbro'), ['KF - UI Click - 2.mp3']), 'inbox name is case-insensitive');

var t28 = makeRoot();
var mb28 = bin(t28.root, 'MotionBro');
var locked28 = leaf(mb28, 'locked.wav');
locked28.moveBin = function () { throw new Error('locked'); };
var r28 = runSmartBins(t28.app);
ok(r28.ok === false && r28.message.indexOf('Errors:') >= 0, 'move failure reported', JSON.stringify(r28));
ok(!!childBin(t28.root, 'MotionBro') && hasLeaves(childBin(t28.root, 'MotionBro'), ['locked.wav']), 'inbox kept when a move fails (nothing deleted)');

var t29 = makeRoot();
var stuff29 = bin(t29.root, 'Stuff');
leaf(bin(stuff29, 'MotionBro'), 'SCH - Button - 1.mp3');
runSmartBins(t29.app);
var sfxStuff = childBin(childBin(t29.root, '4. Audio'), '2. SFX');
ok(!!childBin(sfxStuff, 'Stuff') && hasLeaves(childBin(childBin(sfxStuff, 'Stuff'), 'MotionBro'), ['SCH - Button - 1.mp3']), 'nested inbox bin: parent folder sorts by forced-sfx majority, no extraction/delete', JSON.stringify(childBins(sfxStuff).map(function (b) { return b.name; })));

var t30 = makeRoot();
leaf(bin(t30.root, 'MotionBro'), 'DA - Coin - 1.mp3');
runSmartBins(t30.app);
leaf(bin(t30.root, 'MotionBro'), 'DA - Coin - 2.mp3'); /* plugin re-import */
var r30b = runSmartBins(t30.app);
var sfx30 = childBin(childBin(childBin(t30.root, '4. Audio'), '2. SFX'), 'MotionBro');
ok(hasLeaves(sfx30, ['DA - Coin - 1.mp3', 'DA - Coin - 2.mp3']), 're-import appends into the same "2. SFX/MotionBro"', JSON.stringify(leafNames(sfx30)));
ok(!childBin(t30.root, 'MotionBro'), 'recreated inbox deleted again');
var r30c = runSmartBins(t30.app);
ok(r30c.ok === true && r30c.message.indexOf('Nothing to organize') === 0, 'run after extraction is a no-op', r30c.message);

/* ---------- Motion Graphics Template Media inbox ---------- */

console.log('Motion Graphics Template Media inbox:');
var t31 = makeRoot();
var mgt31 = bin(t31.root, 'Motion Graphics Template Media');
leaf(mgt31, 'template_bg.mp4');
leaf(mgt31, 'template_overlay.png');
leaf(bin(mgt31, 'Assets'), 'template_sound.wav');
runSmartBins(t31.app);
var mogrt31 = childBin(childBin(t31.root, '2. Graphics'), '2. Mogrt');
ok(hasLeaves(mogrt31, ['template_bg.mp4', 'template_overlay.png', 'template_sound.wav']), 'mogrt media → "2. Graphics/2. Mogrt" flat (all types)', JSON.stringify(leafNames(mogrt31)));
ok(!childBin(mogrt31, 'Assets'), 'subfolder structure is not recreated');
ok(!childBin(t31.root, 'Motion Graphics Template Media'), 'emptied bin deleted');
var r31b = runSmartBins(t31.app);
ok(r31b.ok === true && r31b.message.indexOf('Nothing to organize') === 0, 're-run is a no-op — media is not evicted from "2. Mogrt"', r31b.message);

var t32 = makeRoot();
var mgt32 = bin(t32.root, 'Motion Graphics Template Media');
var locked32 = leaf(mgt32, 'locked.png');
locked32.moveBin = function () { throw new Error('locked'); };
var r32 = runSmartBins(t32.app);
ok(r32.ok === false && r32.message.indexOf('Errors:') >= 0, 'move failure reported', JSON.stringify(r32));
ok(!!childBin(t32.root, 'Motion Graphics Template Media'), 'bin kept when a move fails');

var t33 = makeRoot();
leaf(bin(t33.root, 'Motion Graphics Template Media'), 'a.mp4');
runSmartBins(t33.app);
leaf(bin(t33.root, 'Motion Graphics Template Media'), 'b.mp4'); /* Premiere re-created the bin */
runSmartBins(t33.app);
ok(hasLeaves(childBin(childBin(t33.root, '2. Graphics'), '2. Mogrt'), ['a.mp4', 'b.mp4']), 're-created bin appends into the same "2. Mogrt"');
ok(!childBin(t33.root, 'Motion Graphics Template Media'), 're-created bin deleted again');

var t34 = makeRoot();
bin(t34.root, 'Motion Graphics Template Media'); /* empty inbox */
runSmartBins(t34.app);
ok(!!childBin(t34.root, 'Motion Graphics Template Media'), 'empty bin is left alone');

/* ---------- сфх marker and "Audio Extracted" sub-bin ---------- */

console.log('сфх marker and "Audio Extracted" sub-bin:');
var t35 = makeRoot();
leaf(t35.root, 'сфх 01.wav');           /* сфх as a word */
leaf(t35.root, 'сфх01.wav');            /* сфх as a token prefix */
leaf(t35.root, 'СФХ - ремикс.wav');     /* сфх is decisive — beats the music mask */
leaf(t35.root, 'MyVideo_Audio Extracted.wav');  /* premiere "Extract Audio" output */
leaf(t35.root, 'Интервью_Audio Extracted.wav'); /* extracted beats spoken markers */
leaf(t35.root, 'Clip 12.wav', { path: 'C:\\media\\Interview_Audio Extracted.wav' }); /* marker in the media base */
leaf(t35.root, 'extractor.wav');        /* no false positive from a substring */
var r35 = runSmartBins(t35.app);
var a35 = childBin(t35.root, '4. Audio');
ok(hasLeaves(childBin(a35, '2. SFX'), ['СФХ - ремикс.wav', 'сфх 01.wav', 'сфх01.wav']),
  'сфх → "2. SFX" (decisive, beats the music mask)', JSON.stringify(leafNames(childBin(a35, '2. SFX'))));
ok(hasLeaves(childBin(a35, '3. Audio Extracted'), ['Clip 12.wav', 'MyVideo_Audio Extracted.wav', 'Интервью_Audio Extracted.wav']),
  '"audio extracted" → "3. Audio Extracted" (beats spoken markers, media base too)', JSON.stringify(leafNames(childBin(a35, '3. Audio Extracted'))));
ok(hasLeaves(a35, ['extractor.wav']), 'no false positives: "extractor" stays in "4. Audio" root', JSON.stringify(leafNames(a35)));
ok(r35.counts.sfx === 3 && r35.counts.extracted === 3, 'counts: sfx 3, extracted 3', JSON.stringify(r35.counts));
ok(r35.message.indexOf('Audio 7 (SFX 3, Extracted 3)') >= 0, 'message shows Extracted subtotal', r35.message);

var t36 = makeRoot();
var a36 = bin(t36.root, '4. Audio');
leaf(bin(a36, '2. SFX'), 'Clip_Audio Extracted.wav');
leaf(bin(a36, '1. Music'), 'Video_Audio Extracted.wav');
runSmartBins(t36.app);
ok(hasLeaves(childBin(a36, '2. SFX'), ['Clip_Audio Extracted.wav']) &&
   hasLeaves(childBin(a36, '1. Music'), ['Video_Audio Extracted.wav']),
  'extracted files inherited in "1. Music"/"2. SFX" stay put (no healing)',
  JSON.stringify([leafNames(childBin(a36, '2. SFX')), leafNames(childBin(a36, '1. Music'))]));

var t37 = makeRoot();
var ex37 = bin(t37.root, 'From Video');
leaf(ex37, 'A_Audio Extracted.wav');
leaf(ex37, 'B_Audio Extracted.wav');
runSmartBins(t37.app);
ok(!!childBin(childBin(childBin(t37.root, '4. Audio'), '3. Audio Extracted'), 'From Video'),
  'all-extracted folder → "3. Audio Extracted/<folder>"');

/* ---------- Smart Nest inbox ---------- */

console.log('Smart Nest inbox:');
var t38 = makeRoot();
var sn38 = bin(t38.root, 'Smart Nest');
leaf(sn38, 'Hero Shot', { seq: true });        /* renamed nest */
leaf(sn38, 'Nested Sequence 01', { seq: true });
leaf(sn38, 'preview.mp4');
var r38 = runSmartBins(t38.app);
ok(r38.ok === true, 'run ok', JSON.stringify(r38));
ok(!childBin(t38.root, 'Smart Nest'), 'emptied inbox bin deleted from the root');
var ns38 = childBin(childBin(childBin(t38.root, '9. Other'), '1. Nested Sequences'), 'Smart Nest');
ok(!!ns38, '"1. Nested Sequences/Smart Nest" namespace created');
ok(hasLeaves(ns38, ['Hero Shot', 'Nested Sequence 01']), 'renamed nests → "1. Nested Sequences/Smart Nest" (location beats the name)', JSON.stringify(ns38 ? leafNames(ns38) : null));
ok(hasLeaves(childBin(childBin(t38.root, '1. Video'), 'Smart Nest'), ['preview.mp4']), 'non-sequence → "1. Video/Smart Nest"');
assertFullSkeleton(t38.root, 't38');

var t39 = makeRoot();
leaf(bin(t39.root, 'smart nest'), 'Cool Clip', { seq: true });
runSmartBins(t39.app);
ok(!childBin(t39.root, 'smart nest') && hasLeaves(childBin(childBin(childBin(t39.root, '9. Other'), '1. Nested Sequences'), 'smart nest'), ['Cool Clip']), 'inbox name is case-insensitive');

var t40 = makeRoot();
var sn40 = bin(t40.root, 'Smart Nest');
var locked40 = leaf(sn40, 'locked nest', { seq: true });
locked40.moveBin = function () { throw new Error('locked'); };
var r40 = runSmartBins(t40.app);
ok(r40.ok === false && r40.message.indexOf('Errors:') >= 0, 'move failure reported', JSON.stringify(r40));
ok(!!childBin(t40.root, 'Smart Nest') && hasLeaves(childBin(t40.root, 'Smart Nest'), ['locked nest']), 'inbox kept when a move fails (nothing deleted)');

var t41 = makeRoot();
var scene41 = bin(t41.root, 'Scene');
leaf(bin(scene41, 'Smart Nest'), 'Walk Cycle', { seq: true });
runSmartBins(t41.app);
var sceneNs41 = childBin(childBin(childBin(t41.root, '9. Other'), '1. Nested Sequences'), 'Scene');
var snBin41 = sceneNs41 ? childBin(sceneNs41, 'Smart Nest') : null;
ok(!!sceneNs41, 'nested inbox bin: parent folder sorts by forced-nest majority, no extraction/delete');
ok(!!snBin41 && hasLeaves(snBin41, ['Walk Cycle']), 'inner Smart Nest bin kept as-is inside the moved folder');

var t42 = makeRoot();
var sn42 = bin(t42.root, 'Smart Nest');
leaf(bin(sn42, 'Scene 1'), 'Clip A', { seq: true });
runSmartBins(t42.app);
leaf(bin(t42.root, 'Smart Nest'), 'Clip B', { seq: true }); /* command re-run */
runSmartBins(t42.app);
var ns42 = childBin(childBin(childBin(t42.root, '9. Other'), '1. Nested Sequences'), 'Smart Nest');
ok(!!ns42 && hasLeaves(childBin(ns42, 'Scene 1'), ['Clip A']), 'subfolder structure preserved', JSON.stringify(ns42 ? JSON.stringify(childBins(ns42).map(function (b) { return b.name; })) : null));
ok(hasLeaves(ns42, ['Clip B']), 're-created inbox appends into the same "1. Nested Sequences/Smart Nest"');
ok(!childBin(t42.root, 'Smart Nest'), 'recreated inbox deleted again');

var t43 = makeRoot();
bin(t43.root, 'Smart Nest'); /* empty inbox */
runSmartBins(t43.app);
ok(!!childBin(t43.root, 'Smart Nest'), 'empty bin is left alone');

/* ---------- summary ---------- */

console.log('');
if (failed === 0) {
  console.log('All tests passed: ' + passed);
  process.exit(0);
} else {
  console.log('passed: ' + passed + ', failed: ' + failed);
  process.exit(1);
}
