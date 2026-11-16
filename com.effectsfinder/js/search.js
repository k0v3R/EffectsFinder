/*
 * EffectsFinder — search module (pure, no dependencies).
 * Works inside the CEP panel / WebView2 window and in Node (tools/test-search.js).
 *
 * Search modes:
 *  - strict: the whole query as one literal substring, case-insensitive
 *    ("warp st" → Warp Stabilizer; "w s" matches only names that contain
 *    the exact sequence "w s");
 *  - quick: the same literal match, plus search by the first letters of the
 *    effect name words ("ws" → Warp Stabilizer, "gb" → Gaussian Blur);
 *  - several tokens separated by spaces: every token must match;
 *  - wrong keyboard layout: "цфкз" finds "warp", "hfpv" — "разм" (both ways);
 *  - normalization: case, "ё"→"е", extra spaces;
 *  - match indices are returned in coordinates of the original string
 *    (for highlighting);
 *  - filterHidden() drops pseudo-effects that Premiere exposes through QE
 *    but that do not exist in the Effects panel (camera RAW source settings).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api; /* Node: tests */
  }
  root.EFSearch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SEP = '\u0001';

  /* ЙЦУКЕН ↔ QWERTY key correspondence (by physical key position). */
  var RU_KEYS = 'йцукенгшщзхъфывапролджэячсмитьбю.ё';
  var EN_KEYS = 'qwertyuiop[]asdfghjkl;\'zxcvbnm,./`';

  var RU_TO_EN = {};
  var EN_TO_RU = {};
  (function buildLayoutMaps() {
    for (var i = 0; i < RU_KEYS.length; i++) {
      RU_TO_EN[RU_KEYS.charAt(i)] = EN_KEYS.charAt(i);
      EN_TO_RU[EN_KEYS.charAt(i)] = RU_KEYS.charAt(i);
    }
  })();

  function mapChars(text, map) {
    var out = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      var lower = ch.toLowerCase();
      var mapped = map[lower];
      if (mapped === undefined) out += ch;
      else out += (lower === ch) ? mapped : mapped.toUpperCase();
    }
    return out;
  }

  /* "цфкз" → "warp" */
  function toEnLayout(text) { return mapChars(String(text), RU_TO_EN); }

  /* "warp" → "цфкз" */
  function toRuLayout(text) { return mapChars(String(text), EN_TO_RU); }

  function idOf(item) { return item.k + SEP + item.n; }

  /* Repair ids written by the pre-fix EF_escapeJson, which squashed the
     \u0001 separator into a plain space ("vfx Warp Stabilizer"): restore
     the separator so the id matches its item again. Already-correct ids
     and strings that are not kind + name pass through untouched. */
  function normalizeId(id) {
    var s = String(id);
    if (s.indexOf(SEP) >= 0) return s;
    var m = /^(vfx|afx|vtr|atr|cmd) (.+)$/.exec(s);
    return m ? m[1] + SEP + m[2] : s;
  }

  /* Normalization with a "normalized index → original index" map. */
  function normalizeWithMap(s) {
    var text = '';
    var map = [];
    var lastWasSpace = true; /* also trims leading spaces */
    var str = String(s == null ? '' : s);
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      var low = ch.toLowerCase();
      if (low === 'ё') low = 'е';
      if (low === ' ') {
        if (lastWasSpace) continue;
        lastWasSpace = true;
        text += ' ';
        map.push(i);
      } else {
        lastWasSpace = false;
        text += low;
        map.push(i);
      }
    }
    while (text.charAt(text.length - 1) === ' ') {
      text = text.slice(0, -1);
      map.pop();
    }
    return { text: text, map: map };
  }

  function normalize(s) { return normalizeWithMap(s).text; }

  function isWordStart(text, i) {
    if (i === 0) return true;
    var prev = text.charAt(i - 1);
    return prev === ' ' || prev === '-' || prev === '(' || prev === '/' || prev === '_' || prev === '.';
  }

  /* Letters and digits only (Cyrillic included); used to pick word initials. */
  function isNameChar(ch) {
    return (ch >= 'a' && ch <= 'z') ||
           (ch >= '0' && ch <= '9') ||
           (ch >= 'а' && ch <= 'я') || ch === 'ё';
  }

  /*
   * First letters of the words of a normalized name: "warp stabilizer" →
   * { initials: 'ws', positions: [0, 5] }. Punctuation ("&", parentheses)
   * is skipped — only letters and digits count. Positions are indices in
   * the normalized text, so they can be mapped back for highlighting.
   */
  function initialsOf(text) {
    var letters = [];
    var positions = [];
    var start = 0;
    for (var i = 0; i <= text.length; i++) {
      if (i === text.length || text.charAt(i) === ' ') {
        for (var j = start; j < i; j++) {
          if (isNameChar(text.charAt(j))) {
            letters.push(text.charAt(j));
            positions.push(j);
            break;
          }
        }
        start = i + 1;
      }
    }
    return { initials: letters.join(''), positions: positions };
  }

  /*
   * Literal token match: the token must occur in the text as a contiguous
   * substring (case was already removed by normalization).
   */
  function matchTokenLiteral(token, text) {
    if (!token) return { score: 0, indices: [] };
    var at = text.indexOf(token);
    if (at < 0) return null;
    var indices = [];
    for (var i = 0; i < token.length; i++) indices.push(at + i);

    var score = 2 + token.length;
    if (at === 0) score += 5;
    else if (isWordStart(text, at)) score += 3;
    /* the earlier and the shorter the name — the higher the score */
    score -= at * 0.05;
    if (text === token) score += 10;
    return { score: score, indices: indices };
  }

  /*
   * Acronym token match (quick mode only): the token must be a prefix of
   * the name's initials ("ws" → Warp Stabilizer, "gb" → Gaussian Blur).
   * The score is kept below literal matches so exact text wins.
   */
  function matchTokenInitials(token, ini) {
    if (!token || !ini || !ini.initials) return null;
    if (ini.initials.length < token.length) return null;
    if (ini.initials.lastIndexOf(token, 0) !== 0) return null;
    var indices = ini.positions.slice(0, token.length);
    return { score: 3 + 2 * token.length, indices: indices };
  }

  function hasOwn(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  var KIND_ORDER = ['vfx', 'vtr', 'afx', 'atr'];

  /*
   * Group search results by effect kind — for the list with group headers.
   * Order: VFX → VTR → AFX → ATR.
   */
  function groupByKind(entries) {
    var buckets = {};
    for (var i = 0; i < entries.length; i++) {
      var kind = entries[i].item.k;
      if (!buckets[kind]) buckets[kind] = [];
      buckets[kind].push(entries[i]);
    }
    var out = [];
    for (var j = 0; j < KIND_ORDER.length; j++) {
      var key = KIND_ORDER[j];
      if (buckets[key] && buckets[key].length) out.push({ kind: key, entries: buckets[key] });
    }
    for (var other in buckets) {
      if (!hasOwn(buckets, other)) continue;
      if (KIND_ORDER.indexOf(other) !== -1) continue;
      out.push({ kind: other, entries: buckets[other] });
    }
    return out;
  }

  /*
   * Token variants: as typed, plus the same in the other keyboard layout.
   * Needed so "цфкз" finds "warp" and "hfpv" — "разм".
   */
  function tokenVariants(token) {
    var list = [token];
    var en = toEnLayout(token);
    var ru = toRuLayout(token);
    if (en !== token && list.indexOf(en) === -1) list.push(en);
    if (ru !== token && list.indexOf(ru) === -1) list.push(ru);
    return list;
  }

  /*
   * Best match across layout variants. In quick mode an acronym match is
   * allowed alongside the literal one; the as-typed variant wins ties.
   */
  function bestMatch(variants, text, ini, quick) {
    var best = null;
    for (var i = 0; i < variants.length; i++) {
      var token = variants[i];
      var m = matchTokenLiteral(token, text);
      if (quick && ini) {
        var mi = matchTokenInitials(token, ini);
        if (mi && (!m || mi.score > m.score)) m = mi;
      }
      if (!m) continue;
      var score = m.score + (i === 0 ? 0.5 : 0);
      if (!best || score > best.score) best = { score: score, indices: m.indices };
    }
    return best;
  }

  /*
   * Pseudo-effects that Premiere returns through QE lists but that do not
   * exist in the Effects panel, so they cannot be applied like ordinary
   * effects. Matched by display name; the list is easy to extend.
   */
  var HIDDEN_PATTERNS = [
    /source settings/i,      /* Sony / Canon / RED / CinemaDNG / GoPro / Nikon … source settings */
    /development settings/i, /* ARRIRAW Development Settings, MXF/ARRIRAW Development Settings */
    /raw settings/i,         /* PRORes RAW Settings and similar */
    /^blackmagic raw$/i      /* Blackmagic RAW (bare codec name, no suffix to anchor on) */
  ];

  function isHiddenEffectName(name) {
    var n = String(name == null ? '' : name);
    if (!n) return false;
    for (var i = 0; i < HIDDEN_PATTERNS.length; i++) {
      if (HIDDEN_PATTERNS[i].test(n)) return true;
    }
    return false;
  }

  /* Drop hidden pseudo-effects from an items list [{ k, n }]. */
  function filterHidden(items) {
    var out = [];
    if (!items) return out;
    for (var i = 0; i < items.length; i++) {
      if (!isHiddenEffectName(items[i] && items[i].n)) out.push(items[i]);
    }
    return out;
  }

  /*
   * Search over the item list.
   *
   * items : [{ k: 'vfx'|'afx'|'vtr'|'atr', n: 'Effect name' }]
   * query : string; space-separated tokens, every token must match
   * opts  : {
   *   kinds, favorites, recents, onlyFavorites, onlyRecents, limit,
   *   strict — strict mode: literal match only (quick adds initials)
   * }
   */
  function search(items, query, opts) {
    opts = opts || {};
    var normQuery = normalize(query);
    var quick = !opts.strict;

    /* strict: the whole query is one literal token, spaces included
       ("w s" matches only the exact sequence "w s");
       quick: tokens are matched independently — literal or initials. */
    var tokens = normQuery.length ? (quick ? normQuery.split(' ') : [normQuery]) : [];
    var variants = [];
    for (var v = 0; v < tokens.length; v++) variants.push(tokenVariants(tokens[v]));

    var favSet = {};
    var favs = opts.favorites || [];
    for (var f = 0; f < favs.length; f++) favSet[favs[f]] = true;

    var recents = opts.recents || [];
    var recentRank = {};
    for (var r = 0; r < recents.length; r++) {
      if (!hasOwn(recentRank, recents[r])) recentRank[recents[r]] = recents.length - r;
    }

    var kinds = opts.kinds || null;
    var out = [];

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (kinds && !kinds[item.k]) continue;

      var id = idOf(item);
      var isFav = favSet[id] === true;
      if (opts.onlyFavorites && !isFav) continue;
      var isRecent = hasOwn(recentRank, id);
      if (opts.onlyRecents && !isRecent) continue;

      var norm = normalizeWithMap(item.n);
      var total = 0;
      var normIdx = [];

      if (tokens.length) {
        /* Initials are computed once per name, not per token. */
        var ini = quick ? initialsOf(norm.text) : null;
        var allMatched = true;
        for (var t = 0; t < tokens.length; t++) {
          var m = bestMatch(variants[t], norm.text, ini, quick);
          if (!m) { allMatched = false; break; }
          total += m.score;
          for (var x = 0; x < m.indices.length; x++) normIdx.push(m.indices[x]);
        }
        if (!allMatched) continue;
        if (isFav) total += 1.5;
        if (isRecent) total += 0.05 * recentRank[id];
      }

      var origIdx = [];
      for (var y = 0; y < normIdx.length; y++) {
        if (norm.map[normIdx[y]] !== undefined) origIdx.push(norm.map[normIdx[y]]);
      }

      out.push({ item: item, score: total, indices: origIdx });
    }

    out.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      var an = normalize(a.item.n);
      var bn = normalize(b.item.n);
      if (an < bn) return -1;
      if (an > bn) return 1;
      return 0;
    });

    var limit = opts.limit || 200;
    if (out.length > limit) out.length = limit;
    return out;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* Highlight matched characters (indices are in original-string coordinates). */
  function highlight(name, indices) {
    var set = [];
    for (var i = 0; i < indices.length; i++) set[indices[i]] = true;
    var out = '';
    var inB = false;
    var str = String(name);
    for (var j = 0; j < str.length; j++) {
      var want = set[j] === true;
      if (want && !inB) { out += '<b>'; inB = true; }
      else if (!want && inB) { out += '</b>'; inB = false; }
      out += escapeHtml(str.charAt(j));
    }
    if (inB) out += '</b>';
    return out;
  }

  return {
    idOf: idOf,
    normalizeId: normalizeId,
    normalize: normalize,
    normalizeWithMap: normalizeWithMap,
    toEnLayout: toEnLayout,
    toRuLayout: toRuLayout,
    initialsOf: initialsOf,
    matchTokenLiteral: matchTokenLiteral,
    matchTokenInitials: matchTokenInitials,
    isHiddenEffectName: isHiddenEffectName,
    filterHidden: filterHidden,
    HIDDEN_PATTERNS: HIDDEN_PATTERNS,
    search: search,
    groupByKind: groupByKind,
    KIND_ORDER: KIND_ORDER,
    escapeHtml: escapeHtml,
    highlight: highlight
  };
});
