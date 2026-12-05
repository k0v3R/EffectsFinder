<div align="center">

<img src="docs/img/banner.png" alt="EffectsFinder — native search bar for Adobe Premiere Pro" width="100%">

# EffectsFinder

**A native search bar for Adobe Premiere Pro effects, transitions and commands.**

Press `Ctrl+Space` in Premiere, type, press `Enter` — the effect lands on every selected clip.

[![License: MIT](https://img.shields.io/badge/license-MIT-3fb950.svg)](LICENSE)
[![CI](https://github.com/k0v3R/EffectsFinder/actions/workflows/tests.yml/badge.svg)](https://github.com/k0v3R/EffectsFinder/actions/workflows/tests.yml)
[![Platform](https://img.shields.io/badge/platform-Windows-0078d6.svg?logo=windows&logoColor=white)](#requirements)
[![Premiere Pro](https://img.shields.io/badge/Premiere%20Pro-14.0%E2%80%9326.x-2d32aa.svg)](#requirements)
[![Version](https://img.shields.io/badge/version-0.8.8-005cc8.svg)](CHANGELOG.md)

[Features](#features) · [Install](#install) · [Use](#use) · [Commands](#commands) · [How it works](#how-it-works) · [Troubleshooting](#troubleshooting) · [Contributing](#contributing) · [Legal](#legal-and-privacy)

</div>

---

The list is never hardcoded. It is read from the installed Premiere through QE DOM, so names match the locale and include third-party effects. Wrong-layout input is corrected both ways (`цфкз` → Warp Stabilizer). A second mode runs timeline and project-panel **commands**.

| Search | Commands |
|---|---|
| ![Search results for “blur”](docs/img/search-blur.png) | ![Command mode](docs/img/command-mode.png) |
| Literal + word initials (`ws` → Warp Stabilizer) | Smart Bins, Smart Nest, Close Gaps and more |

| Layout correction | Favorites |
|---|---|
| ![Russian layout цфкз finds Warp Stabilizer](docs/img/search-layout.png) | ![Favorites](docs/img/favorites.png) |
| Physical-key mapping, both directions | Starred items, own recents |

## Features

- **Popup search at the cursor** — a 300×45 field styled after the native Premiere search, not a docked panel you have to look at.
- **Apply to the selection** — every selected clip; transitions go to every cut the selection touches (N adjacent clips → N+1 cuts).
- **Quick search** — literal substring plus word initials; **strict** mode is literal only. Case-insensitive.
- **Layout correction** — ЙЦУКЕН ↔ QWERTY by physical key, so `цфкз` finds Warp Stabilizer on a Russian layout.
- **Grouped results** — Video effects → Video transitions → Audio effects → Audio transitions.
- **Favorites and recents** — separate lists for effects and commands.
- **Command mode** — `` ` `` / `Alt+Space` / the lead icon. Built-in project and timeline scripts, plus user `.jsx` files.
- **Dockable settings panel** — hotkeys, scale 90–150 %, position, cache refresh. `Window → Extensions → Effects Finder`.
- **No network, no telemetry.** Runtime state lives in `%APPDATA%\EffectsFinder`.

## Install

Windows, user location, no admin.

Download the signed ZXP from the [latest release](https://github.com/k0v3R/EffectsFinder/releases/latest) and either

- drag it into [ZXPInstaller](https://zxpinstaller.com), or
- unzip it into `%APPDATA%\Adobe\CEP\extensions\com.effectsfinder`.

Restart Premiere and press `Ctrl+Space`. Updating is the same step with the new ZXP.

### Uninstall

From a checkout of this repository:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1          # remove the extension, keep your data
powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1 -Purge   # also remove %APPDATA%\EffectsFinder
```

Both stop the running search window first. Without a checkout, delete the extension folder `%APPDATA%\Adobe\CEP\extensions\com.effectsfinder` (and `%APPDATA%\EffectsFinder` for the data). `PlayerDebugMode` is left enabled — the setting is shared by other unsigned extensions. Restart Premiere afterwards.

### Requirements

- Premiere Pro 2020 (14.0) – 2026 (26.x)
- Windows. macOS runs the CEP panel only; the frameless search window is Windows-only.
- Microsoft Edge WebView2 Runtime — built into Windows 11; a free download on remaining Windows 10 systems. Without it, only the dockable panel works.

## Use

| Input | Action |
|---|---|
| `Ctrl+Space` | Show the search bar at the cursor |
| `Alt+Space` | Show the search bar in command mode (configurable) |
| `Enter` | Apply to all selected clips |
| `↑` / `↓` | Move through results |
| `Esc` | Clear the query; then close recents/favorites; then close the window |
| Double-click the empty field | Show last 3 items |
| Click outside | Close |

Success closes the window. Failure leaves it open. There are no status plates and no tray icon.

## Commands

| Command | What it does |
|---|---|
| **Smart Bins** | Sort project items into numbered category bins |
| **Auto Bins** | Same layout, classified by file extension |
| **Smart Nest** | Nest each selected clip into its own sequence |
| **Unnest** | Dissolve selected nests back onto the timeline |
| **Remove Transitions** | Remove transitions touching the selection |
| **Close Gaps** | Close gaps between clips on selected tracks |
| **Remove Effects** | Strip injected effects; Opacity/Motion survive |

Details: [docs/COMMANDS.md](docs/COMMANDS.md). User commands: drop a `.jsx` into `%APPDATA%\EffectsFinder\commands\`.

### Panel settings

![Settings panel](docs/img/panel.png)

Hotkey, command hotkey, quick-search toggle, position (cursor / center / custom), scale 90–150 %, cache refresh, recents cleanup. State: `%APPDATA%\EffectsFinder\prefs.json`.

## How it works

```
Ctrl+Space (Premiere or the search window must be active)
   └─ EffectsFinderShell.exe   WH_KEYBOARD_LL hook, borderless WebView2 window
        ├─ index.html          search UI
        └─ $._EFF_.apply(...)  file mailbox → CEP launcher → ExtendScript
                                  └─ QE DOM: addVideoEffect / addTransition
```

The shell is a separate native process. The CEP launcher starts it so the user does not have to. Every call from a web page into Premiere crosses a file mailbox in `%APPDATA%\EffectsFinder\bridge\` — atomic writes, no replay of a crashed eval.

Full map of processes, the mailbox, the apply chain and state files: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| The search window never appears | WebView2 Runtime missing → only the dockable panel works; install the runtime. For a source install, re-run `install.ps1` (it sets `PlayerDebugMode`). The shell writes `%APPDATA%\EffectsFinder\shell.log`. |
| The first search takes tens of seconds | QE enumerates every effect once per kind; the result is cached and every next search is instant. |
| A newly installed effect is not found | The cache survives a Premiere restart — refresh it in the panel (Window → Extensions → Effects Finder). |
| The hotkey does not fire in Premiere | `Ctrl+Space` may be grabbed by other software. Change the hotkey in the panel. |
| Odd behavior after an update | Stop `EffectsFinderShell.exe`, re-install, do one full Premiere restart — details in [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md). |

## Build from source

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-hotkey.ps1   # native shell (after any EffectsFinderShell.cs change)
npm test                                                            # all test suites
powershell -ExecutionPolicy Bypass -File scripts\install.ps1        # copy the tree into the CEP extensions folder
```

One full Premiere restart loads the new build; the CEP launcher starts the shell automatically.

The install script enables `PlayerDebugMode` in `HKCU\Software\Adobe\CSXS.9..14` — required for unsigned CEP extensions. A signed ZXP is built by `scripts\build-zxp.ps1` (self-signed certificate — fine for local use and GitHub Releases, not for Adobe Marketplace). On Premiere 26.x a signed ZXP is verified at every start; runtime state therefore never lives inside the extension folder.

Prerequisites, the per-suite test list, BOM rule and conventions: [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md).

## Documentation

| File | Contents |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | Version history |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Processes, mailbox, data flow, module map |
| [docs/COMMANDS.md](docs/COMMANDS.md) | Built-in and user commands in detail |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | Build, tests, conventions, version locations |
| [docs/AGENTS.md](docs/AGENTS.md) | Hard rules for coding agents |
| [docs/HANDOFF.md](docs/HANDOFF.md) | Current state for the next contributor / agent |
| [docs/PREMIERE-API-NOTES.md](docs/PREMIERE-API-NOTES.md) | QE DOM / ExtendScript reference, probed facts |
| [docs/USER-COMMANDS.md](docs/USER-COMMANDS.md) | Writing and installing user commands |
| [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | WebView2 SDK and other third-party licenses |

## Contributing

Bug reports and ideas go to [Issues](https://github.com/k0v3R/EffectsFinder/issues) — templates are provided there. Security reports: [SECURITY.md](.github/SECURITY.md) (private disclosure). Code: [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md). By participating you agree to the [Code of Conduct](.github/CODE_OF_CONDUCT.md).

## Legal and privacy

**Not affiliated with Adobe.** Adobe, Premiere Pro and Creative Cloud are trademarks of Adobe Inc. This is an independent CEP extension. QE DOM is undocumented by Adobe; apply verification checks component and transition counts — presence in the chain, not the rendered picture.

**No network requests.** The extension and the native shell do not phone home. Build scripts download the WebView2 SDK from NuGet and ZXPSignCmd from Adobe’s GitHub at build time only.

**Keyboard hook.** The hotkey is a `WH_KEYBOARD_LL` hook filtered to Premiere and the search window. No key log is written. Other keys pass through.

**Runtime data** stays in `%APPDATA%\EffectsFinder`. Nothing is written into the extension folder at runtime (Premiere 26.x verifies the ZXP signature at every start).

**UXP.** Adobe is moving Creative Cloud to UXP. Per the official plan ([Adobe Developer Blog, 2026-09-24](https://blog.developer.adobe.com/en/publish/2026/09/investing-in-the-future-of-creative-cloud-extensibility-uxp-comes-to-our-flagship-applications)): ExtendScript is not affected; Premiere stops accepting new CEP Marketplace submissions in December 2027; CEP is disabled by default in December 2028 and removed from the apps starting December 2029. CEP distributed outside the Marketplace is unaffected by the 2027 milestone. Existing extensions keep working until then. QE DOM has no UXP equivalent.

## License

[MIT](LICENSE) © 2026 k0v3R. Third-party notices: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
