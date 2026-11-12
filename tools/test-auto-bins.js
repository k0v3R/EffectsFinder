'use strict';
/*
 * EffectsFinder Auto Bins command tests (com.effectsfinder/commands/Auto Bins.jsx).
 * The real command body runs against a minimal Premiere project mock in Node.
 * Run: node tools/test-auto-bins.js
 * Exit code: 0 — all tests passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', 'com.effectsfinder', 'commands', 'Auto Bins.jsx');
var src = fs.readFileSync(srcPath, 'utf8').replace(/^\uFEFF/, '');
var runAutoBins = new Function('app', src);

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

function leafNames(binItem) {
  return binItem.__kids.filter(function (c) { return c.type !== BIN; })
    .map(function (c) { return c.name; })
    .sort();
}

function hasLeaves(binItem, names) {
  if (!binItem) return false;
  var got = leafNames(binItem);
  var want = names.slice().sort();
  return JSON.stringify(got) === JSON.stringify(want);
}

var AB_ALL_BINS = ['Video', 'Audio', 'Images', 'Graphics', 'Sequences', 'Nested Sequences', 'Premiere Items', 'Other'];
var SMART_BINS_NAMES = ['0. Sequences', '1. Video', '2. Graphics', '3. Images', '4. Audio', '9. Other'];

function assertFullSkeleton(root, label) {
  for (var i = 0; i < AB_ALL_BINS.length; i++) {
    ok(!!childBin(root, AB_ALL_BINS[i]), label + ': bin "' + AB_ALL_BINS[i] + '" exists');
  }
}

function assertNoSmartScheme(root, label) {
  for (var i = 0; i < SMART_BINS_NAMES.length; i++) {
    ok(!childBin(root, SMART_BINS_NAMES[i]), label + ': no numbered "' + SMART_BINS_NAMES[i] + '" bin');
  }
  var audio = childBin(root, 'Audio');
  var subBins = audio ? audio.__kids.filter(function (c) { return c.type === BIN; }) : [];
  ok(subBins.length === 0, label + ': "Audio" has no sub-bins (no Music/SFX)', JSON.stringify(subBins.map(function (b) { return b.name; })));
}

/* ---------- no project ---------- */

console.log('no project:');
var noRes = runAutoBins({});
ok(noRes && noRes.ok === false && /No project open/.test(noRes.message), 'no project → honest error', JSON.stringify(noRes));

/* ---------- fresh project: extension-only sort ---------- */

console.log('fresh project sort:');
var t1 = makeRoot();
leaf(t1.root, 'Main Seq', { seq: true });
leaf(t1.root, 'Nested Sequence 01', { seq: true });
leaf(t1.root, '\u0412\u043b\u043e\u0436\u0435\u043d\u043d\u0430\u044f \u043f\u043e\u0441\u043b\u0435\u0434\u043e\u0432\u0430\u0442\u0435\u043b\u044c\u043d\u043e\u0441\u0442\u044c 02', { seq: true });
leaf(t1.root, 'Adjustment Layer', { adj: true });
leaf(t1.root, 'clip.mp4');
leaf(t1.root, 'song.mp3');
leaf(t1.root, 'pic.png');
leaf(t1.root, 'anim.aep');
leaf(t1.root, 'lower-third.mogrt');
leaf(t1.root, 'Color Matte'); /* no extension at all */
leaf(t1.root, 'readme.txt');
leaf(t1.root, 'ref.prproj');
var r1 = runAutoBins(t1.app);
ok(r1.ok === true, 'run ok', JSON.stringify(r1));
ok(hasLeaves(childBin(t1.root, 'Sequences'), ['Main Seq']), 'sequence → "Sequences"', JSON.stringify(leafNames(childBin(t1.root, 'Sequences'))));
ok(hasLeaves(childBin(t1.root, 'Nested Sequences'), ['Nested Sequence 01', '\u0412\u043b\u043e\u0436\u0435\u043d\u043d\u0430\u044f \u043f\u043e\u0441\u043b\u0435\u0434\u043e\u0432\u0430\u0442\u0435\u043b\u044c\u043d\u043e\u0441\u0442\u044c 02']), 'nested sequences by name (EN + RU) → "Nested Sequences"', JSON.stringify(leafNames(childBin(t1.root, 'Nested Sequences'))));
ok(hasLeaves(childBin(t1.root, 'Video'), ['clip.mp4']), 'video ext → "Video"', JSON.stringify(leafNames(childBin(t1.root, 'Video'))));
ok(hasLeaves(childBin(t1.root, 'Audio'), ['song.mp3']), 'audio ext → "Audio"', JSON.stringify(leafNames(childBin(t1.root, 'Audio'))));
ok(hasLeaves(childBin(t1.root, 'Images'), ['pic.png']), 'image ext → "Images"', JSON.stringify(leafNames(childBin(t1.root, 'Images'))));
ok(hasLeaves(childBin(t1.root, 'Graphics'), ['anim.aep', 'lower-third.mogrt']), 'aep/mogrt → "Graphics"', JSON.stringify(leafNames(childBin(t1.root, 'Graphics'))));
ok(hasLeaves(childBin(t1.root, 'Premiere Items'), ['Adjustment Layer', 'Color Matte']), 'adjustment layer + no-extension item → "Premiere Items"', JSON.stringify(leafNames(childBin(t1.root, 'Premiere Items'))));
ok(hasLeaves(childBin(t1.root, 'Other'), ['readme.txt', 'ref.prproj']), 'unknown ext → "Other"', JSON.stringify(leafNames(childBin(t1.root, 'Other'))));
ok(t1.root.__kids.filter(function (c) { return c.type !== BIN; }).length === 0, 'no loose leaves left at the root');
ok(r1.counts.video === 1 && r1.counts.audio === 1 && r1.counts.images === 1 && r1.counts.graphics === 2, 'counts: media categories', JSON.stringify(r1.counts));
ok(r1.counts.sequences === 1 && r1.counts.nested === 2 && r1.counts.premiereItems === 2 && r1.counts.other === 2, 'counts: sequences/premiere/other', JSON.stringify(r1.counts));
ok(r1.message.indexOf('Sorted: Video 1') === 0, 'message starts with "Sorted: Video 1"', r1.message);
assertFullSkeleton(t1.root, 't1');
assertNoSmartScheme(t1.root, 't1');

/* ---------- extensions only: no smart rules ---------- */

console.log('extensions only (no smart rules):');
var t2 = makeRoot();
leaf(t2.root, 'packshot_render.mov');           /* graphics keyword must be ignored */
leaf(t2.root, 'Ivanov - Pobeda.mp3', { seconds: 200 }); /* music mask must be ignored */
leaf(t2.root, 'boom.wav', { seconds: 3 });      /* short audio is still just audio */
runAutoBins(t2.app);
ok(hasLeaves(childBin(t2.root, 'Video'), ['packshot_render.mov']), 'keyword "packshot" ignored → "Video"', JSON.stringify(leafNames(childBin(t2.root, 'Video'))));
ok(hasLeaves(childBin(t2.root, 'Audio'), ['Ivanov - Pobeda.mp3', 'boom.wav']), 'music mask and duration ignored → plain "Audio"', JSON.stringify(leafNames(childBin(t2.root, 'Audio'))));
assertNoSmartScheme(t2.root, 't2');

/* ---------- renamed item: extension from the media path ---------- */

console.log('renamed item:');
var t3 = makeRoot();
leaf(t3.root, 'My Song', { path: 'C:\\media\\Ivanov - Pobeda.mp3' });
runAutoBins(t3.app);
ok(hasLeaves(childBin(t3.root, 'Audio'), ['My Song']), 'no ext in the name → ext from the media path → "Audio"', JSON.stringify(leafNames(childBin(t3.root, 'Audio'))));

/* ---------- imported MOGRT: Premiere strips the extension ---------- */

console.log('imported mogrt (no extension in name):');
var t8 = makeRoot();
leaf(t8.root, 'Lower Third 3', { mogrt: true }); /* isMGT() → true, empty media path */
leaf(t8.root, 'Logo Sting', { path: 'C:\\Users\\u\\AppData\\Roaming\\Adobe\\Common\\Motion Graphics Template Media\\AB12CD34\\logo.aegraphic' }); /* cache path, no isMGT method on the mock */
runAutoBins(t8.app);
ok(hasLeaves(childBin(t8.root, 'Graphics'), ['Lower Third 3', 'Logo Sting']), 'mogrt via isMGT() / .aegraphic media path → "Graphics"', JSON.stringify(leafNames(childBin(t8.root, 'Graphics'))));

/* ---------- Premiere "Motion Graphics Template Media" folder ---------- */

console.log('mogrt media folder at the root (sorted like any folder, never deleted):');
var t9 = makeRoot();
var mgt9 = bin(t9.root, 'Motion Graphics Template Media');
leaf(mgt9, '[Toko] Text Message_05', { path: 'D:\\proj\\Motion Graphics Template Media\\id1\\[Toko] Text Message_05.aegraphic' });
leaf(mgt9, '\u0421\u0438\u0431\u0443\u0440 \u0422\u0438\u0442\u0440', { path: 'D:\\proj\\Motion Graphics Template Media\\id2\\\u0421\u0438\u0431\u0443\u0440 \u0422\u0438\u0442\u0440.aegraphic' });
var r9 = runAutoBins(t9.app);
ok(r9.ok === true, 'run ok', JSON.stringify(r9));
var gfx9 = childBin(t9.root, 'Graphics');
ok(!!gfx9 && !!childBin(gfx9, 'Motion Graphics Template Media'), 'folder moved whole into "Graphics" (not deleted)');
ok(r9.counts.folders === 1 && r9.counts.graphics === 2, 'counts: one folder, two graphics', JSON.stringify(r9.counts));
ok(hasLeaves(childBin(gfx9, 'Motion Graphics Template Media'), ['[Toko] Text Message_05', '\u0421\u0438\u0431\u0443\u0440 \u0422\u0438\u0442\u0440']), 'mogrt media → "Graphics/Motion Graphics Template Media"', JSON.stringify(childBin(gfx9, 'Motion Graphics Template Media') ? leafNames(childBin(gfx9, 'Motion Graphics Template Media')) : null));
var r9b = runAutoBins(t9.app);
ok(r9b.ok === true && r9b.message === 'Nothing to sort — no items outside the category bins.', 're-run is a no-op — folder stays in "Graphics"', r9b.message);

console.log('mogrt media folder buried in a category bin (left alone like any user folder):');
var t10 = makeRoot();
var other10 = bin(t10.root, 'Other');
var mgt10 = bin(other10, 'Motion Graphics Template Media');
leaf(mgt10, '\u0421\u0438\u0431\u0443\u0440 \u0422\u0438\u0442\u0440', { path: 'D:\\proj\\Motion Graphics Template Media\\id2\\\u0421\u0438\u0431\u0443\u0440 \u0422\u0438\u0442\u0440.aegraphic' });
leaf(other10, 'readme.txt');
var r10 = runAutoBins(t10.app);
ok(r10.ok === true, 'run ok', JSON.stringify(r10));
ok(r10.message === 'Nothing to sort — no items outside the category bins.', 'nothing moved: sub-bins inside category bins are untouched', r10.message);
ok(!!childBin(other10, 'Motion Graphics Template Media'), 'buried folder is not touched inside "Other"');
ok(hasLeaves(childBin(other10, 'Motion Graphics Template Media'), ['\u0421\u0438\u0431\u0443\u0440 \u0422\u0438\u0442\u0440']), 'its mogrt stays inside it', JSON.stringify(childBin(other10, 'Motion Graphics Template Media') ? leafNames(childBin(other10, 'Motion Graphics Template Media')) : null));
ok(hasLeaves(childBin(t10.root, 'Other'), ['readme.txt']), 'regular unknown-ext item stays in "Other"');

/* ---------- whole folder ---------- */

console.log('whole folder:');
var t4 = makeRoot();
var alb = bin(t4.root, 'Album');
leaf(alb, '01.mp4');
leaf(alb, '02.mp4');
var r4 = runAutoBins(t4.app);
ok(r4.counts.folders === 1, 'one folder moved', JSON.stringify(r4.counts));
ok(!childBin(t4.root, 'Album'), 'original folder left the root');
ok(!!childBin(childBin(t4.root, 'Video'), 'Album'), 'all-video folder → "Video/Album"');

/* ---------- mixed folder split ---------- */

console.log('mixed folder split:');
var t5 = makeRoot();
var cam = bin(t5.root, 'Cam01');
leaf(cam, 'day1.mp4');
leaf(cam, 'day2.mp4');
leaf(cam, 'ambient.wav');
runAutoBins(t5.app);
ok(hasLeaves(childBin(childBin(t5.root, 'Video'), 'Cam01'), ['day1.mp4', 'day2.mp4']), 'majority (video) → "Video/Cam01"');
ok(hasLeaves(childBin(childBin(t5.root, 'Audio'), 'Cam01'), ['ambient.wav']), 'minority mirror "Audio/Cam01" keeps the wav');

/* ---------- self-healing ---------- */

console.log('self-healing:');
var t6 = makeRoot();
var v6 = bin(t6.root, 'Video');
leaf(v6, 'song.mp3');
leaf(bin(t6.root, 'Audio'), 'clip.mp4');
leaf(v6, 'Main Seq', { seq: true });
leaf(bin(t6.root, 'Other'), 'Adjustment Layer', { adj: true });
runAutoBins(t6.app);
ok(hasLeaves(childBin(t6.root, 'Audio'), ['song.mp3']), 'mp3 in "Video" heals → "Audio"', JSON.stringify(leafNames(childBin(t6.root, 'Audio'))));
ok(hasLeaves(childBin(t6.root, 'Video'), ['clip.mp4']), 'mp4 in "Audio" heals → "Video"', JSON.stringify(leafNames(childBin(t6.root, 'Video'))));
ok(hasLeaves(childBin(t6.root, 'Sequences'), ['Main Seq']), 'sequence in "Video" heals → "Sequences"');
ok(hasLeaves(childBin(t6.root, 'Premiere Items'), ['Adjustment Layer']), 'adjustment layer in "Other" heals → "Premiere Items"');

/* ---------- idempotency ---------- */

console.log('idempotency:');
var r1b = runAutoBins(t1.app);
ok(r1b.ok === true && r1b.message === 'Nothing to sort — no items outside the category bins.', 'second run is a no-op', r1b.message);
assertFullSkeleton(t1.root, 're-run');
ok(hasLeaves(childBin(t1.root, 'Video'), ['clip.mp4']), 'files stay put on re-run');

/* ---------- Smart-Bins numbered bins are user bins ---------- */

console.log('Smart-Bins numbered bins are user bins:');
var t7 = makeRoot();
leaf(bin(t7.root, '1. Video'), 'song.mp3');
leaf(bin(t7.root, '4. Audio'), 'clip.mp4');
var r7 = runAutoBins(t7.app);
ok(r7.ok === true, 'run ok', JSON.stringify(r7));
ok(!!childBin(childBin(t7.root, 'Audio'), '1. Video') && hasLeaves(childBin(childBin(t7.root, 'Audio'), '1. Video'), ['song.mp3']), 'homogeneous numbered bin moves whole: "1. Video" → "Audio/1. Video"');
ok(!!childBin(childBin(t7.root, 'Video'), '4. Audio') && hasLeaves(childBin(childBin(t7.root, 'Video'), '4. Audio'), ['clip.mp4']), '"4. Audio" → "Video/4. Audio"');
ok(r7.counts.folders === 2, 'two numbered bins re-filed as folders', JSON.stringify(r7.counts));

/* ---------- summary ---------- */

console.log('');
if (failed === 0) {
  console.log('All tests passed: ' + passed);
  process.exit(0);
} else {
  console.log('passed: ' + passed + ', failed: ' + failed);
  process.exit(1);
}
