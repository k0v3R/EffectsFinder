# Contributing

## Layout

```
com.effectsfinder/     CEP extension (panel, launcher, host script, commands, UI)
hotkey/                Shell source is ../hotkey/EffectsFinderShell.cs;
                       this folder holds the built exe (gitignored)
scripts/               install, uninstall, build-hotkey, build-zxp
tools/                 Node test suites, MCP server, Premiere mock
docs/                  commands, handoffs, Premiere API notes
```

The installer exes (`dist/EffectsFinder-Plugin.exe`, `dist/EffectsFinder-Commands.exe`) are external artifacts. Their sources are not in this repository.

## Build

```powershell
# Shell (required after any EffectsFinderShell.cs change)
powershell -ExecutionPolicy Bypass -File scripts\build-hotkey.ps1
powershell -ExecutionPolicy Bypass -File scripts\build-hotkey.ps1 --selftest

# Signed ZXP
powershell -ExecutionPolicy Bypass -File scripts\build-zxp.ps1
```

`build-hotkey.ps1` uses `csc.exe` and the WebView2 SDK from NuGet. `build-zxp.ps1` uses ZXPSignCmd with a self-signed certificate — fine for local use, not for Adobe Marketplace.

## Test

```powershell
npm test                            # all 16 suites; non-zero exit on any failure
node tools\run-all.js               # same, without npm

# Individual suites:
node tools\test-search.js          # 75
node tools\test-commands.js        # 34
node tools\test-modes.js           # 63
node tools\test-launcher.js        # 54
node tools\test-bridge.js          #  9
node tools\test-strings.js         #  4
node tools\test-smart-bins.js      # 189
node tools\test-auto-bins.js       # 73
node tools\test-smart-nest.js      # 66
node tools\test-close-gaps.js      # 34
node tools\test-remove-effects.js  # 35
node tools\test-unnest.js          # 62
node tools\test-mcp-server.js      # 57
node tools\test-ppro-listkind.js   # 39
node tools\test-ppro-apply.js      # 24
node tools\test-ppro-prefs.js      # 27
```

16 suites, 845 tests, plus `tools/test-lib.js` (harness, not a suite). `node --check` every changed `.js`. For `ppro.jsx` and `commands/*.jsx`, copy to a temporary `.js` and check that; it still will not catch ES3 reserved words.

UI without Premiere: `node tools/mock-host.js --data <dir> [--scale 1.25]`.

Shell self-test: `EffectsFinderShell.exe --selftest --data <dir> --ext <extension path>` → `selftest.txt` + `shell-selftest.png`.

## Install a local build

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
# stop EffectsFinderShell.exe first if it is running — the exe is locked
```

One full Premiere restart loads the new `ppro.jsx`, pages, and shell. `?v=NNN` in the manifest busts the CEP page cache.

## CEP diagnostics

Source: the CEP 12 Debugging Handbook in [Adobe-CEP/CEP-Resources](https://github.com/Adobe-CEP/CEP-Resources).

- **Remote debug**: `.debug` maps the panel to port 8088 and the launcher to 8089; open `http://localhost:PORT` in Chrome. Unsigned loading needs `PlayerDebugMode=1` — `install.ps1` already sets it for CSXS.9…14.
- **CEP logs**: set `LogLevel` (string `6`) under `HKCU\Software\Adobe\CSXS.<N>` where `<N>` is the host's CEP version, restart Premiere, then read `%TEMP%\CEP<N>-PPRO*.log` (engine) and the `CEPHtmlEngine<N>-PPRO-*-renderer.log` siblings.
- **Crash dumps**: `%APPDATA%\Adobe\CRLogs\dumps`.
- **Known CEP 12 quirks** (Issues.md): `getOSInformation` misreports Win 11 — never rely on it; SharedArrayBuffer/COOP blank panels do not apply (we do not use SharedArrayBuffer); the strict CSP/SameSite tightening of CEP 11 does not bite (no remote content).
- **Signing**: ZXPSignCmd 4.1.103 is the newest. KnownIssue2024 (blank panels after UPIA installs — symlinks extracted as text files) does not affect `install.ps1`, which copies files directly, but keep it in mind when triaging other people's ZXP reports.
- **Reference samples**: [Adobe-CEP/Samples](https://github.com/Adobe-CEP/Samples) → `PProPanel` is the canonical Premiere CEP panel; use it to cross-check QE/DOM recipes (our own facts stay in [PREMIERE-API-NOTES.md](PREMIERE-API-NOTES.md)).

## Version locations

Change all of them together, and only when the user asked for a bump:

| File | What |
|---|---|
| `hotkey/EffectsFinderShell.cs` | `AppVersion` (also the shell page `?v=`) |
| `com.effectsfinder/CSXS/manifest.xml` | `ExtensionBundleVersion`, both `Version`, both `MainPath ?v=NNN` |
| `index.html`, `panel.html`, `launcher/index.html` | `?v=NNN` on every css/js sub-resource |
| `com.effectsfinder/panel.html` | `versionLine` fallback |
| `com.effectsfinder/jsx/ppro.jsx` | `version` in `$._EFF_` |

`scripts/build-zxp.ps1` has a default `$Version` — update it in the same pass.

## BOM

`scripts/*.ps1`, `hotkey/EffectsFinderShell.cs`, `com.effectsfinder/jsx/ppro.jsx`, and `com.effectsfinder/commands/*.jsx` must be UTF-8 with BOM (`EF BB BF`). PowerShell 5.1, csc, and ExtendScript read a BOM-less file as ANSI. Editing tools write without BOM — restore it after every edit.

## Conventions

- CEP / ExtendScript / shell rules: [AGENTS.md](AGENTS.md)
- Architecture: [ARCHITECTURE.md](ARCHITECTURE.md)
- Probed Premiere facts: [PREMIERE-API-NOTES.md](PREMIERE-API-NOTES.md)
- Current state for a new session: [HANDOFF.md](HANDOFF.md)

Commits are the history. Do not open a pull request against a rule this file does not state; propose the rule first.
