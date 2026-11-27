# EffectsFinder

A Premiere Pro panel and native shell for searching and applying effects and transitions from a popup bar. Windows.

Press `Ctrl+Space` in Premiere: a 300×45 search field appears at the cursor, styled after the native Premiere search. Type, press `Enter`, the effect or transition lands on every selected clip. Favorites, recents, and settings live in a dockable panel (`Window → Extensions → Effects Finder`).

A second mode runs **commands** — project-panel and timeline scripts (Smart Bins, Smart Nest, Close Gaps, and others). Open it with `Alt+Space`, the lead icon, or `` ` ``.

Current version: **0.8.7**.

## How it works

```
Ctrl+Space (Premiere or the search window must be active)
   └─ EffectsFinderShell.exe   WH_KEYBOARD_LL hook, borderless WebView2 window
        ├─ index.html          search UI
        └─ $._EFF_.apply(...)  file mailbox → CEP launcher → ExtendScript
                                  └─ QE DOM: addVideoEffect / addTransition
```

The effect list is never hardcoded. It is read from the installed Premiere through QE DOM, so names match the locale and include third-party effects.

## Install

Windows, user location (no admin):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

Restart Premiere, press `Ctrl+Space`. The script enables `PlayerDebugMode` in `HKCU\Software\Adobe\CSXS.9..14` — required for unsigned CEP extensions. `uninstall.ps1` leaves that setting in place.

A signed ZXP is also built by `scripts/build-zxp.ps1`. Drag it into ZXPInstaller, or unzip it into `%APPDATA%\Adobe\CEP\extensions\com.effectsfinder`.

On Premiere 26.x a signed ZXP is verified at every start. Runtime state therefore lives in `%APPDATA%\EffectsFinder`, never inside the extension folder.

## Requirements

- Premiere Pro 2020 (14.0) – 2026 (26.x)
- Windows. macOS runs the CEP panel only; the frameless search window is Windows-only.
- Microsoft Edge WebView2 Runtime (built into Windows 11; free download on remaining Windows 10 systems). Without it, only the dockable panel works.

## Use

| Input | Action |
|---|---|
| `Ctrl+Space` | Show the search bar at the cursor |
| `Alt+Space` | Show the search bar in command mode (configurable) |
| `Enter` | Apply to all selected clips; transitions go to every cut the selection touches |
| `↑` / `↓` | Move through results |
| `Esc` | Clear the query; then close recents/favorites; then close the window |
| Double-click the empty field | Show last 3 items |
| Click outside | Close |

Quick search is a panel toggle. On: literal substring plus word initials (`ws` → Warp Stabilizer). Off: literal substring only. Case-insensitive in both. Wrong-layout input is corrected both ways (`цфкз` → `warp`).

Results are grouped: Video effects → Video transitions → Audio effects → Audio transitions.

### Commands

| Command | What it does |
|---|---|
| Smart Bins | Sort project items into numbered category bins |
| Auto Bins | Same layout, classified by file extension |
| Smart Nest | Nest each selected clip into its own sequence |
| Unnest | Dissolve selected nests back onto the timeline |
| Remove Transitions | Remove transitions touching the selection |
| Close Gaps | Close gaps between clips on selected tracks |
| Remove Effects | Strip injected effects; Opacity/Motion survive |

Details: [docs/COMMANDS.md](docs/COMMANDS.md). User commands: drop a `.jsx` into `%APPDATA%\EffectsFinder\commands\`.

### Panel settings

Hotkey, command hotkey, quick-search toggle, position (cursor / center / custom), scale 90–150 %, cache refresh, recents cleanup. State: `%APPDATA%\EffectsFinder\prefs.json`.

## Build and test

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-hotkey.ps1
node tools\test-search.js        # 16 suites total, 828 tests
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the full list, the BOM rule, and version locations.

## Documentation

| File | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Processes, mailbox, data flow, module map |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | Build, tests, conventions, version locations |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Version history |
| [docs/COMMANDS.md](docs/COMMANDS.md) | Built-in and user commands |
| [docs/HANDOFF.md](docs/HANDOFF.md) | Current state for the next agent |
| [docs/PREMIERE-API-NOTES.md](docs/PREMIERE-API-NOTES.md) | QE DOM / ExtendScript reference, probed facts |
| [docs/USER-COMMANDS.md](docs/USER-COMMANDS.md) | Writing and installing user commands (agent guide) |

## Compatibility and CEP

Adobe is moving Creative Cloud to UXP. Per the official plan ([Adobe Developer Blog, 2026-09-24](https://blog.developer.adobe.com/en/publish/2026/09/investing-in-the-future-of-creative-cloud-extensibility-uxp-comes-to-our-flagship-applications)): ExtendScript is not affected; Premiere stops accepting new CEP Marketplace submissions in December 2027; CEP is disabled by default in December 2028 and removed from the apps starting December 2029. CEP distributed outside the Marketplace is unaffected by the 2027 milestone. Existing extensions keep working until then.

QE DOM is undocumented by Adobe. Apply verification checks component and transition counts — presence in the chain, not the rendered picture.

## License

MIT — [LICENSE](LICENSE). Not affiliated with Adobe. Adobe, Premiere Pro, and Creative Cloud are trademarks of Adobe Inc. WebView2 SDK: Microsoft, BSD-3 (`com.effectsfinder/hotkey/webview2/LICENSE.txt`).

Runtime data stays in `%APPDATA%\EffectsFinder`. No network requests. The hotkey is a `WH_KEYBOARD_LL` hook filtered to Premiere and the search window; no key log is written.
