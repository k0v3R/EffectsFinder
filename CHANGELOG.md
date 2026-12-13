# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates are 2026. This project does not use SemVer; versions are user-assigned.

## [0.8.9] — 2026-12-13

Applied to `AppVersion`, manifest versions and `?v=089`, `ppro.jsx`, `panel.html`, the README version badge, `build-zxp.ps1`.

### Added

- `tools/check-es3.js`: static ES3/BOM check over `commands/*.jsx` (parse as a function body + ES5+ pattern greps); runs first in `tools/run-all.js`.
- `tools/test-remove-transitions.js`: the missing Remove Transitions mock suite (span verification, the `(false,false)` fallback, locked tracks) — every command now has one.
- Settings panel tooltips: every clickable control carries a native `title` tooltip — one short line, `tip*` keys in `js/strings.js`, the way DocsViewer and NotesMaker do it. Controls without visible text (the Quick Search switch, the footer icons) also get an `aria-label`.
- Settings panel: the cursor stays the arrow everywhere (no hand pointer on hover); row labels carry no tooltip.
- Settings panel notice strip (`#notice`): confirmations and errors are reported in a strip pinned to the frame's bottom edge, directly above the footer — the DocsViewer / Notes Maker twin (3 s auto-hide, dim for confirmations, error color otherwise, never moves the rows). It replaces the silent callbacks: a failed `loadPrefs`, `patchPrefs`, `saveHotkeyText` or `resetCache`, and a host that did not load, are now shown; a saved hotkey says that it applies after a Premiere restart.

### Removed

- `build-zxp.ps1`: the signing password is the script default again (`effectsfinder-2026`), as in DocsViewer and NotesMaker; the `EF_CERT_PASSWORD` indirection is gone.
- Contributor rule "No informational UI (hints, toasts, status plates) without an explicit ask" (`CODE_OF_CONDUCT.md`) and its echoes in the README, `HANDOFF.md` and a `main.js` comment — the settings panel now ships tooltips and a notice strip.

- Close Gaps command (and its mock suite) — removed from the repo, the installed extension, and the user folder. The external commands-pack exe still embeds it until its next rebuild.

### Changed

- Smart Bins: default nested-sequence names now also match the documented de/fr/es localizations; unverifiable strings (ja, the localized MGT inbox name) stay out deliberately. The dead `'pop'` SFX entry removed (shadowed by the music step).
- Unnest: instances are grouped by `getLinkedItems` membership (the old `nodeId|start|end` key merged same-span instances on different tracks and silently dropped one); the primary half's track is the selection's track; the counterpart half resolves through `parentTrackIndex`; the nest Sequence resolves through a one-time `nodeId` map. The report carries `counts.errors`; `ok` stays `true` on partial success (user decision).
- Settings panel footer: the `Effects Finder 0.8.8 - by k0v3R` line under the frame is replaced by DocsViewer's release widget — an icon tag button at the bottom-right (version in its tooltip) that opens a popover with the author's GitHub profile and the Releases page; Escape and outside clicks close it. The popover keeps DocsViewer's geometry — it floats 5 px above the frame border, which now plays the divider's role. The manifest-reading version fallback died with the line (`CURRENT_VERSION` replaces it, listed in Version locations).
- Settings panel footer: Refresh Effects and Clear Recent left the frame's bottom-right corner and became icon buttons (reload, trash) at the left of the footer; the release tag stays at the right.
- Settings panel: a Quick Search, scale or position change whose `patchPrefs` failed is put back to its saved value, so no control shows a state the search window will not read.

### Fixed

- Unnest (live-reported 2026-12-07): unnesting a video-only nest no longer deletes the original audio that stayed on its track after the video was nested away. Unnesting never overwrites anything foreign: when the instance has no half of a kind, the output lands on the lowest tracks free in the instance's range (locked skipped); nothing free — a track is added (it stays when it carries real output, and is removed again when it only hosted the auto half); only a failed add refuses the instance. The audio an A/V constituent brings is removed by following its link to the placed clip, and the counterpart scan requires a link back, so a same-name survivor is never taken for the instance's half.
- Remove Effects: `app.enableQE()` now runs before the QE availability check — a QE-cold session no longer fails with a false "QE DOM is unavailable".
- Remove Effects: per-track counters no longer count a QE-less track's whole clip list as skipped; selected-clip counting happens before the QE lookups; a locked-only selection is reported as locked.
- Unnest: the collateral track of the 4-arg `overwriteClip` is pre-flighted (lock + foreign overlap) — a video-only instance can no longer clobber a foreign clip on track 0; in/out reset after every placement of a shared projectItem; a partial-placement rollback also sweeps the auto-placed audio collateral.
- Smart Nest: the stripped nest must hold exactly the group's own copies before `overwriteClip` (a keep-match miss used to overwrite the source with a gutted nest); a scratch track that cannot be removed aborts the run (it would shift every later plan's track indices); the `addTracks` identification failure takes the added track back out; unset sequence in/out is detected by the `-400000` s sentinel — a genuine in-point of exactly 0 survives; the nest keep-match works in a half-frame window with a name check; a skipped QE empty-track surgery is a counted error, not silence.
- Remove Transitions: clip spans are verified against a pre-removal snapshot — a rippled `(false,false)` fallback fails the run honestly; selection on locked tracks is reported.

## [0.8.8] — 2026-12-05

Applied to `AppVersion`, manifest versions and `?v=088`, `ppro.jsx`, `panel.html`, `build-zxp.ps1`.

### Added

- GitHub packaging: screenshots of the real UI (`docs/img/`), social preview banner, `THIRD-PARTY-NOTICES.md`, issue templates, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `package.json` + `tools/run-all.js` (`npm test`), Actions workflow (tests + BOM check).
- Launcher: event-driven mailbox — Node.js `fs.watch` (manifest `--enable-nodejs`/`--mixed-context`, CEP 12) replaces the 50 ms poll; a 1 s safety scan catches lost events, a 5 s maintenance timer keeps heartbeat/sweep/spawn-retry going. Without Node the classic 50 ms pump runs unchanged.
- Launcher debug port 8089 in `.debug` (the panel keeps 8088).
- CONTRIBUTING: "CEP diagnostics" — CEP log levels and files, crash dumps, debug ports, known CEP 12 quirks, ZXPSignCmd KnownIssue2024, PProPanel as the reference Premiere sample.

### Changed

- Documentation restructured: English `README.md` at the root; architecture in `ARCHITECTURE.md`; agent rules in `AGENTS.md`; build and tests in `CONTRIBUTING.md`; version history here. `docs/HANDOFF.md` rewritten as a current-state briefing (no changelog sediment). `docs/COMMANDS.md` and the old Russian `docs/README.md` replaced.
- README redesigned for GitHub (badges, screenshots, legal/privacy section). WebView2 third-party notices moved out of the gitignored `com.effectsfinder/hotkey/webview2/` folder.
- Settings panel: the default browser context menu is disabled (CEP 12 cookbook recommendation; all fields are readonly).
- Settings panel: the bundle version is read via `cep.fs.readFile` of `CSXS/manifest.xml` (the sync XHR stays as the fallback and covers demo mode).

### Fixed

- Launcher: a shell that ran once and exited is now respawned instantly via `cep.process.onquit`; before, it stayed dead until the next Premiere restart.

## [0.8.7] — 2026-11-15

Version bump only, after the settings-panel restyle. Applied to `AppVersion`, manifest versions and `?v=087`, `ppro.jsx`, `panel.html`, `build-zxp.ps1`.

### Changed

- Panel restyled to the Premiere panel look: one bordered group, label-left / control-right rows, 24 px controls, 30 px rows, custom dark dropdowns instead of native `<select>`, Quick/Strict as a toggle switch.
- Panel hotkey-capture hint: "Enter Hotkey...".
- Author link points at `https://github.com/k0v3R`.

### Fixed

- `EffectsFinderShell.cs RecreateWebView`: zoom factor captured before `webView.Dispose()`.
- `js/main.js`: every `EFCommands.*` dereference guarded — a missing `commands.js` degrades to raw search instead of a TypeError on every keystroke.

## [0.8.6] — 2026-11-12

### Fixed

- Hotkey reliability, three bugs behind "activation not on the first press when alternating the two hotkeys":
  - pressing the other hotkey while the window is focused switches mode instead of hiding;
  - autorepeat flag releases on any keyup of the combo key;
  - `HideWindow` returns focus to Premiere.
- Same-hotkey second press re-invokes the window instead of hiding it.

## [0.8.5] — 2026-11-07 / 2026-11-12

### Added

- Command mode as a persistent toggle (lead icon or `` ` ``), not a query prefix. Empty query keeps the bar collapsed.
- Command favorites and recents, separate from effect lists (`cmdFavs` / `cmdRecents`).
- Second global hotkey, default `Alt+Space`, opens the window in command mode (`hotkey2.txt`).
- `all` in command mode lists every command (any case, any layout).
- Commands-pack installer `EffectsFinder-Commands.exe` (external since 2026-11-18): installs only the commands into `%APPDATA%\EffectsFinder\commands`, no plugin reinstall.

### Changed

- Mode flags replaced by a single `state.mode` string and pure tables in `js/modes.js`.
- Transport stack unified in `js/bridge.js`. Local `CSInterface.js` stub removed.
- UI English-only; language setting and Commands On/Off toggle removed (completed from 0.8.4).
- Smart Bins: no re-sorting inside the script's own bins (user rule, 2026-11-12). No legacy-name migrations.
- Smart Bins inbox rules: MotionBro, Smart Nest, Motion Graphics Template Media.

### Fixed

- Favorites/recents silently emptied since `ba92e88`: `EF_escapeJson` squashed `\u0001` (the id separator) to a space. Control chars now escape as `\uXXXX`; ids self-heal on read.
- Shell eval safety timeout 25 s → 200 s (a cold QE enumeration is ~60 s).
- Prefs merge moved host-side (`patchPrefs`): the window and the panel send only their own keys. A failed/corrupt `prefs.json` is refused, never overwritten.
- Mailbox writes atomic on all three writers (`mcp-server.js`, `launcher.js`, shell).
- Cache stamp per kind (`db-app-<kind>.txt`) instead of a shared `db-app.txt`.
- QE clip matcher half-frame instead of a fixed 20 ms (wrong clip on ≥50 fps timelines). Same fix in Remove Effects and Smart Nest.
- MOGRT detection via media-path `.aegraphic` (`isMGT` absent on 26.2.2).
- Smart Nest half-selection no longer deletes the unselected linked half.
- `listKind` refuses to cache an empty enumeration.
- MCP server: supported protocol versions, idempotency replay, `expectSequence` guard, 180 s `ef_effects` ceiling.

## [0.8.0 – 0.8.4]

### Added

- Transitions promoted from beta.
- Command mode: `.jsx` scripts from `com.effectsfinder/commands/` and `%APPDATA%\EffectsFinder\commands\`; built-in commands Smart Bins and Auto Bins.

### Changed

- Search rework: strict / quick, layout correction.
- Camera-RAW pseudo-effects hidden.
- Source comments in English.
- Multi-clip transition placement: every cut the selection touches (N adjacent clips → N+1 cuts).
- Transition apply: prefs-duration cache, bounded poll instead of `$.sleep(350)`, memoized QE track lookups.
- UI English-only: `js/i18n.js` → `js/strings.js`; shell dialogs English-only too (`ReadPrefsLanguage()` deleted); language setting removed.
- Command mode always on; the Commands On/Off toggle removed.

### Fixed

- Author link: `cep.util.openURLInDefaultBrowser` (the API lives on `window.cep.util`, not `window.cep`).
- Window `persistPrefs` no longer clobbers panel-owned keys.
- Window position setting no longer clobbered by a failed `loadPrefs` write.
