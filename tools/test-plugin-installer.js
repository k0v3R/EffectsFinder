// CLI tests for dist\EffectsFinder-Plugin.exe (run with the Photoshop-bundled node).
// Everything runs against temp dirs via --ext-root/--data; the real %APPDATA%
// and the registry (PlayerDebugMode) are never touched (the exe skips the
// registry write when --ext-root is set).
//
// Console output of the exe is invisible in pipes (AttachConsole) — every check
// judges by exit code + file state.

'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EXE = path.join(ROOT, 'dist', 'EffectsFinder-Plugin.exe');
const SRC = path.join(ROOT, 'com.effectsfinder');

let failures = 0;

function ok(cond, msg) {
  if (cond) { console.log('  ok  ' + msg); }
  else { failures++; console.log('  FAIL ' + msg); }
}

function run(args) {
  try {
    execFileSync(EXE, args, { stdio: 'pipe' });
    return 0;
  } catch (e) {
    return e.status === undefined ? -1 : e.status;
  }
}

function listFiles(dir) {
  const out = [];
  function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(path.relative(dir, p));
    }
  }
  walk(dir);
  return out.sort();
}

function expectedFiles() {
  return listFiles(SRC).filter((f) => !f.startsWith('commands' + path.sep));
}

function bytes(dir, rel) {
  return fs.readFileSync(path.join(dir, rel));
}

function main() {
  if (!fs.existsSync(EXE)) { console.log('FAIL: ' + EXE + ' not found — build first'); process.exit(1); }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ef-plugin-inst-'));
  const extRoot = path.join(tmp, 'cep');
  const data = path.join(tmp, 'data');
  const ext = path.join(extRoot, 'com.effectsfinder');
  const installArgs = ['--install', '--ext-root', extRoot, '--data', data];

  console.log('tmp: ' + tmp);

  // --- 1. Fresh install ---
  console.log('[1] fresh install');
  ok(run(installArgs) === 0, 'exit 0');
  ok(fs.existsSync(ext), 'extension folder created');
  const want = expectedFiles();
  const got = listFiles(ext);
  ok(got.length === want.length && want.every((f, i) => f === got[i]),
    'file set matches source minus commands/ (' + want.length + ' files)');
  ok(!fs.existsSync(path.join(ext, 'commands')), 'commands/ not installed');
  let byteExact = true;
  for (const f of want) {
    const a = bytes(SRC, f), b = bytes(ext, f);
    if (a.length !== b.length || !a.equals(b)) { byteExact = false; console.log('    differs: ' + f); }
  }
  ok(byteExact, 'all files byte-exact (BOM included)');

  // --- 2. Idempotent re-run ---
  console.log('[2] idempotent re-run');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'marker.txt'), 'keep me');
  ok(run(installArgs) === 0, 'exit 0');
  ok(listFiles(ext).length === want.length, 'no extra files');

  // --- 3. Modified file -> backup + restore ---
  console.log('[3] modified file is backed up and repaired');
  const victimRel = path.join('js', 'main.js');
  fs.writeFileSync(path.join(ext, victimRel), '// tampered');
  ok(run(installArgs) === 0, 'exit 0');
  ok(bytes(ext, victimRel).equals(bytes(SRC, victimRel)), 'tampered file restored byte-exact');
  const backups = fs.existsSync(path.join(data, 'plugin-backup'))
    ? fs.readdirSync(path.join(data, 'plugin-backup')) : [];
  ok(backups.length === 1, 'backup folder created (' + backups[0] + ')');
  const backedUp = backups.length === 1
    ? bytes(path.join(data, 'plugin-backup', backups[0]), victimRel) : null;
  ok(backedUp !== null && backedUp.toString('utf8') === '// tampered', 'backup holds the tampered bytes');

  // --- 4. Missing file restored, stale file removed ---
  console.log('[4] repair: missing file restored, stale file removed');
  fs.unlinkSync(path.join(ext, path.join('css', 'style.css')));
  fs.writeFileSync(path.join(ext, path.join('js', 'stale.js')), '// stale');
  ok(run(installArgs) === 0, 'exit 0');
  ok(bytes(ext, path.join('css', 'style.css')).equals(bytes(SRC, path.join('css', 'style.css'))),
    'missing file restored');
  ok(!fs.existsSync(path.join(ext, path.join('js', 'stale.js'))), 'stale file removed');
  ok(listFiles(ext).length === want.length, 'tree mirrors the payload again');

  // --- 5. Older version installed -> update ---
  console.log('[5] update from an older version');
  const manifestRel = path.join('CSXS', 'manifest.xml');
  const manifestOld = bytes(ext, manifestRel).toString('utf8')
    .replace(/ExtensionBundleVersion="0\.8\.6"/, 'ExtensionBundleVersion="0.8.5"');
  fs.writeFileSync(path.join(ext, manifestRel), manifestOld);
  fs.writeFileSync(path.join(ext, path.join('js', 'main.js')), '// older-version edit');
  ok(run(installArgs) === 0, 'exit 0');
  ok(bytes(ext, path.join('js', 'main.js')).equals(bytes(SRC, path.join('js', 'main.js'))),
    'edited file overwritten with the payload bytes');
  ok(bytes(ext, manifestRel).equals(bytes(SRC, manifestRel)), 'manifest restored to payload version');

  // --- 6. Uninstall keeps data ---
  console.log('[6] uninstall (data kept)');
  fs.writeFileSync(path.join(data, 'settings.json'), '{}');
  ok(run(['--uninstall', '--ext-root', extRoot, '--data', data]) === 0, 'exit 0');
  ok(!fs.existsSync(ext), 'extension folder removed');
  ok(fs.existsSync(path.join(data, 'settings.json')), 'user data kept');
  ok(fs.existsSync(path.join(data, 'marker.txt')), 'pre-existing data file kept');

  // --- 7. Uninstall when absent + --purge ---
  console.log('[7] uninstall when absent, then purge');
  ok(run(['--uninstall', '--ext-root', extRoot, '--data', data]) === 0, 'exit 0 (nothing to remove)');
  fs.mkdirSync(extRoot, { recursive: true });
  run(installArgs);
  ok(run(['--uninstall', '--purge', '--ext-root', extRoot, '--data', data]) === 0, 'exit 0');
  ok(!fs.existsSync(ext), 'extension folder removed');
  ok(!fs.existsSync(data), 'user data removed with --purge');

  // --- 8. Unknown arg ---
  console.log('[8] unknown argument');
  ok(run(['--bogus']) === 2, 'exit 2');

  console.log(failures === 0 ? '\nALL PASS' : '\n' + failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
}

main();
