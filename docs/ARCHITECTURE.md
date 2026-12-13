# Architecture

EffectsFinder is three processes and one file mailbox. This file is the single source of truth for how the pieces fit. Version history lives in [CHANGELOG.md](../CHANGELOG.md); coding rules live in [AGENTS.md](AGENTS.md).

## Processes

```
┌──────────────────────────────────────────────────────────────┐
│ Adobe Premiere Pro                                           │
│                                                              │
│  ┌─────────────────────┐     ┌─────────────────────────────┐ │
│  │ CEP launcher        │     │ ExtendScript host           │ │
│  │ launcher/index.html │     │ jsx/ppro.jsx  ($._EFF_)     │ │
│  │ 1×1, invisible      │────▶│ QE DOM, prefs, commands     │ │
│  │ spawns the shell    │     │ loaded via <ScriptPath>     │ │
│  └─────────┬───────────┘     └─────────────▲───────────────┘ │
│            │ cep.process.createProcess    │ evalScript      │
└────────────┼──────────────────────────────┼─────────────────┘
             ▼                              │
┌──────────────────────────────────────────────────────────────┐
│ EffectsFinderShell.exe (native, out of process)              │
│ C#/WinForms/WebView2, borderless TopMost                     │
│  ├─ WH_KEYBOARD_LL hook (Ctrl+Space / Alt+Space)             │
│  ├─ loads index.html?shell=1&v=<AppVersion>                  │
│  └─ page calls $._EFF_.* through the file mailbox            │
└──────────────────────────────────────────────────────────────┘
```

The shell is not a child of CEP in the plugin sense. The launcher starts it so the user does not have to. The search window outlives a panel reload and dies with the shell process.

## File mailbox

Every call from a web page into Premiere crosses the mailbox in `%APPDATA%\EffectsFinder\bridge\`:

```
page (index.html / panel.html)
  └─ EFBridge.hostCall(name, args)
       ├─ shell mode: postMessage to EffectsFinderShell.exe
       │    └─ shell writes bridge/req-<id>.json
       └─ CEP mode: __adobe_cep__.evalScript (direct, no mailbox)
            (panel prefs calls in CEP go this way)

launcher.js  (inside Premiere)
  └─ req pickup: fs.watch events (Node, CEP 12 flags --enable-nodejs/--mixed-context),
     plus a 1 s safety scan for lost events; without Node — the classic 50 ms pump
  └─ reads req-<id>.json → cep.evalScript → ppro.jsx
  └─ writes res-<id>.json  (tmp + rename)
  └─ heartbeat + stale sweep + spawn retry every 5 s (maintenance timer)
  └─ shell death: cep.process.onquit → instant respawn (without it a shell that
     ran once and exited was never relaunched this session)

shell reads res-<id>.json → resolves the pending promise
```

Properties of this seam:

- Requests are deleted before execution. A crashed eval cannot replay.
- Writes are atomic: `*.tmp` then rename. A reader never sees a torn file.
- The launcher sweeps stale `req-*`/`res-*` at startup and on an age gate (~10 min).
- Reply envelope: `{id, result, ok[, error]}`. `ok:false` flags the CEP `EvalScript error` sentinel.
- Heartbeat: `launcher-alive.txt`, must be ≤ 5 min old before an MCP client dispatches.
- Shell eval timeout: 200 s (a cold QE enumeration takes ~60 s; the shell mailbox ceiling is 180 s).

`tools/mcp-server.js` speaks JSON-RPC over stdio to the same mailbox. Tools: `ef_state`, `ef_effects`, `ef_run_command`, `ef_probe`. Mutating tools take `operationId` (idempotency replay, LRU cap 256) and `expectSequence` (active-sequence guard).

## Host script (`jsx/ppro.jsx`)

Global `$._EFF_`. ExtendScript ES3, no built-in JSON — a hand-written serializer. Public surface:

| Method | Side | What it does |
|---|---|---|
| `listKind(kind)` | read | One of `vfx`/`afx`/`vtr`/`atr` from QE; refuses to cache an empty enumeration |
| `getDatabase()` | read | All four kinds, per-kind cache |
| `apply(kind, name)` | mutate | Effect or transition onto the selection / playhead cut |
| `loadPrefs` / `patchPrefs` | rw | `prefs.json`; patch is read-merge-write inside one eval |
| `getHotkeyText(slot)` / `saveHotkeyText(text, slot)` | rw | `hotkey.txt` / `hotkey2.txt` |
| `listCommands()` | read | Built-in + user `.jsx` filenames, no contents |
| `runCommand(name)` | mutate | Read user-then-builtin, strip BOM, eval in `(function(){…})()` |
| `diagnostics` | read | Version, QE reflect methods |

### Effect cache

QE enumeration can take tens of seconds. Cache is per kind:

- `db-vfx.json`, `db-afx.json`, `db-vtr.json`, `db-atr.json`
- stamp `db-app-<kind>.txt` = Premiere version, written only after the kind file
- stale cache is returned with `stale: true`; the page rebuilds in the background and shows the old list
- `resetCache` deletes all eight files plus the legacy shared `db-app.txt`

An empty QE list is never stamped as fresh (a `getVideoTransitionList()` that returns `[]` on some hosts would otherwise wipe the kind).

### Apply

1. Selected clips: `trackItem.isSelected()`, video and audio separately.
2. Matching QE item by `start.ticks`, half-frame tolerance (`EF_frameSeconds(seq) / 2`). QE track items include gaps — never a raw index.
3. `addVideoEffect` / `addAudioEffect` / `addTransition`. Unknown name → object without a name; unchecked, Premiere silently applies Cross Dissolve.
4. Transitions with a selection: every cut the selection touches (`EF_cutsFromSelection`). N adjacent clips → N+1 cuts. No selection: the cut under the playhead on targeted tracks.
5. Duration from Premiere preferences, cached per session (`EF_prefsDurCache`).
6. Verify by component / transition counts, bounded poll (~1.2 s). Presence, not rendered output.
7. Locked tracks are skipped. Failure keeps the window open.

### Commands

`listCommands` reads `com.effectsfinder/commands/*.jsx` and `%APPDATA%\EffectsFinder\commands\*.jsx`. User file with the same name overrides the built-in; no duplicates in the list. `File.name` is a URI tail — spaces arrive as `%20`, decoded with `File.decode()`.

`runCommand` never writes into the extension folder. The reply contract is `{ok, message}`; the UI never renders it (success closes the window, failure leaves it open).

## Search window (`index.html` + `js/`)

| File | Role |
|---|---|
| `js/search.js` | Pure engine: literal + initials, layout correction, grouping, hidden RAW pseudo-effect filter. Node-tested. |
| `js/commands.js` | Command-query detection (`` ` `` / `ё`), `all` show-all. Node-tested. |
| `js/modes.js` | Mode state machine: `search`/`fav`/`recent`/`cmd`/`cmdFav`/`cmdRecent`. Pure tables. Node-tested. |
| `js/main.js` | Rendering, favorites, recents, sizing, host wiring. DOM-bound. |
| `js/bridge.js` | `EFBridge`: transport, 200 s shell timeout, mock hook. Both pages load it. |
| `js/strings.js` | English-only UI strings. `t(key, params)`. |

`state.mode` is a single string. `setMode()` is the only writer. Invalid flag combinations are structurally impossible.

Item ids embed `\u0001` as the kind/name separator (`vfx\u0001Warp Stabilizer`). `EF_escapeJson` emits control characters as `\uXXXX`; squashing them to spaces breaks favorites on reload.

## Panel (`panel.html`)

Dockable settings. Owns scale, position, search mode, both hotkeys. Writes prefs only through `patchPrefs` (own keys). The window merges only `favs`/`recents`. A failed `loadPrefs` is refused, never overwritten.

Hotkey capture writes `hotkey.txt` / `hotkey2.txt` (`модификаторы,VK,подпись`). Applied after a Premiere restart.

Every clickable control carries a native `title` tooltip (`tip*` strings). Confirmations and host errors go to the notice strip (`#notice`) pinned to the frame's bottom edge above the footer: 3 s auto-hide, as in DocsViewer / NotesMaker. A setting whose `patchPrefs` failed is put back to its saved value.

## Shell (`hotkey/EffectsFinderShell.cs`)

- `WH_KEYBOARD_LL`, pid cache refreshed on a 2 s timer — `Process.GetProcessesByName` never runs inside the hook.
- Combo active only when Premiere or the search window is foreground. Other keys pass through. No key log.
- Show at cursor / center / custom. `suppressDeactivateUntil` = 700 ms against WebView2 warm-up self-close; a physically held mouse button still closes.
- `pendingShow`: a hotkey press before WebView2 is ready is shown on `NavigationCompleted` (15 s cap).
- Every press of either hotkey re-invokes the window (fresh session, refocus). The other hotkey switches mode.
- Autorepeat flag releases on any keyup of the combo key.
- `HideWindow` returns focus to the previous foreground window.
- Failures go to `shell.log`. No MessageBox.

## State on disk

Nothing is written into the extension folder at runtime. Premiere 26.x verifies the ZXP signature at every start; a write inside breaks it.

`%APPDATA%\EffectsFinder\`:

| Path | Owner |
|---|---|
| `prefs.json` | panel (settings) + window (`favs`/`recents`) + commands (`cmdFavs`/`cmdRecents`) |
| `hotkey.txt`, `hotkey2.txt` | panel capture |
| `hotkey-active.txt`, `hotkey2-active.txt` | shell |
| `shell.json`, `shell.log` | shell |
| `db-*.json`, `db-app-*.txt` | host cache |
| `bridge/` | mailbox |
| `commands/` | user commands (installer target) |
| `commands-backup/<date>/` | commands installer |
| `WebView2/` | browser profile |

`prefs.json` keys: `favs`, `recents`, `cmdFavs`, `cmdRecents`, `scale`, `position`, `searchStrict`. Stale `lang`/`commands` keys from older builds are ignored, not migrated.

## Versioning and cache-busters

Version lives in `EffectsFinderShell.cs` (`AppVersion`), `CSXS/manifest.xml` (`ExtensionBundleVersion`, both `Version` attributes, both `MainPath ?v=NNN`), `panel.html` (`CURRENT_VERSION`, footer-tag tooltip), `ppro.jsx` (`version`), `package.json`, the `README.md` version badge. Sub-resources in `index.html`, `panel.html`, `launcher/index.html` carry `?v=NNN` on every css/js URL.

`NNN` is the version without dots (`0.8.7` → `087`). A page change within the same version does not touch `?v=`; caches are cleared with Premiere closed instead.

## Testing seams

Pure modules (`search.js`, `commands.js`, `modes.js`) are DOM-free UMD globals and run in Node directly.

`ppro.jsx` and the command `.jsx` files are loaded into Node with Premiere stubs (`test-ppro-*.js`, `test-smart-bins.js`, …). `tools/mock-host.js` emulates the host for browser checks without Premiere. `tools/test-lib.js` is the shared harness, not a suite.

Live Premiere facts are probed through the mailbox (`ef_probe` or a hand-written `req-<id>.json`) and then pinned by a mock test. Third-party API knowledge that has not been probed on this machine stays marked `[needs live probe]` in [PREMIERE-API-NOTES.md](PREMIERE-API-NOTES.md).

## Constraints that shaped this design

- **QE DOM is the only apply path.** Official DOM cannot add effects. QE is undocumented; every recipe is probed on 26.2.2 before it is trusted.
- **ExtendScript is ES3.** Reserved words (`short`, `in`, `out`, `final`) are parse errors that `node --check` does not catch.
- **CEP pages cannot open links** with `window.open`. Use `cep.util.openURLInDefaultBrowser`.
- **CEF sleeps in the background** without `--disable-background-timer-throttling` and siblings in the launcher manifest; timers degrade to ~1/s. `fs.watch` events (Node in CEP 12) are immune, which is why req pickup became event-driven with the 50 ms pump kept only as fallback.
- **`project.createNewSequence` opens a modal** on 26.2.2 and blocks `evalScript`. Commands avoid it.
- **UXP is not a drop-in replacement.** No QE DOM there. CEP retirement: Marketplace submissions stop Dec 2027, disabled by default Dec 2028, removed from apps starting Dec 2029. ExtendScript is not affected.
