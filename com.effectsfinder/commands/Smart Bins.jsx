// Smart Bins — sort project sources into bins: "0. Sequences", "1. Video", "2. Graphics", "3. Images", "4. Audio", "9. Other".
/*
 * Built-in EffectsFinder command. Project-panel only, no timeline changes:
 *  - category bins are created at the project root when missing, FLAT bins
 *    named "N. Name" (Premiere bin names cannot show a path with "\", so
 *    the user chose the dot format over nesting);
 *  - items already inside the category bins (or their service sub-bins)
 *    are never touched or re-sorted, so the command is safe to re-run;
 *    misfiled items stay where the previous run left them;
 *  - every bin except the six category bins is a user bin and is sorted
 *    like any folder — there are no special-name rules;
 *  - audio inside "4. Audio" is routed by one ordered cascade — every file
 *    lands in exactly one place, the masks never intersect:
 *      1. "audio extracted" in the name (Premiere's "Extract Audio" output,
 *         e.g. "Clip_Audio Extracted.wav") → "3. Audio Extracted" — a
 *         structural marker that beats every name mask;
 *      2. voice/spoken markers (voice, озвучка, интервью…) stay in the
 *         "4. Audio" root — they are neither music nor sfx;
 *      3. decisive sfx tokens — sfx/fx/snd and сфх (also as a token prefix:
 *         "SFX_Whoosh_01", "90_FXRiser_02", "сфх01"), "sound effect(s)",
 *         "sound fx", effect/эффект → "2. SFX" whatever else the name looks
 *         like;
 *      4. music — the "X - Y" dash mask (исполнитель - произведение, either
 *         order) or music markers (feat., remix, radio edit, genres, bpm,
 *         ncs/no copyright/royalty free, музыка, песня, минус…) →
 *         "1. Music"; the dash mask beats bare effect words
 *         ("Imagine Dragons - Thunder" stays music);
 *      5. effect words without any music signal (whoosh, impact, riser,
 *         взрыв, переход…) → "2. SFX";
 *      6. everything else → the "4. Audio" root.
 *  - graphics inside "2. Graphics": .aep/.aepx → "1. Aep", .mogrt →
 *    "2. Mogrt", other graphics (keyword renders) stay in "2. Graphics";
 *  - inside "9. Other": nested sequences (default "Nested Sequence…" names)
 *    → "1. Nested Sequences", items without a file extension (adjustment
 *    layers, color mattes, titles…) → "2. Premiere Items", files with
 *    unknown extensions stay in "9. Other" itself;
 *  - a bin named "MotionBro" (also "Motion Bro", case-insensitive — the
 *    inbox the Motion Bro plugin creates and fills) is a sound-pack
 *    mailbox: any audio inside it goes to "4. Audio/2. SFX/<bin name>/
 *    <original subfolders>" whatever its name says (location beats the
 *    masks), other items go to their categories the same way, and once
 *    everything has been moved out without errors the empty inbox bin is
 *    deleted (an inbox deletion — see also the "Motion Graphics Template
 *    Media" bin below), so the plugin can recreate a clean inbox; a
 *    MotionBro bin nested inside another folder only forces the sfx
 *    classification, without extraction or deletion; an inbox bin that
 *    holds nothing is left alone;
 *  - a bin named "Motion Graphics Template Media" (Premiere creates it for
 *    the media used by .mogrt templates) is an inbox too: everything in it
 *    goes FLAT (no subfolder structure) into "2. Graphics/2. Mogrt" next to
 *    the .mogrt files, and the emptied bin is deleted — Premiere recreates
 *    it when a template needs media again; since that sub-bin now
 *    legitimately holds non-mogrt media, "2. Mogrt" is the one service
 *    sub-bin nothing is ever re-filed out of;
 *  - a bin named "Smart Nest" (case-insensitive — the inbox the Smart Nest
 *    command creates at the root and fills with the nests it made, renamed
 *    after their clips) works the same way: every leaf goes to its
 *    category with the "<bin name>/<original subfolders>" namespace, and a
 *    sequence inside is a nest by location — it goes to "9. Other/1.
 *    Nested Sequences" whatever the nest is renamed to; once everything
 *    has been moved out without errors the empty inbox bin is deleted, so
 *    the command can recreate a clean inbox on its next run;
 *  - no legacy-name migrations: bins from older schemes (a bare "SFX"
 *    inside "4. Audio", pre-rename "1. Nested sequences"/"2. Premiere
 *    items") are user bins and stay as they are, contents included;
 *  - a folder whose files all belong to one category moves there whole (a
 *    folder of only music-named audio → "1. Music", of only .aep files →
 *    "1. Aep", of only nested sequences → "1. Nested Sequences"); when
 *    every file of the folder shares one service sub-bin, the whole folder
 *    goes into that sub-bin;
 *  - a mixed folder is split: the original follows the majority of its
 *    files (ties: Video → Graphics → Images → Audio → Sequences → Other),
 *    every other category gets a mirror copy of the folder holding just
 *    its files, subfolder structure preserved
 *    (Cam01 with 3 videos + 2 wavs → "1. Video/Cam01" and "4. Audio/Cam01");
 *  - after every run all sorting folders exist — the six category bins and
 *    the seven service sub-bins — even the ones that ended up empty.
 */

if (!app.project) return { ok: false, message: 'No project open in Premiere.' };

var ORG_ROOT = app.project.rootItem;
var ORG_BIN_TYPE = 2; /* ProjectItemType.BIN */
try { if (typeof ProjectItemType !== 'undefined' && ProjectItemType.BIN !== undefined) ORG_BIN_TYPE = ProjectItemType.BIN; } catch (eBin) {}

var ORG_CAT = {
  SEQUENCES: { num: '0', name: 'Sequences' },
  VIDEO:     { num: '1', name: 'Video' },
  GRAPHICS:  { num: '2', name: 'Graphics' },
  IMAGES:    { num: '3', name: 'Images' },
  AUDIO:     { num: '4', name: 'Audio' },
  OTHER:     { num: '9', name: 'Other' }
};
/* Root bin name for a category: "0. Sequences" (dot+space — "\" is not a
   valid bin-name element). */
function orgCatBinName(cat) { return cat.num + '. ' + cat.name; }
var ORG_CATEGORY_BIN_NAMES = {
  '0. Sequences': true, '1. Video': true, '2. Graphics': true,
  '3. Images': true, '4. Audio': true, '9. Other': true
};

/* Majority tie-break order. */
var ORG_CAT_ORDER = [ORG_CAT.VIDEO, ORG_CAT.GRAPHICS, ORG_CAT.IMAGES, ORG_CAT.AUDIO, ORG_CAT.SEQUENCES, ORG_CAT.OTHER];
/* Service sub-bins inside the category bins, keyed by routing key. */
var ORG_MUSIC_BIN = '1. Music';
var ORG_SFX_BIN = '2. SFX';
var ORG_AEP_BIN = '1. Aep';
var ORG_MOGRT_BIN = '2. Mogrt';
var ORG_NESTED_BIN = '1. Nested Sequences';
var ORG_PREMIERE_BIN = '2. Premiere Items';
var ORG_EXTRACTED_BIN = '3. Audio Extracted';
var ORG_SUB_BINS = {
  audio_music:     { cat: ORG_CAT.AUDIO,    name: ORG_MUSIC_BIN },
  audio_sfx:       { cat: ORG_CAT.AUDIO,    name: ORG_SFX_BIN },
  /* Premiere's "Extract Audio" output ("Clip_Audio Extracted.wav"). */
  audio_extracted: { cat: ORG_CAT.AUDIO,    name: ORG_EXTRACTED_BIN },
  gfx_aep:         { cat: ORG_CAT.GRAPHICS, name: ORG_AEP_BIN },
  /* keepAll: the "Motion Graphics Template Media" inbox pours its media
     here next to the .mogrt files — self-healing never evicts anything. */
  gfx_mogrt:       { cat: ORG_CAT.GRAPHICS, name: ORG_MOGRT_BIN, keepAll: true },
  other_nested:    { cat: ORG_CAT.OTHER,    name: ORG_NESTED_BIN },
  other_premiere:  { cat: ORG_CAT.OTHER,    name: ORG_PREMIERE_BIN }
};
/* Sound-pack inbox bins (the Motion Bro plugin creates "MotionBro" at the
   project root and drops its imported files there) — case-insensitive. */
var ORG_SFX_PACK_BINS = ['motionbro', 'motion bro'];
/* The Smart Nest command's inbox bin (it collects the nests it made,
   renamed after their clips) — case-insensitive. */
var ORG_NEST_INBOX_BINS = ['smart nest'];
/* The bin Premiere auto-creates for the media used by .mogrt templates. */
var ORG_MGT_MEDIA_BINS = ['motion graphics template media'];

var ORG_VIDEO_EXT = { mp4: 1, mov: 1, mxf: 1, avi: 1, mkv: 1, mts: 1, m2ts: 1, wmv: 1, flv: 1, webm: 1,
  mpg: 1, mpeg: 1, m4v: 1, '3gp': 1, '3g2': 1, m2v: 1, vob: 1, ts: 1, m2t: 1, dv: 1, ogv: 1 };
var ORG_AUDIO_EXT = { wav: 1, mp3: 1, aac: 1, m4a: 1, aif: 1, aiff: 1, aifc: 1, flac: 1, ogg: 1, oga: 1,
  wma: 1, ac3: 1, amr: 1, asnd: 1, mpa: 1, m4b: 1 };
var ORG_IMAGE_EXT = { psd: 1, psb: 1, ai: 1, png: 1, jpg: 1, jpeg: 1, jfif: 1, tif: 1, tiff: 1, bmp: 1,
  gif: 1, webp: 1, tga: 1, icb: 1, vda: 1, exr: 1, dpx: 1, cin: 1, svg: 1, heic: 1, heif: 1,
  cr2: 1, cr3: 1, nef: 1, arw: 1, dng: 1, raf: 1, orf: 1, rw2: 1, pef: 1, srw: 1, ico: 1, pbm: 1, pgm: 1, ppm: 1 };
var ORG_GFX_EXT = { aep: 1, aepx: 1, mogrt: 1 };
/* Substrings (case-insensitive) that mark an item as graphics. */
var ORG_GFX_KEYWORDS = ['заставка', 'отбивка', 'перебивка', 'интро', 'аутро', 'графика', 'рендер',
  'intro', 'outro', 'render', 'packshot', 'logo', 'лого', 'титр', 'title',
  'matte', 'матте'];

var ORG_stats = { Sequences: 0, Video: 0, Graphics: 0, Images: 0, Audio: 0, Music: 0, Sfx: 0,
  Extracted: 0, Other: 0, Aep: 0, Mogrt: 0, Nested: 0, Premiere: 0, folders: 0 };
var ORG_errors = [];

function orgExtOf(s) {
  var m = /\.([A-Za-z0-9]+)$/.exec(String(s == null ? '' : s));
  return m ? m[1].toLowerCase() : '';
}

function orgBaseName(p) {
  var s = String(p == null ? '' : p);
  var i1 = s.lastIndexOf('\\');
  var i2 = s.lastIndexOf('/');
  var i = (i1 > i2) ? i1 : i2;
  return (i >= 0) ? s.substring(i + 1) : s;
}

/* Name without its trailing extension ("a - b.mp3" → "a - b"). */
function orgStripExt(s) {
  return String(s == null ? '' : s).replace(/\.[A-Za-z0-9]+$/, '');
}

/* ---------- name masks: tokens, words, phrases ---------- */

/* Lowercase word tokens of a name: latin/cyrillic letters and digits only
   ("SFX_Whoosh_01.wav" → ["sfx", "whoosh", "01"]). */
function orgTokens(s) {
  var parts = String(s == null ? '' : s).toLowerCase().split(/[^a-z\u0430-\u044f\u04510-9]+/);
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i]) out.push(parts[i]);
  }
  return out;
}

/* A token hits a word when equal, or when it is the word plus a
   plural/digit tail ("hits", "impacts", "whoosh01", "звуки"). */
function orgWordIn(tokens, word) {
  for (var i = 0; i < tokens.length; i++) {
    var t = tokens[i];
    if (t === word) return true;
    if (t.length <= word.length || t.indexOf(word) !== 0) continue;
    var rest = t.substring(word.length).replace(/[0-9]+$/, '');
    if (rest === '' || rest === 's' || rest === 'es' || rest === 'и' || rest === 'ы' ||
        rest === 'а' || rest === 'е' || rest === 'у' || rest === 'ой' || rest === 'ом' ||
        rest === 'ов' || rest === 'ам') return true;
  }
  return false;
}

/* Russian markers are stems: a token starting with the stem plus any
   cyrillic/digit tail matches ("музык" → "музыка", "музыки",
   "музыкальный"). */
function orgStemIn(tokens, stem) {
  for (var i = 0; i < tokens.length; i++) {
    var t = tokens[i];
    if (t === stem) return true;
    if (t.length <= stem.length || t.indexOf(stem) !== 0) continue;
    if (/^[\u0430-\u044f\u04510-9]+$/.test(t.substring(stem.length))) return true;
  }
  return false;
}

function orgAnyWord(tokens, words) {
  for (var i = 0; i < words.length; i++) {
    if (orgWordIn(tokens, words[i])) return true;
  }
  return false;
}

function orgAnyStem(tokens, stems) {
  for (var i = 0; i < stems.length; i++) {
    if (orgStemIn(tokens, stems[i])) return true;
  }
  return false;
}

/* Phrases are matched against the tokens joined with single spaces (token
   boundaries, so "sound-effect" and "sound effect" hit alike). */
function orgPhraseIn(joined, phrases) {
  for (var i = 0; i < phrases.length; i++) {
    if (joined.indexOf(phrases[i]) >= 0) return true;
  }
  return false;
}

/* Voice/spoken markers: neither music nor sfx — they keep the file in the
   "4. Audio" root (вокал/vox are NOT here — that is music). */
var ORG_SPOKEN_WORDS = ['voice', 'voiceover', 'narration', 'narrator', 'interview', 'podcast',
  'audiobook', 'dialog', 'dialogue', 'speech', 'dubbing'];
var ORG_SPOKEN_STEMS = ['голос', 'озвучк', 'диктор', 'интервью', 'подкаст', 'аудиокниг',
  'диалог', 'речь', 'лекц'];
var ORG_SPOKEN_PHRASES = ['voice over', 'voice message', 'голосовое сообщение'];

/* Decisive sfx tokens: the name carries an explicit sfx marker, so it is
   SFX whatever else the name looks like ("SFX_Whoosh_01", "90_FXRiser_02",
   "snd_click.wav", "Whoosh Sound Effect", "сфх01"). сфх — the russian
   spelling of sfx (also as a token prefix). */
function orgDecisiveSfx(tokens, joined) {
  for (var i = 0; i < tokens.length; i++) {
    var t = tokens[i];
    if (t === 'sfx' || t === 'fx' || t === 'snd') return true;
    if (t === 'сфх') return true;
    if (t.indexOf('sfx') === 0 || t.indexOf('fx') === 0 || t.indexOf('snd') === 0) return true;
    if (t.indexOf('сфх') === 0) return true;
  }
  if (orgWordIn(tokens, 'effect') || orgWordIn(tokens, 'эффект')) return true;
  return orgPhraseIn(joined, ['sound effect', 'sound fx', 'звуковой эффект', 'звуковые эффекты']);
}

/* Music markers: release/version tags, free-library tags, genres, bpm. */
var ORG_MUSIC_WORDS = ['feat', 'ft', 'featuring', 'prod', 'remix', 'mix', 'edit', 'bootleg', 'vip',
  'instrumental', 'karaoke', 'acapella', 'cover', 'ost', 'soundtrack', 'score', 'theme', 'jingle',
  'ncs', 'music', 'song', 'house', 'techno', 'trance', 'dubstep', 'dnb', 'hiphop', 'rap', 'lofi',
  'phonk', 'trap', 'edm', 'synthwave', 'vaporwave', 'chill', 'chillout', 'rock', 'metal', 'punk',
  'jazz', 'blues', 'classical', 'orchestra', 'orchestral', 'symphony', 'ballad', 'pop', 'funk',
  'disco', 'reggae', 'indie'];
var ORG_MUSIC_STEMS = ['музык', 'песн', 'минус', 'ремикс', 'инструментал', 'кавер', 'джингл',
  'бит', 'трек', 'саундтрек', 'фонк', 'рэп', 'хаус', 'техно', 'опенинг'];
var ORG_MUSIC_PHRASES = ['hip hop', 'drum and bass', 'lo fi', 'no copyright', 'copyright free',
  'royalty free', 'new wave', 'boom bap'];

/* The music mask: "исполнитель - произведение" or "произведение -
   исполнитель" — a base name shaped "X - Y" (dash with spaces on both
   sides, both parts non-empty; either order files the same way). */
function orgMusicMask(s) {
  var t = String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
  return /^(\S.*)\s+-\s+(\S.*)$/.test(t);
}

/* Music step of the audio cascade: the dash mask or a music marker. */
function orgMusicHit(name, mediaBase, tokens, joined) {
  if (orgMusicMask(orgStripExt(name)) || orgMusicMask(orgStripExt(mediaBase))) return true;
  if (orgAnyWord(tokens, ORG_MUSIC_WORDS) || orgAnyStem(tokens, ORG_MUSIC_STEMS)) return true;
  if (/[0-9]{2,3} ?bpm/.test(joined)) return true;
  return orgPhraseIn(joined, ORG_MUSIC_PHRASES);
}

/* Effect words (sfx without an explicit sfx token) — the last audio step:
   they decide only when neither spoken nor music signals claimed the file.
   'pop' is deliberately absent: it is a genre marker in ORG_MUSIC_WORDS and
   the music step runs first, so an entry here would be dead code. */
var ORG_SFX_WORDS = ['whoosh', 'woosh', 'swoosh', 'swish', 'whip', 'impact', 'hit', 'punch',
  'slap', 'thud', 'thump', 'boom', 'bang', 'crash', 'smash', 'stab', 'braam', 'break', 'shatter',
  'glass', 'explosion', 'explode', 'blast', 'rumble', 'riser', 'downer', 'downlifter', 'uplifter',
  'drop', 'drone', 'sting', 'stinger', 'glitch', 'zap', 'laser', 'blip', 'bleep', 'beep', 'ping',
  'ding', 'dong', 'chime', 'click', 'clack', 'snap', 'flick', 'toggle', 'switch', 'ui',
  'notification', 'alert', 'transition', 'whistle', 'foley', 'footstep', 'step', 'door', 'knock',
  'drawer', 'paper', 'cloth', 'scratch', 'scrape', 'rip', 'tear', 'zip', 'unzip', 'rustle',
  'crumple', 'crunch', 'breath', 'gasp', 'sigh', 'cough', 'sneeze', 'laugh', 'giggle', 'scream',
  'shout', 'yell', 'crowd', 'applause', 'clap', 'bark', 'meow', 'roar', 'growl', 'purr', 'chirp',
  'hiss', 'hum', 'buzz', 'static', 'noise', 'ambience', 'amb', 'bird', 'owl', 'rain', 'thunder',
  'storm', 'wind', 'fire', 'water', 'splash', 'wave', 'gun', 'gunshot', 'shot', 'shotgun', 'rifle',
  'sword'];
var ORG_SFX_STEMS = ['вжух', 'вжик', 'взрыв', 'выстрел', 'свист', 'щелчок', 'хлопок', 'звон',
  'стук', 'удар', 'шум', 'гул', 'грохот', 'треск', 'скрип', 'шорох', 'шелест', 'всплеск', 'плеск',
  'шаг', 'двер', 'гром', 'гроза', 'дожд', 'ветер', 'вод', 'лай', 'смех', 'кашель', 'чих', 'вздох',
  'дыхан', 'крик', 'аплодисмент', 'толп', 'рычан', 'мяу', 'птиц', 'перезвон', 'сигнал',
  'уведомлен', 'переход', 'бум', 'бух', 'бах', 'бабах', 'звук'];

/* Audio routing cascade — ordered and mutually exclusive (each step sees
   only the files the previous steps did not claim, so the music and sfx
   masks never intersect):
   1. "audio extracted" (Premiere's "Extract Audio" output) →
      "3. Audio Extracted";
   2. voice/spoken → "4. Audio" root;
   3. decisive sfx tokens (incl. сфх) → "2. SFX";
   4. music (dash mask or music markers) → "1. Music";
   5. effect words → "2. SFX";
   6. otherwise → "4. Audio" root.
   Returns the routing key of ORG_SUB_BINS ('' = the category root). */
function orgAudioSub(name, mediaBase) {
  var toksA = orgTokens(orgStripExt(name));
  var toksB = orgTokens(orgStripExt(mediaBase));
  var tokens = toksA.concat(toksB);
  var joined = tokens.join(' ');
  /* The extracted marker is checked in each name part on its own, so
     "... audio" (item name) + "extracted ..." (media base) cannot fuse into
     a false marker across the boundary. */
  if (orgPhraseIn(toksA.join(' '), ['audio extracted']) ||
      orgPhraseIn(toksB.join(' '), ['audio extracted'])) return 'audio_extracted';
  if (orgAnyWord(tokens, ORG_SPOKEN_WORDS) || orgAnyStem(tokens, ORG_SPOKEN_STEMS) ||
      orgPhraseIn(joined, ORG_SPOKEN_PHRASES)) return '';
  if (orgDecisiveSfx(tokens, joined)) return 'audio_sfx';
  if (orgMusicHit(name, mediaBase, tokens, joined)) return 'audio_music';
  if (orgAnyWord(tokens, ORG_SFX_WORDS) || orgAnyStem(tokens, ORG_SFX_STEMS)) return 'audio_sfx';
  return '';
}

/* Graphics routing key by extension ('' = the "2. Graphics" root). */
function orgGfxSub(e) {
  if (e === 'aep' || e === 'aepx') return 'gfx_aep';
  if (e === 'mogrt') return 'gfx_mogrt';
  return '';
}

/* Extension from the item name, falling back to the media file name
   (matters when the user renamed the project item). */
function orgSourceExt(item, name) {
  var e = orgExtOf(name);
  if (e) return e;
  try {
    return orgExtOf(orgBaseName(item.getMediaPath()));
  } catch (eM) {
    return '';
  }
}

function orgIsSequence(item) {
  try { return (typeof item.isSequence === 'function') && item.isSequence(); } catch (eS) { return false; }
}

/* MOGRT: Premiere strips the .mogrt extension from the item name on import;
   the media path points at the unpacked .aegraphic cache (or is empty).
   isMGT() is undocumented but present on ProjectItem since CC 2018. */
function orgIsMogrt(item) {
  try { if ((typeof item.isMGT === 'function') && item.isMGT()) return true; } catch (eG) {}
  try {
    var e = orgExtOf(orgBaseName(item.getMediaPath()));
    if (e === 'mogrt' || e === 'aegraphic') return true;
  } catch (eP) {}
  return false;
}

/* → { cat: <category>, sub: <routing key of ORG_SUB_BINS or ''> } */
function orgClassify(item) {
  var name = '';
  try { name = String(item.name); } catch (eN) {}
  var mediaBase = '';
  try { mediaBase = orgBaseName(item.getMediaPath()); } catch (eP) {}

  if (orgIsSequence(item)) {
    var low = name.toLowerCase();
    /* default nest names: EN + RU are live-confirmed; de/fr/es are Premiere's
       documented localizations ("Verschachtelte Sequenz", "Séquence
       imbriquée", "Secuencia anidada") — prefix stems, case-folded. Unverifiable
       strings (ja and the localized MGT inbox name) are deliberately not
       guessed: a wrong match would misfile a user-named sequence. */
    if (low.indexOf('nested sequence') === 0 || low.indexOf('вложенная последовательность') === 0 ||
        low.indexOf('verschachtelte sequenz') === 0 || low.indexOf('séquence imbriquée') === 0 ||
        low.indexOf('secuencia anidada') === 0) {
      return { cat: ORG_CAT.OTHER, sub: 'other_nested' };
    }
    return { cat: ORG_CAT.SEQUENCES, sub: '' };
  }

  /* Native adjustment-layer flag (Premiere 26.x) — a premiere item. */
  try {
    if ((typeof item.isAdjustmentLayer === 'function') && item.isAdjustmentLayer()) {
      return { cat: ORG_CAT.OTHER, sub: 'other_premiere' };
    }
  } catch (eA) {}
  if (orgIsMogrt(item)) return { cat: ORG_CAT.GRAPHICS, sub: 'gfx_mogrt' };

  var e = orgSourceExt(item, name);
  /* No extension at all — premiere-generated items (adjustment layers,
     color mattes, legacy titles, bars&tone): checked before the keyword
     scan, so a "Legacy Title 01" is a premiere item, not a graphic. */
  if (!e) return { cat: ORG_CAT.OTHER, sub: 'other_premiere' };
  if (ORG_AUDIO_EXT[e]) {
    return { cat: ORG_CAT.AUDIO, sub: orgAudioSub(name, mediaBase) };
  }
  var hay = (name + ' ' + mediaBase).toLowerCase();
  for (var k = 0; k < ORG_GFX_KEYWORDS.length; k++) {
    if (hay.indexOf(ORG_GFX_KEYWORDS[k]) >= 0) return { cat: ORG_CAT.GRAPHICS, sub: orgGfxSub(e) };
  }
  if (ORG_GFX_EXT[e]) return { cat: ORG_CAT.GRAPHICS, sub: orgGfxSub(e) };
  if (ORG_VIDEO_EXT[e]) return { cat: ORG_CAT.VIDEO, sub: '' };
  if (ORG_IMAGE_EXT[e]) return { cat: ORG_CAT.IMAGES, sub: '' };
  /* Files with unknown extensions stay in "9. Other" itself. */
  return { cat: ORG_CAT.OTHER, sub: '' };
}

/* Find a child bin by exact name; null when missing (never creates). */
function orgFindChild(parent, binName) {
  var kids = parent.children;
  var n = kids.numItems;
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    try {
      if (ch && ch.type === ORG_BIN_TYPE && String(ch.name) === binName) return ch;
    } catch (eT) {}
  }
  return null;
}

/* Find a child bin by exact name, create it when missing; null on failure. */
function orgEnsureChild(parent, binName) {
  var kids = parent.children;
  var n = kids.numItems;
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    try {
      if (ch && ch.type === ORG_BIN_TYPE && String(ch.name) === binName) return ch;
    } catch (eT) {}
  }
  try { parent.createBin(binName); } catch (eC) {}
  for (var j = 0; j < kids.numItems; j++) {
    var ch2 = kids[j];
    try {
      if (ch2 && ch2.type === ORG_BIN_TYPE && String(ch2.name) === binName) return ch2;
    } catch (eT2) {}
  }
  return null;
}

function orgEnsurePath(parts) {
  var parent = ORG_ROOT;
  for (var i = 0; i < parts.length; i++) {
    parent = orgEnsureChild(parent, parts[i]);
    if (!parent) return null;
  }
  return parent;
}

function orgCategoryBin(cat) { return orgEnsureChild(ORG_ROOT, orgCatBinName(cat)); }

/* Service sub-bin by routing key (creates the path when missing). */
function orgSubBin(key) {
  var def = ORG_SUB_BINS[key];
  if (!def) return null;
  return orgEnsurePath([orgCatBinName(def.cat), def.name]);
}

/* Destination bin for a classified leaf (creates the bin when missing). */
function orgLeafDestBin(cls) {
  if (cls.sub && ORG_SUB_BINS[cls.sub]) return orgSubBin(cls.sub);
  return orgCategoryBin(cls.cat);
}

/* After the run every sorting folder exists — the six category bins at the
   root and all seven service sub-bins — even the ones that ended up empty. */
function orgEnsureAllBins() {
  for (var p = 0; p < ORG_CAT_ORDER.length; p++) {
    if (!orgCategoryBin(ORG_CAT_ORDER[p])) {
      ORG_errors.push(orgCatBinName(ORG_CAT_ORDER[p]) + ': bin not created');
    }
  }
  for (var key in ORG_SUB_BINS) {
    if (!orgSubBin(key)) ORG_errors.push(ORG_SUB_BINS[key].name + ': bin not created');
  }
}

function orgMoveInto(item, bin) {
  /* The move API on ProjectItem in Premiere 26.x is moveBin(bin) — there is
     no plain move() or moveToBin() (verified live via reflect.methods). */
  try { item.moveBin(bin); return null; } catch (e) {
    return String(e.message || e);
  }
}

/* Stats for one classified item (leaf objects and classify results share
   the { cat, sub } shape). */
function orgCountLeaf(cls) {
  ORG_stats[cls.cat.name]++;
  if (cls.sub === 'audio_music') ORG_stats.Music++;
  else if (cls.sub === 'audio_sfx') ORG_stats.Sfx++;
  else if (cls.sub === 'audio_extracted') ORG_stats.Extracted++;
  else if (cls.sub === 'gfx_aep') ORG_stats.Aep++;
  else if (cls.sub === 'gfx_mogrt') ORG_stats.Mogrt++;
  else if (cls.sub === 'other_nested') ORG_stats.Nested++;
  else if (cls.sub === 'other_premiere') ORG_stats.Premiere++;
}

function orgHasLeaves(bin) {
  var kids = bin.children;
  var n = kids.numItems;
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    if (!ch) continue;
    var t = 0;
    try { t = ch.type; } catch (eT) { t = 0; }
    if (t !== ORG_BIN_TYPE) return true;
    if (orgHasLeaves(ch)) return true;
  }
  return false;
}

/* All leaf items below bin (recursively), each with its path relative to bin.
   inKind: the walk passes through an inbox bin — 'sfx' (sound pack: audio
   leaves are forced to "2. SFX") or 'nest' (Smart Nest: any sequence is
   forced to "1. Nested Sequences"), whatever the names say (location beats
   the masks). */
function orgCollectLeaves(bin, relPath, out, inKind) {
  var kids = bin.children;
  var n = kids.numItems;
  for (var i = 0; i < n; i++) {
    var ch = kids[i];
    if (!ch) continue;
    var isBin = false;
    try { isBin = (ch.type === ORG_BIN_TYPE); } catch (eT) {}
    if (isBin) {
      if (orgHasLeaves(ch)) orgCollectLeaves(ch, relPath.concat([String(ch.name)]), out, inKind || orgInboxKindOf(ch));
    } else {
      var cls = orgClassify(ch);
      if (inKind === 'sfx' && cls.cat === ORG_CAT.AUDIO) cls = { cat: cls.cat, sub: 'audio_sfx' };
      else if (inKind === 'nest' && cls.cat === ORG_CAT.SEQUENCES) cls = { cat: cls.cat, sub: 'other_nested' };
      out.push({ item: ch, relPath: relPath, cat: cls.cat, sub: cls.sub });
    }
  }
}

/* Inbox-bin kind by name: 'sfx' (sound pack), 'nest' (Smart Nest), '' —
   not an inbox bin. */
function orgInboxKindOf(bin) {
  if (orgIsSfxPackBin(bin)) return 'sfx';
  if (orgBinNameIn(bin, ORG_NEST_INBOX_BINS)) return 'nest';
  return '';
}

function orgAnalyzeBin(bin, inKind) {
  var leaves = [];
  orgCollectLeaves(bin, [], leaves, inKind || '');
  var counts = {};
  var total = 0;
  for (var i = 0; i < leaves.length; i++) {
    var cn = leaves[i].cat.name;
    counts[cn] = (counts[cn] || 0) + 1;
    total++;
  }
  var majority = null;
  if (total > 0) {
    for (var p = 0; p < ORG_CAT_ORDER.length; p++) {
      var c = ORG_CAT_ORDER[p];
      if (!counts[c.name]) continue;
      if (majority === null || counts[c.name] > counts[majority.name]) majority = c;
    }
  }
  /* Whole-folder sub-routing: the folder is 100% one category and all of
     its files share one non-empty service sub-bin ("Album" of only
     music-named audio → "1. Music", of only .aep files → "1. Aep", of only
     nested sequences → "1. Nested Sequences"). */
  var allSub = null;
  if (total > 0 && counts[majority.name] === total) {
    var subSeen = null;
    var allSame = true;
    for (var q = 0; q < leaves.length; q++) {
      var s = leaves[q].sub || '';
      if (subSeen === null) subSeen = s;
      else if (subSeen !== s) { allSame = false; break; }
    }
    if (allSame && subSeen) allSub = subSeen;
  }
  return { leaves: leaves, counts: counts, total: total, majority: majority, allSub: allSub };
}

/* Loose root-level item → its destination bin (category root or service
   sub-bin). */
function orgPlaceRootLeaf(item) {
  var cls = orgClassify(item);
  var dest = orgLeafDestBin(cls);
  if (!dest) {
    ORG_errors.push(String(item.name) + ': category bin not created');
    return;
  }
  var err = orgMoveInto(item, dest);
  if (err) ORG_errors.push(String(item.name) + ': ' + err);
  else orgCountLeaf(cls);
}

/* Homogeneous bin → moved whole into its category bin (or into the shared
   service sub-bin of its files). */
function orgMoveWholeBin(bin, info) {
  var target = info.allSub ? orgSubBin(info.allSub) : orgCategoryBin(info.majority);
  if (!target) {
    ORG_errors.push(String(bin.name) + ': category bin not created');
    return;
  }
  var err = orgMoveInto(bin, target);
  if (err) ORG_errors.push(String(bin.name) + ': ' + err);
  else {
    ORG_stats.folders++;
    for (var i = 0; i < info.leaves.length; i++) orgCountLeaf(info.leaves[i]);
  }
}

/* Mixed bin: every minority category gets a mirror copy of the bin (same
   name, subfolder structure preserved) holding just its files; the original
   bin (now majority-only) moves to the majority category bin. Mirror files
   keep the folder grouping — no per-file sub-routing inside mirrors. */
function orgSplitMixedBin(bin, info) {
  for (var p = 0; p < ORG_CAT_ORDER.length; p++) {
    var cat = ORG_CAT_ORDER[p];
    if (cat === info.majority) continue;
    if (!info.counts[cat.name]) continue;
    var catRoot = orgCategoryBin(cat);
    if (!catRoot) {
      ORG_errors.push(String(bin.name) + ': category bin ' + orgCatBinName(cat) + ' not created');
      continue;
    }
    var mirror = orgEnsureChild(catRoot, String(bin.name));
    if (!mirror) {
      ORG_errors.push(String(bin.name) + ': mirror bin not created in ' + orgCatBinName(cat));
      continue;
    }
    for (var l = 0; l < info.leaves.length; l++) {
      var leaf = info.leaves[l];
      if (leaf.cat !== cat) continue;
      var dest = mirror;
      var okDest = true;
      for (var d = 0; d < leaf.relPath.length; d++) {
        dest = orgEnsureChild(dest, leaf.relPath[d]);
        if (!dest) { okDest = false; break; }
      }
      if (!okDest) {
        ORG_errors.push(String(leaf.item.name) + ': subfolder not created');
        continue;
      }
      var err = orgMoveInto(leaf.item, dest);
      if (err) ORG_errors.push(String(leaf.item.name) + ': ' + err);
      else orgCountLeaf(leaf);
    }
  }

  var target = orgCategoryBin(info.majority);
  if (!target) {
    ORG_errors.push(String(bin.name) + ': category bin ' + orgCatBinName(info.majority) + ' not created');
    return;
  }
  var err2 = orgMoveInto(bin, target);
  if (err2) ORG_errors.push(String(bin.name) + ': ' + err2);
  else {
    ORG_stats.folders++;
    for (var m = 0; m < info.leaves.length; m++) {
      if (info.leaves[m].cat === info.majority) orgCountLeaf(info.leaves[m]);
    }
  }
}

/* Case-insensitive exact bin-name match against a lowercase list. */
function orgBinNameIn(bin, list) {
  var low = '';
  try { low = String(bin.name).toLowerCase(); } catch (eN) {}
  for (var i = 0; i < list.length; i++) {
    if (low === list[i]) return true;
  }
  return false;
}

/* Sound-pack inbox bin check. */
function orgIsSfxPackBin(bin) {
  return orgBinNameIn(bin, ORG_SFX_PACK_BINS);
}

/* Smart Nest inbox bin check. */
function orgIsNestInboxBin(bin) {
  return orgBinNameIn(bin, ORG_NEST_INBOX_BINS);
}

/* Premiere's "Motion Graphics Template Media" bin check. */
function orgIsMgtMediaBin(bin) {
  return orgBinNameIn(bin, ORG_MGT_MEDIA_BINS);
}

/* Delete an emptied inbox bin (the only deletion in this command).
   deleteBin() removes contents too, so it only runs when nothing failed
   and no leaf items remain; a failure is reported and the bin stays. */
function orgDeleteEmptiedInbox(bin, errorsBefore, binName) {
  if (ORG_errors.length !== errorsBefore || orgHasLeaves(bin)) return;
  var okDel = false;
  try { okDel = (bin.deleteBin() === 0); } catch (eDel) { okDel = false; }
  if (!okDel) ORG_errors.push(binName + ': cannot delete the inbox bin');
}

/* Inbox bin ("MotionBro" — the Motion Bro sound packs, 'sfx' kind; "Smart
   Nest" — the nests made by the Smart Nest command, 'nest' kind): every
   leaf goes to "<its category or service sub-bin>/<bin name>/<original
   subfolders>" (inKind forces the classification — audio → "2. SFX" /
   sequences → "1. Nested Sequences" whatever the names say); once
   everything has been moved out without errors, the empty inbox bin is
   deleted so the plugin can recreate a clean one. deleteBin() removes
   contents too, so it only runs on a bin that is already empty — any
   failed move keeps the bin (and is reported). */
function orgExtractInboxBin(bin, inKind) {
  var info = orgAnalyzeBin(bin, inKind);
  if (info.total === 0) return; /* holds nothing — leave it alone */
  var binName = String(bin.name);
  var errorsBefore = ORG_errors.length;
  for (var l = 0; l < info.leaves.length; l++) {
    var leaf = info.leaves[l];
    var root = leaf.sub ? orgSubBin(leaf.sub) : orgCategoryBin(leaf.cat);
    if (!root) {
      ORG_errors.push(binName + ': category bin not created');
      continue;
    }
    var dest = orgEnsureChild(root, binName);
    var okDest = !!dest;
    for (var d = 0; dest && d < leaf.relPath.length; d++) {
      dest = orgEnsureChild(dest, leaf.relPath[d]);
      if (!dest) okDest = false;
    }
    if (!okDest) {
      ORG_errors.push(String(leaf.item.name) + ': subfolder not created');
      continue;
    }
    var err = orgMoveInto(leaf.item, dest);
    if (err) ORG_errors.push(String(leaf.item.name) + ': ' + err);
    else orgCountLeaf(leaf);
  }
  if (ORG_errors.length === errorsBefore && !orgHasLeaves(bin)) {
    orgDeleteEmptiedInbox(bin, errorsBefore, binName);
  }
}

/* Premiere's "Motion Graphics Template Media" bin (auto-created when a
   .mogrt template uses external media): everything in it goes FLAT (no
   subfolder structure) into "2. Graphics/2. Mogrt" next to the .mogrt
   files; once everything has been moved out without errors, the emptied
   bin is deleted — Premiere recreates it when a template needs media
   again. */
function orgExtractMgtMediaBin(bin) {
  var info = orgAnalyzeBin(bin, '');
  if (info.total === 0) return; /* holds nothing — leave it alone */
  var binName = String(bin.name);
  var errorsBefore = ORG_errors.length;
  var dest = orgSubBin('gfx_mogrt');
  if (!dest) {
    ORG_errors.push(binName + ': bin not created');
    return;
  }
  for (var l = 0; l < info.leaves.length; l++) {
    var err = orgMoveInto(info.leaves[l].item, dest);
    if (err) ORG_errors.push(String(info.leaves[l].item.name) + ': ' + err);
    else orgCountLeaf(info.leaves[l]);
  }
  orgDeleteEmptiedInbox(bin, errorsBefore, binName);
}

/* ---------- main pass over the project root ---------- */

/* No re-filing inside the script's own bins: whatever already sits in a
   category bin or a service sub-bin stays exactly where it is on every
   run (user rule, 2026-11-12) — only items outside the bins (the project
   root and the inbox bins) are sorted. */

var ORG_rootCount = ORG_ROOT.children.numItems;
var ORG_rootKids = [];
for (var ORG_r = 0; ORG_r < ORG_rootCount; ORG_r++) {
  ORG_rootKids.push(ORG_ROOT.children[ORG_r]);
}

for (var ORG_i = 0; ORG_i < ORG_rootKids.length; ORG_i++) {
  var ORG_it = ORG_rootKids[ORG_i];
  if (!ORG_it) continue;
  var ORG_isBin = false;
  try { ORG_isBin = (ORG_it.type === ORG_BIN_TYPE); } catch (eType) {}

  if (!ORG_isBin) {
    orgPlaceRootLeaf(ORG_it);
    continue;
  }

  /* Skip the category bins themselves (safe re-runs); every other bin is a
     user bin and is sorted like any folder — no special-name rules. */
  if (ORG_CATEGORY_BIN_NAMES[String(ORG_it.name)]) continue;

  /* Premiere's mogrt-media inbox: pour everything into "2. Mogrt" flat. */
  if (orgIsMgtMediaBin(ORG_it)) {
    orgExtractMgtMediaBin(ORG_it);
    continue;
  }

  /* Sound-pack inbox (Motion Bro): extract its files and delete the bin. */
  if (orgIsSfxPackBin(ORG_it)) {
    orgExtractInboxBin(ORG_it, 'sfx');
    continue;
  }

  /* Smart Nest inbox: the nests made by the Smart Nest command. */
  if (orgIsNestInboxBin(ORG_it)) {
    orgExtractInboxBin(ORG_it, 'nest');
    continue;
  }

  var ORG_info = orgAnalyzeBin(ORG_it);
  if (ORG_info.total === 0) continue; /* empty (or only empty sub-bins) — leave alone */
  if (ORG_info.counts[ORG_info.majority.name] === ORG_info.total) {
    orgMoveWholeBin(ORG_it, ORG_info);
  } else {
    orgSplitMixedBin(ORG_it, ORG_info);
  }
}

/* Every sorting folder exists after the run, even the empty ones. */
orgEnsureAllBins();

/* ---------- report ---------- */

var ORG_moved = ORG_stats.Sequences + ORG_stats.Video + ORG_stats.Graphics +
  ORG_stats.Images + ORG_stats.Audio + ORG_stats.Other;

if (ORG_moved === 0 && ORG_stats.folders === 0) {
  var ORG_msg0 = 'Nothing to organize — no items outside the category bins.';
  if (ORG_errors.length) ORG_msg0 = 'Nothing moved. Errors: ' + ORG_errors.slice(0, 2).join('; ');
  return { ok: ORG_errors.length === 0, message: ORG_msg0 };
}

var ORG_parts = [];
var ORG_audioSubRep = [];
var ORG_gfxSubRep = [];
var ORG_otherSubRep = [];
if (ORG_stats.Music) ORG_audioSubRep.push('Music ' + ORG_stats.Music);
if (ORG_stats.Sfx) ORG_audioSubRep.push('SFX ' + ORG_stats.Sfx);
if (ORG_stats.Extracted) ORG_audioSubRep.push('Extracted ' + ORG_stats.Extracted);
if (ORG_stats.Aep) ORG_gfxSubRep.push('Aep ' + ORG_stats.Aep);
if (ORG_stats.Mogrt) ORG_gfxSubRep.push('Mogrt ' + ORG_stats.Mogrt);
if (ORG_stats.Nested) ORG_otherSubRep.push('Nested ' + ORG_stats.Nested);
if (ORG_stats.Premiere) ORG_otherSubRep.push('Premiere ' + ORG_stats.Premiere);
if (ORG_stats.Sequences) ORG_parts.push('Sequences ' + ORG_stats.Sequences);
if (ORG_stats.Video) ORG_parts.push('Video ' + ORG_stats.Video);
if (ORG_stats.Graphics) ORG_parts.push('Graphics ' + ORG_stats.Graphics + (ORG_gfxSubRep.length ? ' (' + ORG_gfxSubRep.join(', ') + ')' : ''));
if (ORG_stats.Images) ORG_parts.push('Images ' + ORG_stats.Images);
if (ORG_stats.Audio) ORG_parts.push('Audio ' + ORG_stats.Audio + (ORG_audioSubRep.length ? ' (' + ORG_audioSubRep.join(', ') + ')' : ''));
if (ORG_stats.Other) ORG_parts.push('Other ' + ORG_stats.Other + (ORG_otherSubRep.length ? ' (' + ORG_otherSubRep.join(', ') + ')' : ''));
if (ORG_stats.folders) ORG_parts.push('folders ' + ORG_stats.folders);

var ORG_msg = 'Organized: ' + ORG_parts.join(', ') + '.';
if (ORG_errors.length) {
  ORG_msg += ' Errors: ' + ORG_errors.slice(0, 2).join('; ') +
    (ORG_errors.length > 2 ? ' (+' + (ORG_errors.length - 2) + ' more)' : '');
}

return {
  ok: true,
  message: ORG_msg,
  counts: {
    sequences: ORG_stats.Sequences, video: ORG_stats.Video, graphics: ORG_stats.Graphics,
    images: ORG_stats.Images, audio: ORG_stats.Audio, music: ORG_stats.Music, sfx: ORG_stats.Sfx,
    extracted: ORG_stats.Extracted,
    aep: ORG_stats.Aep, mogrt: ORG_stats.Mogrt, nested: ORG_stats.Nested, premiere: ORG_stats.Premiere,
    other: ORG_stats.Other, folders: ORG_stats.folders, errors: ORG_errors.length
  }
};
