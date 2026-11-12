// Auto Bins — sort project sources into extension-based bins: "Video", "Audio", "Images", "Graphics", "Sequences", "Nested Sequences", "Premiere Items", "Other" (no numbering, no smart rules).
/*
 * Built-in EffectsFinder command. Same mechanics as Smart Bins (flat bins,
 * safe re-runs, folder whole-move / mirror split, self-healing, all bins
 * created even when empty) but the classification is dumb — extensions
 * only: no keywords, no duration, no music mask.
 *  - category bins are created at the project root when missing, FLAT and
 *    UNNUMBERED: "Video", "Audio", "Images", "Graphics", "Sequences",
 *    "Nested Sequences", "Premiere Items", "Other"; after every run all of
 *    them exist, even the empty ones;
 *  - classification:
 *      a sequence named "Nested Sequence…" (also the Russian default) →
 *      "Nested Sequences" (by name, like Smart Bins); any other sequence →
 *      "Sequences";
 *      adjustment layer (native flag) → "Premiere Items";
 *      video extensions → "Video"; audio extensions → "Audio";
 *      image extensions → "Images"; .aep/.aepx/.mogrt → "Graphics";
 *      no extension at all (color mattes, legacy titles…) → "Premiere
 *      Items"; everything else (.prproj, .txt…) → "Other";
 *    the extension comes from the item name, falling back to the media
 *    file name (matters for renamed items);
 *  - items already inside the category bins are never touched, so the
 *    command is safe to re-run; a loose leaf sitting directly in a
 *    category bin but classifying elsewhere is re-filed to the right bin
 *    (self-healing); user sub-bins inside are not touched;
 *  - a folder whose files all belong to one category moves there whole;
 *    a mixed folder is split: the original follows the majority of its
 *    files (ties: Video → Graphics → Images → Audio → Sequences →
 *    Nested Sequences → Premiere Items → Other), every other category
 *    gets a mirror copy of the folder holding just its files, subfolder
 *    structure preserved;
 *  - every bin except the eight category bins is a user bin and is sorted
 *    like any folder — including the numbered "0. Sequences"… bins of the
 *    Smart Bins scheme: whichever command runs last defines the layout;
 *  - nothing is ever deleted.
 */

if (!app.project) return { ok: false, message: 'No project open in Premiere.' };

var AB_ROOT = app.project.rootItem;
var AB_BIN_TYPE = 2; /* ProjectItemType.BIN */
try { if (typeof ProjectItemType !== 'undefined' && ProjectItemType.BIN !== undefined) AB_BIN_TYPE = ProjectItemType.BIN; } catch (eBin) {}

var AB_CAT = {
  VIDEO:     { name: 'Video' },
  GRAPHICS:  { name: 'Graphics' },
  IMAGES:    { name: 'Images' },
  AUDIO:     { name: 'Audio' },
  SEQUENCES: { name: 'Sequences' },
  NESTED:    { name: 'Nested Sequences' },
  PREMIERE:  { name: 'Premiere Items' },
  OTHER:     { name: 'Other' }
};

/* Majority tie-break order. */
var AB_CAT_ORDER = [AB_CAT.VIDEO, AB_CAT.GRAPHICS, AB_CAT.IMAGES, AB_CAT.AUDIO, AB_CAT.SEQUENCES, AB_CAT.NESTED, AB_CAT.PREMIERE, AB_CAT.OTHER];
var AB_CATEGORY_BIN_NAMES = {
  'Video': true, 'Audio': true, 'Images': true, 'Graphics': true,
  'Sequences': true, 'Nested Sequences': true, 'Premiere Items': true, 'Other': true
};

var AB_VIDEO_EXT = { mp4: 1, mov: 1, mxf: 1, avi: 1, mkv: 1, mts: 1, m2ts: 1, wmv: 1, flv: 1, webm: 1,
  mpg: 1, mpeg: 1, m4v: 1, '3gp': 1, '3g2': 1, m2v: 1, vob: 1, ts: 1, m2t: 1, dv: 1, ogv: 1 };
var AB_AUDIO_EXT = { wav: 1, mp3: 1, aac: 1, m4a: 1, aif: 1, aiff: 1, aifc: 1, flac: 1, ogg: 1, oga: 1,
  wma: 1, ac3: 1, amr: 1, asnd: 1, mpa: 1, m4b: 1 };
var AB_IMAGE_EXT = { psd: 1, psb: 1, ai: 1, png: 1, jpg: 1, jpeg: 1, jfif: 1, tif: 1, tiff: 1, bmp: 1,
  gif: 1, webp: 1, tga: 1, icb: 1, vda: 1, exr: 1, dpx: 1, cin: 1, svg: 1, heic: 1, heif: 1,
  cr2: 1, cr3: 1, nef: 1, arw: 1, dng: 1, raf: 1, orf: 1, rw2: 1, pef: 1, srw: 1, ico: 1, pbm: 1, pgm: 1, ppm: 1 };
var AB_GFX_EXT = { aep: 1, aepx: 1, mogrt: 1 };

var AB_stats = { Video: 0, Audio: 0, Images: 0, Graphics: 0, Sequences: 0, 'Nested Sequences': 0, 'Premiere Items': 0, Other: 0, folders: 0 };
var AB_errors = [];

function abExtOf(s) {
  var m = /\.([A-Za-z0-9]+)$/.exec(String(s == null ? '' : s));
  return m ? m[1].toLowerCase() : '';
}

function abBaseName(p) {
  var s = String(p == null ? '' : p);
  var i1 = s.lastIndexOf('\\');
  var i2 = s.lastIndexOf('/');
  var i = (i1 > i2) ? i1 : i2;
  return (i >= 0) ? s.substring(i + 1) : s;
}

/* Extension from the item name, falling back to the media file name
   (matters when the user renamed the project item). */
function abSourceExt(item, name) {
  var e = abExtOf(name);
  if (e) return e;
  try {
    return abExtOf(abBaseName(item.getMediaPath()));
  } catch (eM) {
    return '';
  }
}

function abIsSequence(item) {
  try { return (typeof item.isSequence === 'function') && item.isSequence(); } catch (eS) { return false; }
}

/* MOGRT: Premiere strips the .mogrt extension from the item name on import;
   the media path points at the unpacked .aegraphic cache (or is empty).
   isMGT() is undocumented but present on ProjectItem since CC 2018. */
function abIsMogrt(item) {
  try { if ((typeof item.isMGT === 'function') && item.isMGT()) return true; } catch (eG) {}
  try {
    var e = abExtOf(abBaseName(item.getMediaPath()));
    if (e === 'mogrt' || e === 'aegraphic') return true;
  } catch (eP) {}
  return false;
}

function abClassify(item) {
  var name = '';
  try { name = String(item.name); } catch (eN) {}
  if (abIsSequence(item)) {
    var low = name.toLowerCase();
    if (low.indexOf('nested sequence') === 0 || low.indexOf('вложенная последовательность') === 0) {
      return AB_CAT.NESTED;
    }
    return AB_CAT.SEQUENCES;
  }
  /* Native adjustment-layer flag (Premiere 26.x) — always Premiere Items. */
  try {
    if ((typeof item.isAdjustmentLayer === 'function') && item.isAdjustmentLayer()) {
      return AB_CAT.PREMIERE;
    }
  } catch (eA) {}
  if (abIsMogrt(item)) return AB_CAT.GRAPHICS;
  var e = abSourceExt(item, name);
  if (AB_VIDEO_EXT[e]) return AB_CAT.VIDEO;
  if (AB_AUDIO_EXT[e]) return AB_CAT.AUDIO;
  if (AB_IMAGE_EXT[e]) return AB_CAT.IMAGES;
  if (AB_GFX_EXT[e]) return AB_CAT.GRAPHICS;
  if (!e) return AB_CAT.PREMIERE; /* color mattes, legacy titles… */
  return AB_CAT.OTHER;
}

/* Find a child bin by exact name; null when missing (never creates). */
function abFindChild(parent, binName) {
  var kids = parent.children;
  var n = kids.numItems;
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    try {
      if (ch && ch.type === AB_BIN_TYPE && String(ch.name) === binName) return ch;
    } catch (eT) {}
  }
  return null;
}

/* Find a child bin by exact name, create it when missing; null on failure. */
function abEnsureChild(parent, binName) {
  var kids = parent.children;
  var n = kids.numItems;
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    try {
      if (ch && ch.type === AB_BIN_TYPE && String(ch.name) === binName) return ch;
    } catch (eT) {}
  }
  try { parent.createBin(binName); } catch (eC) {}
  for (var j = 0; j < kids.numItems; j++) {
    var ch2 = kids[j];
    try {
      if (ch2 && ch2.type === AB_BIN_TYPE && String(ch2.name) === binName) return ch2;
    } catch (eT2) {}
  }
  return null;
}

function abCategoryBin(cat) { return abEnsureChild(AB_ROOT, cat.name); }

function abMoveInto(item, bin) {
  /* The move API on ProjectItem in Premiere 26.x is moveBin(bin) — there is
     no plain move() or moveToBin() (verified live via reflect.methods). */
  try { item.moveBin(bin); return null; } catch (e) {
    return String(e.message || e);
  }
}

function abHasLeaves(bin) {
  var kids = bin.children;
  var n = kids.numItems;
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    if (!ch) continue;
    var t = 0;
    try { t = ch.type; } catch (eT) { t = 0; }
    if (t !== AB_BIN_TYPE) return true;
    if (abHasLeaves(ch)) return true;
  }
  return false;
}

/* All leaf items below bin (recursively), each with its path relative to bin. */
function abCollectLeaves(bin, relPath, out) {
  var kids = bin.children;
  var n = kids.numItems;
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    if (!ch) continue;
    var isBin = false;
    try { isBin = (ch.type === AB_BIN_TYPE); } catch (eT) {}
    if (isBin) {
      if (abHasLeaves(ch)) abCollectLeaves(ch, relPath.concat([String(ch.name)]), out);
    } else {
      var cls = abClassify(ch);
      out.push({ item: ch, relPath: relPath, cat: cls });
    }
  }
}

function abAnalyzeBin(bin) {
  var leaves = [];
  abCollectLeaves(bin, [], leaves);
  var counts = {};
  var total = 0;
  for (var i = 0; i < leaves.length; i++) {
    var cn = leaves[i].cat.name;
    counts[cn] = (counts[cn] || 0) + 1;
    total++;
  }
  var majority = null;
  if (total > 0) {
    for (var p = 0; p < AB_CAT_ORDER.length; p++) {
      var c = AB_CAT_ORDER[p];
      if (!counts[c.name]) continue;
      if (majority === null || counts[c.name] > counts[majority.name]) majority = c;
    }
  }
  return { leaves: leaves, counts: counts, total: total, majority: majority };
}

function abCountLeaf(leaf) {
  AB_stats[leaf.cat.name]++;
}

/* Loose root-level item → its category bin. */
function abPlaceRootLeaf(item) {
  var cat = abClassify(item);
  var dest = abCategoryBin(cat);
  if (!dest) {
    AB_errors.push(String(item.name) + ': category bin not created');
    return;
  }
  var err = abMoveInto(item, dest);
  if (err) AB_errors.push(String(item.name) + ': ' + err);
  else AB_stats[cat.name]++;
}

/* Homogeneous bin → moved whole into its category bin. */
function abMoveWholeBin(bin, info) {
  var target = abCategoryBin(info.majority);
  if (!target) {
    AB_errors.push(String(bin.name) + ': category bin not created');
    return;
  }
  var err = abMoveInto(bin, target);
  if (err) {
    AB_errors.push(String(bin.name) + ': ' + err);
    return;
  }
  AB_stats.folders++;
  for (var i = 0; i < info.leaves.length; i++) abCountLeaf(info.leaves[i]);
}

/* Mixed bin: every minority category gets a mirror copy of the bin (same
   name, subfolder structure preserved) holding just its files; the original
   bin (now majority-only) moves to the majority category bin. */
function abSplitMixedBin(bin, info) {
  for (var p = 0; p < AB_CAT_ORDER.length; p++) {
    var cat = AB_CAT_ORDER[p];
    if (cat === info.majority) continue;
    if (!info.counts[cat.name]) continue;
    var catRoot = abCategoryBin(cat);
    if (!catRoot) {
      AB_errors.push(String(bin.name) + ': category bin ' + cat.name + ' not created');
      continue;
    }
    var mirror = abEnsureChild(catRoot, String(bin.name));
    if (!mirror) {
      AB_errors.push(String(bin.name) + ': mirror bin not created in ' + cat.name);
      continue;
    }
    for (var l = 0; l < info.leaves.length; l++) {
      var leaf = info.leaves[l];
      if (leaf.cat !== cat) continue;
      var dest = mirror;
      var okDest = true;
      for (var d = 0; d < leaf.relPath.length; d++) {
        dest = abEnsureChild(dest, leaf.relPath[d]);
        if (!dest) { okDest = false; break; }
      }
      if (!okDest) {
        AB_errors.push(String(leaf.item.name) + ': subfolder not created');
        continue;
      }
      var err = abMoveInto(leaf.item, dest);
      if (err) AB_errors.push(String(leaf.item.name) + ': ' + err);
      else abCountLeaf(leaf);
    }
  }

  var target = abCategoryBin(info.majority);
  if (!target) {
    AB_errors.push(String(bin.name) + ': category bin ' + info.majority.name + ' not created');
    return;
  }
  var err2 = abMoveInto(bin, target);
  if (err2) {
    AB_errors.push(String(bin.name) + ': ' + err2);
    return;
  }
  AB_stats.folders++;
  for (var m = 0; m < info.leaves.length; m++) {
    if (info.leaves[m].cat === info.majority) abCountLeaf(info.leaves[m]);
  }
}

/* Re-file loose leaf items sitting directly in a category bin whose
   classification points to another category (self-healing). User sub-bins
   inside the category bins are not touched. */
function abReFileCategoryBins() {
  for (var p = 0; p < AB_CAT_ORDER.length; p++) {
    var cat = AB_CAT_ORDER[p];
    var bin = abFindChild(AB_ROOT, cat.name);
    if (!bin) continue;
    var kids = bin.children;
    var n = kids.numItems;
    var movers = [];
    for (var i = 0; i < n; i++) {
      var ch = kids[i];
      if (!ch) continue;
      var isBin = false;
      try { isBin = (ch.type === AB_BIN_TYPE); } catch (eT) {}
      if (isBin) continue;
      movers.push(ch);
    }
    for (var m = 0; m < movers.length; m++) {
      var item = movers[m];
      var cls = abClassify(item);
      if (cls === cat) continue;
      var dest = abCategoryBin(cls);
      if (!dest) continue;
      var err = abMoveInto(item, dest);
      if (err) {
        AB_errors.push(String(item.name) + ': ' + err);
        continue;
      }
      AB_stats[cls.name]++;
    }
  }
}

/* After the run every category bin exists, even the empty ones. */
function abEnsureAllBins() {
  for (var p = 0; p < AB_CAT_ORDER.length; p++) {
    if (!abCategoryBin(AB_CAT_ORDER[p])) {
      AB_errors.push(AB_CAT_ORDER[p].name + ': bin not created');
    }
  }
}

/* ---------- main pass over the project root ---------- */

abReFileCategoryBins();

var AB_rootCount = AB_ROOT.children.numItems;
var AB_rootKids = [];
for (var AB_r = 0; AB_r < AB_rootCount; AB_r++) {
  AB_rootKids.push(AB_ROOT.children[AB_r]);
}

for (var AB_i = 0; AB_i < AB_rootKids.length; AB_i++) {
  var AB_it = AB_rootKids[AB_i];
  if (!AB_it) continue;
  var AB_isBin = false;
  try { AB_isBin = (AB_it.type === AB_BIN_TYPE); } catch (eType) {}

  if (!AB_isBin) {
    abPlaceRootLeaf(AB_it);
    continue;
  }

  /* Skip the category bins themselves (safe re-runs); every other bin is a
     user bin and is sorted like any folder — including Premiere's
     "Motion Graphics Template Media" folder: with the mogrt leaves in it it
     moves whole into Graphics and is never deleted (deleting the inbox is
     Smart Bins-only behavior). */
  if (AB_CATEGORY_BIN_NAMES[String(AB_it.name)]) continue;

  var AB_info = abAnalyzeBin(AB_it);
  if (AB_info.total === 0) continue; /* empty (or only empty sub-bins) — leave alone */
  if (AB_info.counts[AB_info.majority.name] === AB_info.total) {
    abMoveWholeBin(AB_it, AB_info);
  } else {
    abSplitMixedBin(AB_it, AB_info);
  }
}

abEnsureAllBins();

/* ---------- report ---------- */

var AB_moved = AB_stats.Video + AB_stats.Audio + AB_stats.Images + AB_stats.Graphics +
  AB_stats.Sequences + AB_stats['Nested Sequences'] + AB_stats['Premiere Items'] + AB_stats.Other;

if (AB_moved === 0 && AB_stats.folders === 0) {
  var AB_msg0 = 'Nothing to sort — no items outside the category bins.';
  if (AB_errors.length) AB_msg0 = 'Nothing moved. Errors: ' + AB_errors.slice(0, 2).join('; ');
  return { ok: AB_errors.length === 0, message: AB_msg0 };
}

var AB_parts = [];
for (var AB_p = 0; AB_p < AB_CAT_ORDER.length; AB_p++) {
  var AB_c = AB_CAT_ORDER[AB_p];
  if (AB_stats[AB_c.name]) AB_parts.push(AB_c.name + ' ' + AB_stats[AB_c.name]);
}
if (AB_stats.folders) AB_parts.push('folders ' + AB_stats.folders);

var AB_msg = 'Sorted: ' + AB_parts.join(', ') + '.';
if (AB_errors.length) {
  AB_msg += ' Errors: ' + AB_errors.slice(0, 2).join('; ') +
    (AB_errors.length > 2 ? ' (+' + (AB_errors.length - 2) + ' more)' : '');
}

return {
  ok: true,
  message: AB_msg,
  counts: {
    video: AB_stats.Video, audio: AB_stats.Audio, images: AB_stats.Images,
    graphics: AB_stats.Graphics, sequences: AB_stats.Sequences, nested: AB_stats['Nested Sequences'],
    premiereItems: AB_stats['Premiere Items'], other: AB_stats.Other,
    folders: AB_stats.folders, errors: AB_errors.length
  }
};
