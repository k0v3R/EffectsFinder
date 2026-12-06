'use strict';
/*
 * Static checks for the built-in commands (com.effectsfinder/commands/*.jsx):
 *  - syntax: every file must parse as a function body (the host wraps it in
 *    (function(){ … })(), so a top-level `return` is by design and legal —
 *    the file is parsed wrapped, never as a program);
 *  - ES3: ExtendScript is ES3 — let/const, arrow functions, template
 *    literals, for..of, default/rest parameters, classes, and the common
 *    ES5+ built-ins (Array.isArray/map/forEach/filter/indexOf-as-method,
 *    Object.keys, JSON, String.trim, Function.bind) are parse errors or
 *    runtime failures inside ExtendScript and must not appear;
 *  - BOM: every command file is UTF-8 with BOM (EF BB BF).
 * Run: node tools/check-es3.js   (also spawned by tools/run-all.js)
 * Exit code: 0 — all checks passed, 1 — there are failures.
 */

var fs = require('fs');
var path = require('path');

var lib = require('./test-lib.js');
var ok = lib.ok;

var commandsDir = path.join(__dirname, '..', 'com.effectsfinder', 'commands');
var files = fs.readdirSync(commandsDir).filter(function (f) { return /\.jsx$/.test(f); }).sort();

/* ES5+ built-ins and syntax that must not appear in ES3 sources. Word checks
   run on the source with string literals and comments stripped, so a
   "forEach" inside a comment or a name never trips the check. */
var ES5_GLOBALS = [
  'Array.isArray', 'Object.keys', 'Object.create', 'Object.defineProperty',
  'Object.freeze', 'Object.assign', 'JSON.parse', 'JSON.stringify',
  '.map(', '.forEach(', '.filter(', '.some(', '.every(', '.reduce(',
  '.trim(', '.bind('
];
var ES5_KEYWORDS = [
  ['\\blet\\s', 'let'],
  ['\\bconst\\s', 'const'],
  ['=>', 'arrow function'],
  ['`', 'template literal'],
  ['\\bfor\\s*\\(\\s*(var|let|const)?\\s*\\w+\\s+of\\s', 'for..of'],
  ['\\.\\.\\.', 'spread/rest'],
  ['\\bclass\\s+\\w', 'class'],
  ['\\bstatic\\s+\\w+\\s*\\(', 'static method'],
  ['\\byield\\s', 'yield']
];

function stripLiteralsAndComments(src) {
  /* state machine: code / 'string' / "string" / line comment / block comment */
  var out = '';
  var i = 0;
  var n = src.length;
  var mode = 'code';
  while (i < n) {
    var ch = src.charAt(i);
    var next = i + 1 < n ? src.charAt(i + 1) : '';
    if (mode === 'code') {
      if (ch === "'" || ch === '"') { mode = 'str'; i++; continue; }
      if (ch === '/' && next === '/') { mode = 'line'; i += 2; continue; }
      if (ch === '/' && next === '*') { mode = 'block'; i += 2; continue; }
      out += ch;
      i++;
      continue;
    }
    if (mode === 'str') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === "'" || ch === '"') { mode = 'code'; out += ' '; }
      i++;
      continue;
    }
    if (mode === 'line') {
      if (ch === '\n' || ch === '\r') { mode = 'code'; out += ch; }
      i++;
      continue;
    }
    /* block */
    if (ch === '*' && next === '/') { mode = 'code'; out += ' '; i += 2; continue; }
    i++;
  }
  return out;
}

console.log('ES3 / BOM checks (com.effectsfinder/commands/*.jsx):');

if (files.length === 0) {
  ok(false, 'no command files found in ' + commandsDir);
} else {
  ok(true, files.length + ' command file(s) found');
}

for (var f = 0; f < files.length; f++) {
  var name = files[f];
  var full = path.join(commandsDir, name);

  /* BOM */
  var buf = fs.readFileSync(full);
  var hasBom = buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF;
  ok(hasBom, name + ': UTF-8 BOM present');

  /* syntax as a function body (the host wraps the source, top-level return is legal) */
  var src = buf.toString('utf8').replace(/^\uFEFF/, '');
  var parses = true;
  var parseErr = '';
  try {
    /* eslint-disable no-new-func */
    new Function(src);
    /* eslint-enable no-new-func */
  } catch (eP) {
    parses = false;
    parseErr = String(eP && eP.message || eP);
  }
  ok(parses, name + ': parses as a function body' + (parses ? '' : ' — ' + parseErr));

  /* ES3 */
  var code = stripLiteralsAndComments(src);
  var bad = [];
  for (var k = 0; k < ES5_GLOBALS.length; k++) {
    if (code.indexOf(ES5_GLOBALS[k]) !== -1) bad.push(ES5_GLOBALS[k]);
  }
  for (var r = 0; r < ES5_KEYWORDS.length; r++) {
    try {
      if (new RegExp(ES5_KEYWORDS[r][0]).test(code)) bad.push(ES5_KEYWORDS[r][1]);
    } catch (eR) { /* a malformed pattern is our bug, not the source's */ }
  }
  ok(bad.length === 0, name + ': ES3 clean' + (bad.length ? ' — found: ' + bad.join(', ') : ''));
}

lib.finish();
