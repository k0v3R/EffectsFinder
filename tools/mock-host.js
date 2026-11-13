'use strict';
/*
 * A Premiere mock for checking the EffectsFinder window locally without
 * Premiere installed: answers the file-bridge requests ($._EFF_.*) with
 * canned responses.
 *
 * Run: node tools/mock-host.js --data <data directory>
 * The directory must match the one passed to the shell (--data).
 */

var fs = require('fs');
var path = require('path');

var args = process.argv.slice(2);
var dataDir = null;
var mockScale = 1;
for (var i = 0; i < args.length; i++) {
  if (args[i] === '--data' && i + 1 < args.length) { dataDir = args[i + 1]; i++; }
  else if (args[i] === '--scale' && i + 1 < args.length) { mockScale = parseFloat(args[i + 1]); i++; }
}
if (!dataDir) {
  console.error('Usage: node tools/mock-host.js --data <dir>');
  process.exit(2);
}

var BIG = null;
if (args.indexOf('--big') !== -1) {
  BIG = [];
  var vfx = ['Lumetri Color','Gaussian Blur','Directional Blur','Radial Blur','Camera Blur','Sharpen','Crop',
    'Black & White','Color Balance (RGB)','Color Balance (HLS)','Invert','Posterize','Tint','Vibrance','Mirror',
    'Lens Distortion','Twirl','Warp Stabilizer','Transform','Wave Warp','Turbulent Displace','Ripple','Offset',
    'Alpha Adjust','Basic 3D','Bevel Alpha','Bevel Edges','Channel Blur','Compound Blur','Drop Shadow','Edge Feather',
    'Extract','Find Edges','Gamma Correction','Ghosting','Grid','Lighting Effects','Linear Color Key','Luma Key',
    'Noise','Roughen Edges','Saturation','Set Matte','Solarize','Strobe Light','Texturize','Threshold','Track Matte Key'];
  var afx = ['Dynamics','Dynamics Processing','Parametric Equalizer','Multiband Compressor','DeNoise','DeReverb',
    'Reverb','Bass','Treble','Volume','Balance','Delay','Chorus/Flanger','Phaser','Notch Filter','Highpass','Lowpass',
    'Pitch Shifter','Vocal Enhancer','Mastering','Hard Limiter','Tube-modeled Compressor','Spectral Noise Reduction'];
  var vtr = ['Cross Dissolve','Film Dissolve','Additive Dissolve','Dip to Black','Dip to White','Push','Slide','Split',
    'Wipe','Iris','Page Peel','Cube Spin','Flip Over','Fold Up','Spin Away','Stretch In','Stretch Out','Swirl',
    'Venetian Blinds','Barn Doors','Clock Wipe','Gradient Wipe','Checker Wipe','Morph Cut'];
  var atr = ['Constant Power','Constant Gain','Exponential Fade'];
  var i;
  for (i = 0; i < vfx.length; i++) BIG.push({ k: 'vfx', n: vfx[i] });
  for (i = 0; i < afx.length; i++) BIG.push({ k: 'afx', n: afx[i] });
  for (i = 0; i < vtr.length; i++) BIG.push({ k: 'vtr', n: vtr[i] });
  for (i = 0; i < atr.length; i++) BIG.push({ k: 'atr', n: atr[i] });
  BIG.push({ k: 'vfx', n: 'Направленное размытие' });
  BIG.push({ k: 'vfx', n: 'Размытие по Гауссу' });
  BIG.push({ k: 'vtr', n: 'Перекрёстное растворение' });
}
var bridgeDir = path.join(dataDir, 'bridge');
fs.mkdirSync(bridgeDir, { recursive: true });

var ITEMS = [
  { k: 'vfx', n: 'Lumetri Color' },
  { k: 'vfx', n: 'Gaussian Blur' },
  { k: 'vfx', n: 'Directional Blur' },
  { k: 'vfx', n: 'Radial Blur' },
  { k: 'vfx', n: 'Camera Blur' },
  { k: 'vfx', n: 'Sharpen' },
  { k: 'vfx', n: 'Crop' },
  { k: 'vfx', n: 'Black & White' },
  { k: 'vfx', n: 'Color Balance (RGB)' },
  { k: 'vfx', n: 'Invert' },
  { k: 'vfx', n: 'Posterize' },
  { k: 'vfx', n: 'Tint' },
  { k: 'vfx', n: 'Vibrance' },
  { k: 'vfx', n: 'Mirror' },
  { k: 'vfx', n: 'Lens Distortion' },
  { k: 'vfx', n: 'Twirl' },
  { k: 'vfx', n: 'Warp Stabilizer' },
  { k: 'vfx', n: 'Transform' },
  { k: 'afx', n: 'Dynamics' },
  { k: 'afx', n: 'Parametric Equalizer' },
  { k: 'afx', n: 'DeNoise' },
  { k: 'afx', n: 'Reverb' },
  { k: 'afx', n: 'Bass' },
  { k: 'afx', n: 'Treble' },
  { k: 'afx', n: 'Volume' },
  { k: 'vtr', n: 'Cross Dissolve' },
  { k: 'vtr', n: 'Film Dissolve' },
  { k: 'vtr', n: 'Dip to Black' },
  { k: 'vtr', n: 'Dip to White' },
  { k: 'vtr', n: 'Push' },
  { k: 'vtr', n: 'Slide' },
  { k: 'vtr', n: 'Wipe' },
  { k: 'vtr', n: 'Iris' },
  { k: 'atr', n: 'Constant Power' },
  { k: 'atr', n: 'Constant Gain' },
  { k: 'atr', n: 'Exponential Fade' }
];

function cacheRead() {
  try {
    var kinds = {};
    var order = ['vfx', 'afx', 'vtr', 'atr'];
    for (var i = 0; i < order.length; i++) {
      /* Same per-kind stamp layout as the real host (db-app-<kind>.txt). */
      var stamp = fs.readFileSync(path.join(dataDir, 'db-app-' + order[i] + '.txt'), 'utf8').trim();
      if (stamp !== 'mock') return null;
      kinds[order[i]] = JSON.parse(fs.readFileSync(path.join(dataDir, 'db-' + order[i] + '.json'), 'utf8'));
    }
    return { app: 'mock', kinds: kinds };
  } catch (e) { return null; }
}

function respond(script) {
  if (/resetCache/.test(script)) {
    return JSON.stringify({ ok: true, data: { cleared: true } });
  }
  if (/listKind/.test(script)) {
    var kindMatch = /listKind\("([a-z]+)"\)/.exec(script);
    var kind = kindMatch ? kindMatch[1] : 'vfx';
    var source = (BIG || ITEMS).filter(function (it) { return it.k === kind; });
    var names = source.map(function (it) { return it.n; });
    try {
      fs.writeFileSync(path.join(dataDir, 'db-' + kind + '.json'), JSON.stringify(names), 'utf8');
      fs.writeFileSync(path.join(dataDir, 'db-app-' + kind + '.txt'), 'mock', 'utf8');
    } catch (e) { /* ignore */ }
    return JSON.stringify({ ok: true, data: { kind: kind, names: names } });
  }
  if (/getDatabase/.test(script)) {
    var cache = cacheRead();
    if (cache) return JSON.stringify({ ok: true, data: { json: JSON.stringify(cache) } });
    return JSON.stringify({ ok: true, data: { missing: true } });
  }
  if (/loadPrefs/.test(script)) {
    return JSON.stringify({
      ok: true,
      data: {
        json: JSON.stringify({
          v: 2,
          favs: [], recents: [],
          kinds: { vfx: true, afx: true, vtr: true, atr: true },
          scale: mockScale
        })
      }
    });
  }
  if (/savePrefs/.test(script)) {
    return JSON.stringify({ ok: true, data: { saved: true } });
  }
  if (/typeof\s+\$\._EFF_/.test(script)) {
    return 'object';
  }
  if (/listCommands/.test(script)) {
    return JSON.stringify({
      ok: true,
      data: {
        commands: [
          { name: 'Smart Bins', source: 'builtin', desc: 'Sort project sources into category bins' },
          { name: 'Auto Bins', source: 'builtin', desc: 'Sort project sources by file extensions' },
          { name: 'Demo Command', source: 'user', desc: 'Example user command' }
        ]
      }
    });
  }
  if (/runCommand\("([^"]+)"\)/.test(script)) {
    var cmdMatch = /runCommand\("([^"]+)"\)/.exec(script);
    return JSON.stringify({
      ok: true,
      data: { name: cmdMatch ? cmdMatch[1] : '', message: 'mock: finished' }
    });
  }
  if (/\.apply\(/.test(script)) {
    return JSON.stringify({
      ok: true,
      data: { applied: 2, failed: 0, name: 'Gaussian Blur', kind: 'vfx', verified: true }
    });
  }
  if (/diagnostics/.test(script)) {
    return JSON.stringify({
      ok: true,
      data: { appVersion: '26.2 (mock)', qeProjectMethods: ['getVideoEffectList', 'getAudioEffectList'] }
    });
  }
  return JSON.stringify({ ok: true, data: {} });
}

console.log('[mock-host] dir: ' + dataDir);

setInterval(function () {
  var names;
  try { names = fs.readdirSync(bridgeDir); } catch (e) { return; }

  for (var i = 0; i < names.length; i++) {
    var name = names[i];
    if (name.indexOf('req-') !== 0 || name.slice(-5) !== '.json') continue;

    var file = path.join(bridgeDir, name);
    var raw = null;
    try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { continue; }
    try { fs.unlinkSync(file); } catch (e) { /* ignore */ }

    var msg = null;
    try { msg = JSON.parse(raw); } catch (e) { continue; }
    if (!msg || !msg.id) continue;

    var result = respond(String(msg.script || ''));
    var out = path.join(bridgeDir, 'res-' + msg.id + '.json');
    try {
      fs.writeFileSync(out, JSON.stringify({ id: msg.id, result: result }), 'utf8');
    } catch (e) { continue; }

    var short = String(msg.script || '').replace(/\s+/g, ' ').slice(0, 90);
    console.log('[mock-host] ' + msg.id + ' ← ' + short);
  }
}, 40);




