# EffectsFinder — handoff: the plugin (current state)

> **2026-11-21.** `tools/test-plugin-installer.js` moved out of the
> repository to the external tooling (`.zwork\scripts\`, alongside the
> installer sources it tests — external since 8caadc5). With no local exe
> the suite exited on its first `existsSync` check with zero assertions —
> a permanent expected-red in every run for no signal. Repo runs are now
> **16 suites, all green**; the suite runs manually against a freshly
> built `dist\EffectsFinder-Plugin.exe` (paths adjusted for the new home:
> repo root two levels up, harness from `../../tools/`, a clear FAIL
> message when started from the wrong directory). Docs counters synced
> (README status + file map, §5, §5.1). No code changes.

> **2026-11-20.** Docs-only accuracy pass (no code changes): §2.6 command-row
> text aligned with the 0.8.5 cmd favorites/recents (the "names only — no
> favorite star / never written to favorites" sentence was stale); §8 install
> notes re-pointed from 0.8.4/0.8.5 to 0.8.7; README test-suite count fixed
> (16 suites + harness, not "17"); Adobe CEP wording aligned with the
> 2026-09-24 blog (Marketplace submissions, not the app itself, stop in Dec
> 2027; CEP outside the Marketplace is unaffected by that milestone) with the
> source link; short legal/status section added to the README (no Adobe
> affiliation, local-only data, WebView2 BSD-3 + NOTICE).

> **2026-11-19.** Documentation pass (no code changes): CEP/UXP/ExtendScript
> wording aligned with Adobe's 2026-09-24 announcement (ExtendScript is not
> affected; Premiere CEP: new submissions Dec 2027, disabled by default
> Dec 2028, removed from the apps starting Dec 2029); test counts synced to
> the live run (828 green in 16 suites + `test-lib.js` harness);
> `?v=185` → `?v=087`; MIT `LICENSE` added; README now discloses
> `PlayerDebugMode`, the `WH_KEYBOARD_LL` hotkey and the `.debug` DevTools
> port; stale notes cleaned (shared `db-app.txt` stamp, "since 1.7.x",
> `build-zxp` default 0.8.5, Photoshop `node.exe` MCP example,
> `C:\Users\k0v3R` path, garbled 2026-11-16 (5) entry, duplicated installer
> icon paragraph).

> **2026-11-18 (6).** Install-path hardening, dead-code purge and a repo
> restructure (one commit, 2026-11-18; no version changes — `?v=087` stays,
> the sub-resource busters reuse the same token). **(1) install.ps1** stops
> `EffectsFinderShell`/`EffectsFinderHotkey` BEFORE both branches — the copy
> used to die on the locked shell exe halfway through, leaving a mixed
> old/new tree in the CEP extensions dir; the stale "language" setting hint
> is gone. **(2) Dead code purged:** Shell.cs loses the never-sent
> `type:'hotkey'` message branch (+ its `hotkeyResult` post), the orphaned
> `ApplyHotkey`/`ApplyHotkey2` (combos reach the shell only via
> hotkey.txt/hotkey2.txt now), the ignored `hello` post and the unused
> `using System.Drawing.Drawing2D`; ppro.jsx loses `$._EFF_.savePrefs`
> (a blind full-file write nothing ever called — both frontends write
> through `patchPrefs`; `loadPrefs` stays for readers/probes);
> tools/mock-host.js stops answering `/savePrefs/`. **(3) mcp-server**
> `initialize` answers a supported protocol version
> (`2024-11-05`/`2025-03-26`/`2025-06-18`) and falls back to the newest
> supported one on anything else — no blind echo of an unknown version;
> +1 test (57 total). **(4) Cache-busters `?v=087`** added to every css/js
> sub-resource in index.html / panel.html / launcher/index.html (only the
> page URLs were versioned before); §6 lists the locations. **(5) Repo
> restructure (user request):** `premiereproject/` and `promo/` moved out
> of the repo; `scripts/` keeps ONLY `install.ps1`, `uninstall.ps1`,
> `build-hotkey.ps1`, `build-zxp.ps1` — the installer sources
> (PluginInstaller/CommandsInstaller + manifests), their build scripts and
> `uninstall-complete.ps1` are NOT part of the repository anymore (used
> manually; docs scrubbed of their references — §4, §5, §5.1). The
> installer exes (`dist\EffectsFinder-Plugin.exe`,
> `dist\EffectsFinder-Commands.exe`) remain the external distribution
> artifacts; the CLI suite (`test-plugin-installer.js`) verified one when
> present — it moved to the external tooling on 2026-11-21 (see the top
> entry). Verified: 16/17 suites green at the time (plugin-installer = no
> exe, as expected), the plugin-installer source checked by a C#5 stub
> compile, shell rebuilt + `--selftest` green. AUDIT.md/AUDIT-COMMANDS.md
> deleted (user request, same day).

> **2026-11-16 (5).** Panel hotkey-capture hint renamed (committed as
> 30e1eab = tag v0.8.7; no version changes): `notePressKeys` in
> strings.js is "Enter Hotkey..." now (was "Press a key combination…"),
> rendered in both panel hotkey fields (`hotkeyField`/`hotkeyField2` via
> `t('notePressKeys')`, panel.html). Behavior untouched — capture, the
> modifier-less keep-capturing path and the pre-existing Escape reset are
> as before (Escape reset re-verified). test-strings.js green (the key
> stays in its used list). Supersedes the hint texts quoted in the
> 2026-11-15 entry and in (3) below.

> **2026-11-16 (4).** Favorites/recents regression fixed (committed as
> f90116c; no version changes; installed via uninstall.ps1 + install.ps1,
> sha256-verified — Premiere restart still needed for the jsx change).
> Since `ba92e88`
> (patchPrefs host-side merge) all four id lists (favs/recents × effects/
> commands) silently emptied: item ids embed `\u0001` (idOf) as the kind/name
> separator, but `EF_escapeJson` (ppro.jsx) squashed every code < 32 into a
> space, so each patchPrefs write turned "vfx\u0001Warp Stabilizer" into the
> never-matching "vfx Warp Stabilizer" (the live prefs.json held exactly
> that, with duplicates from repeated clicks; `savePrefs` was always safe —
> it writes the client JSON verbatim, only the reserializing merge broke
> it). Fix: EF_escapeJson escapes control chars as \uXXXX now, and ids are
> repaired on read — new `EFSearch.normalizeId` (search.js) restores the
> separator in legacy "kind Name" ids, `applyIdList` (main.js) normalizes +
> dedupes every list from every source (prefs.json and the localStorage
> mirror), and the next persistPrefs writes the healed ids back. Verified:
> 16/17 suites green (plugin-installer = known no-exe fail; test-ppro-prefs
> +4 — \u0001 survives the patchPrefs round-trip; test-search +6 —
> normalizeId cases), mock-browser E2E with the exact corrupted live data
> seeded: all four lists self-heal (4 dupes → one "Warp Stabilizer" etc.),
> a fresh star persists across reload as "vfx\u0001Sharpen".

> **2026-11-16 (3).** "No text anywhere" sweep (committed as f90116c). The
> user restated §7.9 as absolute after seeing the browser demo: the
> demo-mode status plate ("✓ … applied…") is gone COMPLETELY, not just
> suppressed in shell mode.
> Removed: `#status` (index.html), the `.status` CSS (+ the now-unused
> `--ok`/`--busy`/`--demo` vars; `--err` stays — panel's hotkey-field border),
> `setStatus()` and all 10 call sites in main.js (apply/busy/error/favorites/
> loading/diag — the flows themselves are unchanged, only the text output is
> gone), and 30 strings.js keys (18 status ones incl. `yes`/`no`/`favAdded`/
> `favRemoved`, plus 12 already-dead: nine `note*`, `searchMode`, `searchQuick`,
> `searchStrict`). `?diag` stays as a hidden hook but is silent now — one line
> into shell.log via EFBridge.log. BOTH MessageBox popups removed from
> EffectsFinderShell.cs (fatal startup catch; WebView2-runtime-missing catch) —
> shell.log only, per the rule. NOT touched (explicitly left as is): in-field
> texts (search placeholders, "Use Ctrl, Alt, Shift or Win." in the panel
> hotkey fields — the approved replacement for notifications; the press-keys
> hint was still "Press a key combination…" at sweep time, renamed to
> "Enter Hotkey..." later the same day — see (5)), list empty states
> ("Nothing found" etc. — list content, not messages), installer GUIs
> (separate approved design), `document.title`, log files, ppro.jsx `EF_err`
> strings (returned data, never rendered).
> tools/test-strings.js updated (the param-substitution assert now uses
> `badResponse`; the favAdded/favRemoved/yes/no dynamic-used list is gone).
> Verified: suites 16/17 green (plugin-installer = known no-exe fail),
> shell rebuilt (build-hotkey.ps1) + `--selftest` green, mock-browser: apply/
> favorites/command-run/?diag produce ZERO visible text, no `#status` node.

> **2026-11-16 (2).** Audit §4 "мелочи" batch, 16 items (committed as
> f90116c; no version changes). Dead code removed:
> `EFBridge.resize()`/`setHotkey()`
> (bridge.js; the shell has no "resize" receiver anyway), the empty `'hello'`
> branch in main.js onMessage, the write-only `state.dbError` (with the
> `statusHostMissing` key — its only consumer), the unreachable
> non-shell/non-mock CEP branch in main.js (`state.mock = !state.shell` now;
> `evalHost` and the `setExtensionPersistent` eval deleted — panel.html's
> real CEP transport in bridge.js is untouched), the passthrough
> `applyStaticTexts()` (callers use `syncPlaceholder()` directly), unused
> `appName`/`notSetHotkey` strings. Command items are `{k:'cmd', n}` now:
> `desc`/`source` dropped from the protocol everywhere (main.js item build +
> mock, ppro.jsx `EF_collectCommands`/`listCommands`, mock-host,
> test-commands) — `EF_commandDesc` deleted and `listCommands` no longer
> reads any .jsx contents (≈126 KB of reads per call gone). main.js
> `applyDb`/`applyPartial` merged into one `applyItems(rawItems)`; the
> vestigial `atStart` argument removed on BOTH sides (`applyEntry()` +
> `apply(kind, name)`; Shift+Enter unchanged — the host always ignored it).
> ppro.jsx: `tagNum` hoisted out of the try block, the orphaned
> prefs-duration comment moved onto `EF_prefsTransitionFramesRead`, the two
> early `EF_applyTransitionAtCut` returns carry `durationMatched: null`.
> bridge.js `hostCall` escapes U+2028/U+2029 after JSON.stringify (the ES3
> parser rejects them inside string literals). Shell.cs:
> `Process.GetProcessesByName` is OUT of the LL keyboard hook — a 2 s
> `pidTimer` + `RefreshPremierePids()` (initial refresh at startup;
> `CheckAlive` reuses it) keep the pid set ready, the hook only reads it
> (LowLevelHooksTimeout risk gone; the undisposed CheckAlive enumeration
> replaced), and both probe regions are freed with `DeleteObject` (new
> externs in Program and ShellForm). mcp-server.js: the machine-specific
> node path in the header is generic now. NEW `tools/test-lib.js` — shared
> ok/eq/TPS/ticksOfSec/TimeObj/mkCollection/finish; all 17 suites converted
> off their copy-pasted harness (specialized mocks stay per-suite;
> mkCollection getters are configurable so MockSeq can refine numTracks).
> Verified 2026-11-16: node --check clean on all changed JS; 16/17 suites
> green (plugin-installer = known no-exe fail); PowerShell parse + regex /
> cast / GetFolderPath spot checks pass; `build-hotkey.ps1` rebuilt the
> runtime exes (they embed this fix; installer exes untouched) and
> `--selftest` is green (visible/webviewReady/loaded True, the region probe
> logs no regionError); mock-browser smoke over HTTP: search, apply,
> `` ` ``+all command list, command run — zero uncaught errors. Not
> installed — `install.ps1` re-run on request.

> **2026-11-16.** Two review findings fixed (committed as f90116c; no
> version/manifest changes — `?v=087` stays per user decision). (1)
> `EffectsFinderShell.cs` `RecreateWebView`: the zoom factor is now captured
> BEFORE `webView.Dispose()`
> (reading it from the disposed control could throw, abort the gray-square
> recovery mid-way and leave the window with no WebView at all); the dead
> `webView != null` check removed (the field is ctor-assigned). (2)
> `com.effectsfinder/js/main.js`: every `EFCommands.*` dereference is now
> guarded with `window.EFCommands &&` — renderCommands rest/show-all
> (former :467/:473), the listCommands callback (:529→531) and the input
> paste-fallback (:1002→1004). The unguarded input-handler deref actually
> fired on EVERY keystroke in search mode, not just the backquote path —
> with commands.js not loaded the window now degrades to the raw query
> instead of TypeErrors. Verified 2026-11-16: 16/17 suites green
> (plugin-installer = known no-exe fail); shell rebuilt via
> `build-hotkey.ps1` (the exe in `com.effectsfinder\hotkey\` now embeds
> 0.8.7 + this fix; the installer exes are untouched) + `--selftest` green
> (visible/ready/loaded True); mock-browser pass with `window.EFCommands`
> deleted: search typing, synthetic backquote keydown → "Search
> commands…", Smart Bins renders — zero uncaught errors. Not installed —
> `install.ps1` re-run on request.

> **2026-11-15.** Version bump **0.8.6 → 0.8.7** (explicit user request)
> after the settings-panel restyle session. Applied to every §6 location:
> `CSXS/manifest.xml` (`ExtensionBundleVersion` + both extension `Version`
> attributes, and both `MainPath` cache-busters `?v=085` → `?v=087` — the
> new panel page loads without a manual cep_cache/WebView2 clear),
> `jsx/ppro.jsx` (`$._EFF_.version`), `panel.html` (`versionLine`
> fallback), `hotkey/EffectsFinderShell.cs` (`AppVersion` — source only,
> the exe picks it up on its next `build-hotkey.ps1` run),
> `scripts/build-zxp.ps1` (default `$Version`). README "Актуальная
> версия" → 0.8.7. The built shell exe still embeds 0.8.6 until rebuilt
> (`hotkey/EffectsFinderShell.exe`; the installer exes are maintained
> outside the repo). No zip
> backup (superseded by commits); tag `v0.8.7` on commit. Historical
> "(0.8.6)" mentions in comments/entries are dates of past fixes, left
> as is.

> **2026-11-15.** Settings panel layout polish (panel.html): group frame
> border `#0e0e0e`, corner radius 3px; controls
> (`.set-input`/`.set-select`/`.set-btn`) have
> an idle border `#303030`, hover `#4b4b4b` (`--border-light`) and a
> pressed border `#6a6a6e` (`:focus`/`.capturing`/`:active`/`.dd.open` —
> the hotkey-capture border is now gray, not the blue accent); all fixed
> at **24px** height (`line-height:22px` for button text); the Quick
> Search switch is 24×13 (knob 7px, travel to left 14px);
> `.set-row` fixed at 30px height (no padding) so spacing between
> settings is uniform; `.set-actions` is now one row
> (`justify-content:flex-end`) with Refresh effects and Clear recent
> side by side, pinned to the bottom-right corner of the group frame
> (`.set-group` is a flex column, actions `margin-top:auto`).
> Verified in mock mode: control heights 24, row gaps exactly 30,
> actions flush right/bottom inside the frame; footer text raised to
> 11.5px (same as the setting labels). Pressed states are strictly
> transient now: the pressed border (`#6a6a6e`) applies via
> `:active`/`:focus`/`.capturing` only — `.dd.open .set-select` no
> longer holds it, but `.set-select:active` was added so dropdown
> buttons still flash on click (release → hover/idle; the popup itself
> is the open indicator); clicking outside the hotkey fields
> cancels a running capture (`cancelCapture()` — border falls back to
> idle/hover, prompt value restored; a second field's click cancels the
> first field's capture), and all buttons `blur()` in their click
> handlers so no focus lingers after a click in CEF. All panel labels
> are Title Case (Command Hotkey, At Cursor, Refresh Effects, Clear
> Recent, Not Set — strings.js, panel-only keys).

> **2026-11-15.** Settings panel feedback round 2 (all in panel.html).
> **(1)** Native `<select>` replaced by custom Premiere-style dropdowns —
> CEF draws native popups with blue highlights and they cannot be styled:
> `#scaleDd`/`#posDd` (`.dd` wrapper + `#scaleBtn`/`#posBtn` toggle button
> + `#scaleList`/`#posList` popup, `.dd-item` rows). Popup = dark
> `#191919`, border, shadow, ✓ (`\2713`) on the selected row, **gray**
> hover/active highlight (`#333338`/`#3d3d40`) — no blue. Open is
> mutually exclusive, closes on item pick, outside click (`closest('.dd')`)
> and Escape (onKey, when not capturing a hotkey). Non-preset scale from
> prefs.json gets a fallback `.dd-item` so the button label is never
> blank. **(2)** All status notifications removed (`#setNote`, `.set-note`
> CSS, `setNote()` and every call): refresh/clear are silent, hotkey
> prompts live inside the field ("Press a key combination…"; a
> modifier-less key shows the hint in the field and keeps capturing;
> host-missing falls back to defaults silently). Those string keys remain
> in strings.js unused. (The prompt text itself became "Enter Hotkey..."
> on 2026-11-16 — see the (5) entry at the top.) **(3)** `.set-group` border darkened to
> `#2c2c2e` and got `flex:1` — the frame now fills the panel height with
> empty space below the buttons, like the mockup. Ids `scaleSelect`/
> `posSelect` no longer exist. `test-strings.js` green (44 used keys).
> Same-version page change — clear cep_cache/WebView2 after closing
> Premiere. No version bump.

> **2026-11-15.** Settings panel restyled to the Premiere panel look
> (user mockup): one bordered rounded group, rows are now label left /
> control right (`.set-block` → `.set-row`), controls share a uniform
> 120px right column. Quick/Strict segmented buttons replaced by a toggle
> switch (`#quickSearchToggle`, checked = Quick / `searchStrict=false`,
> accent blue when on) with a new string `settingsQuick` in strings.js;
> Scale and Position segmented buttons replaced by dark `appearance:none`
> selects (`#scaleSelect` value=`0.9|1|1.1|1.25|1.5`, `#posSelect`
> `data-pos` kept for localization — a non-preset scale from prefs.json
> gets a fallback option so the dropdown is never blank);
> `.linkbtn` → bordered `.set-btn`, stacked right-aligned; `#setNote`
> moved to the group bottom (still the single status line); version line
> separator `·` → `-` and pinned to the panel bottom (flex column body).
> JS: `syncSegButtons()` → `syncControls()`, seg click handlers →
> `change` handlers; ids `searchSeg/scaleSeg/posSeg` are gone. Prefs
> writes still go through `patchPrefs`, hotkey capture flow unchanged,
> `test-strings.js` green. Same-version page change: after Premiere is
> closed clear `%TEMP%\cep_cache\PPRO_26.2.2_com.effectsfinder.panel`
> (+ `.launcher`) and `%APPDATA%\EffectsFinder\WebView2` so the new page
> loads. No version bump.

> **2026-11-15.** The settings author link (`#authorLink` in panel.html) now
> opens **https://github.com/k0v3R** instead of `https://t.me/kOv3R`; the
> handler `openTelegram` is renamed to `openAuthorLink` (the
> `cep.util.openURLInDefaultBrowser` mechanism from the 2026-11-07 hotfix is
> untouched, `window.open` stays the last resort). docs/README.md (settings
> description) and the §1 author contact updated to the same URL.
> Same-version page change: `?v=` stays, and after Premiere is closed clear
> `%TEMP%\cep_cache\PPRO_26.2.2_com.effectsfinder.panel` (+ `.launcher`) and
> `%APPDATA%\EffectsFinder\WebView2` so the new page loads. No version bump.

> **2026-11-14.** Transport and prefs fixes (docs/AUDIT.md §2.2 — all five
> items). **(1) bridge.js safety timeout:** the shell-eval safety net fired
> at 25 s — shorter than a cold QE enumeration (~60 s) and the shell's own
> 180 s mailbox ceiling (§2.13) — so the late real result was dropped
> (`delete pending[id]`) and the caller got a synthetic
> "EvalScript error."; the first database load (4 sequential `listKind`)
> lost kinds 3–4 on a cold cache, and no `clearTimeout` left a dead 25 s
> timer per call. Now `SHELL_EVAL_TIMEOUT_MS = 200000` (ceiling + slack),
> stored per pending entry and cleared on delivery — the reply wins, the
> timeout never double-calls, and a lost eval still resolves
> (`test-bridge.js` pins all four facts). **(2) prefs merge moved
> host-side:** `$._EFF_.patchPrefs(patchJson)` in ppro.jsx does
> read→merge→write inside one evalScript — the panel (`savePrefsPatch`)
> and the window (`persistPrefs`) now send only their own keys, so the
> client-side load→merge→save race between the two transports is gone
> (the §2.7 "own keys only" fix narrowed what each side writes but could
> not close the lost-update window). The old `savePrefsPatch` merged into
> `{}` when `loadPrefs` failed and saved the patch over
> favs/recents/cmdFavs/cmdRecents — one transient host hiccup during a
> settings change wiped the favorites; now a failed/corrupt prefs.json is
> refused, never overwritten. The merged file is published via
> `prefs.json.tmp` + `File.rename` (the shell's native prefs read on show
> never sees a torn file), direct write stays as the rename-failure
> fallback; ES3 parsing uses the json2-guarded `EF_jsonParse` (ExtendScript
> predates JSON). `loadPrefs` remains for readers and probes
> (`test-ppro-prefs.js`, 23 checks); the blind full-file `savePrefs` was
> removed 2026-11-18 — nothing called it after patchPrefs took over. **(3) mailbox writes are atomic
> everywhere:** tools/mcp-server.js wrote `req-<id>.json` with a bare
> `writeFileSync` — the launcher's 50 ms pump could catch a half-flushed
> file, fail to parse and delete the request (silent loss presented as a
> 30–180 s timeout); it now writes `req-*.json.tmp` + `renameSync` and
> re-polls a torn res instead of failing at first sight. launcher.js
> `writeResult` used a bare `cep.fs.writeFile` — the shell's
> Exists→ReadAllText→Delete could read a torn res as null, delete it and
> hand the page an empty result; it now publishes `res-*.json.tmp` +
> rename (direct write as fallback), and a broken req JSON is logged
> before the drop (`test-launcher.js` and `test-mcp-server.js` extended
> with atomic-publish and torn-response checks). 16/17 suites green —
> `test-plugin-installer.js` fails only because
> dist\EffectsFinder-Plugin.exe is not built locally (rebuild the exe only
> on an explicit request). No version bump.

> **2026-11-14.** Both remaining §2.1 P0 bugs (docs/AUDIT.md, audit §6
> item 2; the command copies — docs/AUDIT-COMMANDS.md §2.2 — fixed in the
> same commit). **(1) Cache stamp → per-kind:** the shared `db-app.txt`
> stamp covered the four independent `db-<kind>.json` caches, so after a
> Premiere upgrade the first rebuilt kind re-stamped the shared file and
> the other three kinds served the previous version's lists as
> `cached:true` until a manual Refresh; the stamp was also written even
> when the kind-file write failed, pinning the old file as fresh. Now
> each kind carries its own `db-app-<kind>.txt` stamp (`EF_cacheStamp`
> takes `kind`), `listKind` writes it only after the kind file was
> written (`wroteKind` gate), `getDatabase` computes
> missing/stale per kind (a partially cached folder is stale, not
> missing) and `resetCache` deletes all 8 files + the legacy
> `db-app.txt`. `js/main.js` untouched — the stale-rebuild path becomes
> correct on its own. Warm-path startup is unchanged (1 stamp + 1 kind
> file per kind, QE not started); only the one-time post-upgrade rebuild
> now covers all four kinds (same work a manual Refresh does, in the
> background with the old list shown). **(2) QE clip matcher →
> half-frame:** `EF_qeClipAt`'s fixed `0.02` s literal matched a
> flash-frame neighbour on ≥50 fps timelines (a frame is shorter than
> 20 ms there) and applied the effect/transition to the previous clip;
> it now takes `tolSeconds` and every caller passes
> `EF_frameSeconds(seq) / 2` — the same window the cut detection
> already used (:518/:850/:1199). `EF_applyEffectsToClips` gains a `seq`
> param for that. Command copies: `Remove Effects.jsx` `RE_TICKS_EPS`
> (comment said "20 ms", the constant was actually 20 µs — 1000× off)
> is replaced by `reHalfFrameTicks` computed from the sequence via
> `EF_frameSeconds`/`EF_TICKS_PER_SECOND` (both visible to commands —
> same eval engine as `EF_selectedClips`); `Smart Nest.jsx`
> `SN_START_TOL = 0.02` (a real 20 ms — the cleanup at :385 could delete
> a same-named flash neighbour, the verify at :599 could fake success)
> is computed from the sequence after `snSeq` resolves.
> tools/mock-host.js mirrors the per-kind stamp layout;
> `test-ppro-listkind.js` pins the version-change and failed-write
> scenarios (39 checks), `test-remove-effects.js` and
> `test-smart-nest.js` pin 60 fps one-frame-apart neighbours (35/66
> checks). 14/15 suites green — `test-plugin-installer.js` fails only
> because dist\EffectsFinder-Plugin.exe predates the payload changes
> (rebuild the exe only on an explicit request). No version bump.

> **2026-11-13.** ppro.jsx apply-chain refactor (audit item 6,
> docs/AUDIT.md): the three duplications around `apply` collapse into
> shared helpers — `EF_resolveFx` (4-kind `getXXXByName` dispatch + the
> empty-name Cross-Dissolve quirk, was 3 copies), `EF_fxNameOf` (safe
> `fx.name` read, was 3 try/catch copies) and
> `EF_applyTransitionsToCuts` (the transition loop with its
> applied/failed/verified/durationMatched/firstReason bookkeeping, was
> duplicated between the selection mode and `EF_applyAtEdit`), plus one
> report builder `EF_applyReport` and one failure message
> `EF_transitionFailMsg` shared by both modes. `apply` shrinks from 158
> lines/~7 nesting levels to a ~60-line dispatcher; effects move to
> `EF_applyEffectsToClips`. **One behavior fix (the audit's asymmetry):**
> effects now verify with the same bounded polling as transitions
> (`EF_POLL_MS`/`EF_POLL_STEPS`, ≤ ~1.2 s per apply call, not per clip) —
> an asynchronously attaching effect is no longer falsely reported as
> "did not apply". JSON payloads and error strings are byte-identical to
> before (key order included), pinned by the new `tools/test-ppro-apply.js`
> (24 checks: dispatch/quirk errors, both transition modes, delayed/never
> attach, locked tracks, prefs duration matching);
> `tools/test-ppro-listkind.js` still green. No version bump.

> **2026-11-13.** Mode-state refactor (audit item 4, docs/AUDIT.md): the
> window's five mutually exclusive booleans (`favMode`/`recentMode`/
> `cmdMode`/`cmdFavMode`/`cmdRecentMode`) and the five hand-excluding
> `toggle*` functions are replaced by a single `state.mode` string — one of
> `search`/`fav`/`recent`/`cmd`/`cmdFav`/`cmdRecent` — so an invalid flag
> combination is structurally impossible. New `js/modes.js` (global
> `EFModes`, same UMD pattern as `EFCommands`, DOM-free) holds the pure
> transition tables: `nextFavToggle` (star), `nextRecentToggle` (dblclick),
> `nextCmdToggle` (lead icon / `` ` `` key / paste fallback), `parentOf`
> (the Esc ladder) and `isCmdFamily` (what the old `state.cmdMode` reads
> meant). `setMode()` in `main.js` is the single writer of `state.mode`
> (syncs + one render); `resetSession(cmd)` assigns the mode directly —
> still a single render. The eight inline "empty" list blocks collapse
> into `emptyHtml()`/`renderEmpty()` helpers. Behavior unchanged,
> including the `focusSearch()` asymmetry of the old toggles and
> Esc-clears-text-before-exiting-mode; verified by the new
> `tools/test-modes.js` (full 4×6 transition table — 63 checks) and a
> mock-mode browser pass (all six modes, the Esc ladder, the paste
> fallback, row-star favorites). No version bump.

> **2026-11-13.** Removed the local `js/CSInterface.js` stub (audit item 3,
> docs/AUDIT.md): it was a 43-line hand-written facade over
> `window.__adobe_cep__`, not the Adobe library the file map claimed
> ("third-party; do not edit"). `js/bridge.js` now calls
> `window.__adobe_cep__` directly (like the launcher always did): the CEP
> branch of `EFBridge.evalScript` checks `__adobe_cep__` itself instead of
> `typeof CSInterface`, and `ensureHostLoaded` uses the new `cepSystemPath()`
> helper — normalization identical to `sysPath()` in `launcher/index.html`
> (this also fixes the stub's missing Windows drive-letter fix, `/C:/…` →
> `C:/…`). Dead `getExtensionID`/`getHostEnvironment` go away with the file;
> script tags removed from `index.html` and `panel.html`. No behavior change
> in CEP or the shell.

> **2026-11-13.** Transport stack unified (audit item 2, docs/AUDIT.md):
> `t()`, `parseHostResult()`, `hostCall()`, `ensureHostLoaded()` now live
> **only in `js/bridge.js`** (`EFBridge`), which both pages already loaded —
> no new script tags. Each frontend keeps only its own demo mocks and
> registers them via `EFBridge.mockCall` + `EFBridge.mock` (the window mocks
> getDatabase/apply/listCommands/runCommand/diagnostics; the panel mocks
> loadPrefs/getHotkeyText); call sites use local aliases, so their text is
> unchanged. The panel now goes through EFBridge instead of calling
> CSInterface directly, so it also gets the 25 s no-reply safety net and the
> localized `badResponse` error (was a raw reply snippet — the drift the
> audit flagged). The 25 s timeout being shorter than long QE operations
> stays open (audit §2.2) — panel calls are cheap prefs ops, not affected.
> (Historical: the shell-eval safety net was raised to 200 s on 2026-11-14 —
> see the top entry; this paragraph describes the 2026-11-13 state.)

> **2026-11-13.** Hotkey behavior change in
> `hotkey/EffectsFinderShell.cs`: every press of either hotkey now
> **re-invokes** the window — the same-hotkey second press no longer hides
> it (`Toggle` just calls `ShowAtCursor(cmdMode)` in all cases; the
> `ContainsFocus`/`currentCmdMode` branch is gone and the now-unused
> `currentCmdMode` field is removed). A show over a visible window makes
> the page reset its session and refocus the search (`shown` handler in
> `main.js` calls `resetSession()`), so each press brings the window back
> fresh. Closing paths unchanged: Escape, an outside click
> (`OnDeactivate`). Pressing the OTHER hotkey still switches the
> search/command mode (the 0.8.6 fix kept — alternating the two hotkeys
> now simply re-invokes in the other mode).
> **Version 0.8.6 (2026-11-12).** Hotkey reliability fixes in
> `hotkey/EffectsFinderShell.cs` — three bugs behind "activation not on the
> first press when alternating the two hotkeys" (no hotkey conflict existed;
> both slots live in one LL hook): (1) pressing the OTHER hotkey while the
> window is visible and focused now switches the search/command mode instead
> of hiding the window (`currentCmdMode` in `Toggle`); (2) the autorepeat
> held flag is released on ANY keyup of the combo key regardless of the
> modifiers at release time (was stuck when Ctrl was released a moment
> before Space, and the next combo was swallowed); (3) `HideWindow()` gives
> the focus back to Premiere (`prevForeground`), so `HotkeyTargetMatches()`
> no longer drops a press fired immediately after hiding. The version string
> went to 0.8.6 everywhere, including the two stale `0.8.4` leftovers
> (`jsx/ppro.jsx` version and the `panel.html` versionLine fallback) noted
> in the 2026-11-10 entry below. Shell selftest green; the 0.8.6 zip built
> with the same 51-file set (§4).
> **Version 0.8.5 (working tree).** Split into two files on 2026-11-12: this
> one briefs the **plugin itself** — shell exe, CEP bundle, host script,
> search window, panel, bridge/MCP tooling; **docs/HANDOFF-COMMANDS.md**
> briefs the **command scripts** (`com.effectsfinder/commands/*.jsx`) and
> the commands-pack installer. The original single-file handoff's §
> numbering is preserved across both files — every § number lives in
> exactly one of them, so bare § references stay valid (§2.8–2.12 and
> §2.14–2.15 now point into HANDOFF-COMMANDS.md). No code changes in this
> pass. The 0.8.5 zip rebuilt in place on request the same day — **55
> files**, dist/ not backed up (§4).
> 2026-11-12: the **commands-pack installer** landed (§2.15,
> HANDOFF-COMMANDS.md); Smart Bins.jsx desc line trimmed (behavior
> unchanged, 189 tests green) and redeployed hot; dist/ not backed up (§4).
> 2026-11-11: change-audit vs `backups/EffectsFinder-0.8.5.zip` —
> all 51 backup-scope files byte-identical, no code or docs changes since the
> 2026-11-10 rebuild; all 12 test suites re-run green the same day; the zip
> rebuilt in place on request with the same 51-file set (§4). One stale test
> count fixed (remove-effects 26 → 32, §4/§5).
> 2026-11-10 (docs only): the documentation pass — `docs/README.md`
> cleaned (the changelog wall, the verification battery and the deep command
> descriptions removed) and split: **`docs/COMMANDS.md`** is new — a short
> Russian "what each command does" guide (behavior, not internals). No code
> changes; all 12 test suites re-run green the same day (search 69, commands
> 34, launcher 33, strings 5, smart-bins 189, auto-bins 73, smart-nest 63,
> close-gaps 34, remove-effects 32, unnest 62, mcp-server 52, ppro-listkind
> 20). HANDOFF §5 test counts fixed in the same pass (smart-nest 45 → 63,
> mcp-server 47 → 52; test-unnest and test-ppro-listkind were missing from
> the list). The 0.8.5 zip rebuilt the same day on request — **51 files**
> (§4). Known cosmetic leftovers in code, NOT fixed (both feed only
> diagnostics/fallback text): `jsx/ppro.jsx`
> `version: '0.8.4'` and the `panel.html` `versionLine` fallback `'0.8.4'`.
> 2026-11-09: the premiere-pro-mcp analyses (IsaiahDupree +
> leancoderkavy) — `docs/PREMIERE-API-NOTES.md` (distilled third-party API
> knowledge, probe-marked), launcher hardening (startup + periodic stale
> req/res sweep, additive `ok`/`error` reply envelope; tests 19 → 33), the
> zero-dependency MCP stdio server `tools/mcp-server.js` over the bridge
> mailbox (ef_state / ef_effects / ef_run_command / ef_probe; idempotency
> replay `operationId` + guard `expectSequence`; tests 47) — §2.13. A
> knowledge-base audit of the implementation fixed 3 findings the same day —
> the `listKind` empty-enumeration guard in `ppro.jsx` (+ the
> `tools/test-ppro-listkind.js` suite, 20 tests), the per-clip selection
> count in the MCP `ef_state` script, and the 180 s `ef_effects` ceiling.
> The command scripts and the installer of the same days are logged in
> HANDOFF-COMMANDS.md.
> 0.8.5 reworks the command-mode
> UX from a query prefix to a **persistent mode toggle** that behaves like the
> normal search: clicking the lead icon (magnifier ↔ a long backslash `\` icon,
> same stroke style) or the `` ` `` key toggles it; an **empty query keeps the
> bar collapsed** (no auto-list); the query filters commands; commands have
> their **own favorites and recents** (`state.cmdFavs`/`state.cmdRecents`,
> prefs.json keys `cmdFavs`/`cmdRecents`, localStorage `eff_cmdfavs`/
> `eff_cmdrecents`, id format `'cmd\u0001name'` so EFSearch accepts them as
> favorites/recents boosts). Command sub-modes mirror the effect ones: the
> star button in command mode = command favorites (`toggleCmdFavMode`, empty →
> `cmdFavoritesEmpty`), dblclick on the empty input = command recents
> (`toggleCmdRecentMode`, `renderCommands` resolves ids against
> `state.commandsList`), command rows have a ☆ (`toggleCmdFavAt`), a successful
> `runCommand` records `pushCmdRecent`, the panel "Clear recent" clears both
> recents lists. A **second global hotkey** (default `Alt+Space`,
> `hotkey2.txt` in `%APPDATA%\EffectsFinder`, shell constant
> `DefaultHotkey2Text`) opens the window directly in command mode: the low
> level hook matches both combos, `ShowAtCursor(bool cmdMode)` posts
> `{"type":"shown","cmd":true}`, the page's `shown` handler calls
> `toggleCmdMode(true)` after `resetSession()`; the panel got a second
> capture row (`#hotkeyField2`, `state.captureTarget` 0/1/2,
> `saveHotkeyText(text, slot)` / `getHotkeyText(slot)` in ppro.jsx write/read
> `hotkey2.txt`; both take effect after a Premiere restart). The hotkey
> capture box in the panel is compact now (auto width like the seg buttons).
> Pressing `` ` `` (the physical key — `ё` on a Russian layout) toggles the
> mode too and the character **never lands in the input** (keydown
> `e.code === 'Backquote'` intercepted + an input-event fallback strips
> `` ` ``/leading `ё` from pasted text). Command mode is a `state.cmdMode`
> flag, mutually exclusive with favMode/recentMode; Esc exits sub-modes →
> cmdMode → hides the window; `resetSession()` clears it on show/hide.
> Dragging by the lead icon still works: the native drag starts only after
> the cursor moves >4px while held, a still click toggles (§2.6). Prefix
> queries `` `… `` in the input are no longer possible, but
> `EFCommands.isCommandQuery/restOfQuery` stay (tests + paste fallback).
> **0.8.4 (2026-11-06)** makes the UI
> **English-only** and the command mode **always on**: `js/i18n.js` (EN/RU) →
> `js/strings.js` (EN, `EFStrings`), the panel Language row and the Commands
> On/Off toggle are gone, the shell dialogs are English-only
> (`ReadPrefsLanguage()` deleted), the pref keys `lang`/`commands` are no
> longer written (stale ones in existing `prefs.json` are ignored — no
> migration) (§2.7).
> 0.8.3 added the **command mode**:
> a query starting with `` ` `` (or `ё` — the same physical key on a Russian
> layout) searches **commands** instead of effects, a bare `` ` `` lists them
> all; commands are .jsx files (built-in `<ext>/commands/`, user
> `%APPDATA%\EffectsFinder\commands\` overriding by name). The built-in
> commands themselves (Smart Bins, Auto Bins, …) and their history:
> docs/HANDOFF-COMMANDS.md.
> 0.8.2 (2026-11-05) promoted the transition work from the beta with three
> fixes: new multi-clip placement semantics (§2.5), transition-apply
> performance, and the prefs-clobber guard that made the window position
> setting stick (§2.5).
> Language policy (user-set, updated 2026-11-06): the UI is **English-only**
> (§2.3); `README.md` is Russian.
> `docs/README.md` is the Russian user/dev documentation; this file
> (docs/HANDOFF.md) is the English briefing for the plugin; the command
> scripts have their own briefing in `docs/HANDOFF-COMMANDS.md`.

## 1. What the project is

**EffectsFinder** — a CEP extension + native shell for Adobe Premiere Pro (Windows):
a popup search bar for effects and transitions on `Ctrl+Space`, styled after the
native Premiere search. Applies an effect to all selected clips via QE DOM;
favorites and recents; settings live in a dockable CEP panel.

* Search window: 300×45 at the cursor, expands into a list grouped by kind
  (`Video effects` → `Video transitions` → `Audio effects` → `Audio transitions`).
* Dockable panel (`Window → Extensions → Effects Finder`): hotkey, scale 90–150 %,
  position, cache/recents cleanup.
* Compatibility: Premiere **2020 (14.0) — 2026 (26.x)**; the window needs the
  **WebView2 Runtime**; macOS — CEP panel only, the frameless window is
  Windows-only.
* ⚠️ Adobe is moving Creative Cloud to UXP. Official plan ([Adobe Developer
  Blog, 2026-09-24](https://blog.developer.adobe.com/en/publish/2026/09/investing-in-the-future-of-creative-cloud-extensibility-uxp-comes-to-our-flagship-applications)): **ExtendScript is not affected** by the CEP retirement;
  Premiere stops accepting new CEP Marketplace submissions in December 2027
  (CEP distributed outside the Marketplace is not affected by that milestone),
  CEP becomes disabled by default in December 2028, and CEP is removed from
  the apps starting December 2029. Existing CEP extensions keep working until
  then — a strategic risk, on a longer clock than the earlier "until September
  2026" wording.
* Original author: **k0v3R** (github.com/k0v3R); the original code was 0.7.3.
* This project is not affiliated with, endorsed by, or sponsored by Adobe.
  Adobe, Premiere Pro and Creative Cloud are trademarks of Adobe Inc.
* Runtime data stays local (`%APPDATA%\EffectsFinder`); the extension makes
  no network requests. The hotkey is a `WH_KEYBOARD_LL` hook filtered to
  Premiere / the search window; no key log is written. Project code is MIT;
  the bundled WebView2 SDK is Microsoft BSD-3 (`hotkey/webview2/LICENSE.txt`
  + `NOTICE.txt` inside the extension).

## 2. Current state — 0.8.0 changes (§2.1–2.4, history) + 0.8.2 transitions (§2.5) + command mode UI (§2.6) + 0.8.4 single-language UI (§2.7) + premiere-pro-mcp adoption (§2.13)

> The command scripts — the Smart Bins / Auto Bins half of §2.6, §2.8 (MOGRT
> detection fix), §2.9 (Smart Nest), §2.10 (Remove Transitions), §2.11 (Close
> Gaps), §2.12 (Remove Effects), §2.14 (Unnest) and §2.15 (commands-pack
> installer exe) — live in **docs/HANDOFF-COMMANDS.md** under their original
> numbers. §2.13 (bridge hardening, MCP server, API notes) is plugin-side
> tooling and stays in this file.

### 2.1 Search reworked (`com.effectsfinder/js/search.js`)

* **strict** — the whole query as **one literal substring**, case-insensitive,
  spaces significant: `"w s"` no longer matches `w` and `s` anywhere
  (`"w s"` → nothing), `"urbl"` → empty, `"warp st"` → Warp Stabilizer.
* **quick** — the same literal match **plus word-initials matching**:
  `ws` → Warp Stabilizer, `gb` → Gaussian Blur, `dtb` → Dip to Black,
  `bw` → Black & White; `"w s"` also finds Warp Stabilizer (per-word initials).
* Keyboard-layout correction (`«цфкз»` → `warp`, `«hfpv»` → `«разм»`) works in
  **both modes**, including on initials (`«цы»` → `ws` → Warp Stabilizer).
* The old fuzzy subsequence match was **removed**; highlight supports initials
  (the first letters of words get highlighted).
* A hint line under the Quick/Strict switch (added in 0.8.0) was removed again
  in 0.8.2 by user request — see §2.5.

### 2.2 Camera-RAW pseudo-effects hidden

Premiere returns source-settings pseudo-effects through QE though they do not
exist in the Effects panel and cannot be applied. `filterHidden()` in
`js/search.js` drops them; `js/main.js` applies it to **both** the cached and the
fresh list, so no "Refresh effects" is needed after an update.

Patterns (`HIDDEN_PATTERNS`, extend as needed):
`/source settings/i`, `/development settings/i`, `/raw settings/i`,
`/^blackmagic raw$/i`. Covers all seven effects from the user's screenshot
(Sony RAW ×2, PRORes RAW Settings, Blackmagic RAW, Canon Cinema RAW Light,
ARRIRAW/MXF-ARRIRAW Development Settings) and similar ones (RED R3D, CinemaDNG,
GoPro CineForm, Nikon N-RAW … if installed).

### 2.3 Language policy (updated 2026-11-06 — UI single-language)

* **UI** — English only, via `js/strings.js` (the former two-language
  `js/i18n.js` and the panel Language setting were removed at the user's
  request, see §2.7). Do not reintroduce a `ru` dictionary,
  a language switch or Russian UI strings.
* **README.md** — Russian (by user request).
* **Everything else — English**: comments, `shell.log` and all logs, host error
  messages (`jsx/ppro.jsx`), test names/output, installer/build script output,
  `selftest.txt`, this handoff. Shell MessageBox dialogs were removed
  2026-11-16 — failures go to `shell.log` only.
* Intentional Russian data (kept): effect names in test/mock fixtures
  (`tools/test-search.js`, `tools/mock-host.js`) emulate a Russian-locale
  Premiere; Smart Bins/Auto Bins keyword masks match Russian file names; the
  command-prefix `ё` mapping (`js/commands.js`) is a feature, not translation.

### 2.4 Documentation and cleanup

* `README.md` restructured to the current state (Russian): installer and "gear"
  mentions removed, images removed, "What is verified" collapsed to current facts.
* All comments translated to English (previously Russian).
* Formatting pitfall fixed: see the BOM rule in §5.

### 2.5 What 0.8.2 changed (the promotion + fixes, 2026-11-05)

Transition support entered the working tree, with the beta's three reported
problems addressed:

1. **Multi-clip placement redefined (user decision).** With clips selected, a
   transition now goes to **every edit point the selection touches**: the
   start and the end of each selected clip, deduped per track (a joint of two
   adjacent selected clips is one cut). A block of N adjacent clips gets N+1
   cuts (head of the first + every joint + tail of the last); a single clip
   gets its start and its end. `EF_adjacentJoint` (the beta's "exactly two
   adjacent clips → one transition at the joint" rule) was removed and
   replaced by `EF_cutsFromSelection` (jsx/ppro.jsx); placement/verification
   reuses the live-tested `EF_cutOnTrack`-shaped cuts + `EF_applyTransitionAtCut`
   per cut. The `atStart` argument (old Shift+Enter "transition at clip
   start") is no longer used for transitions; the README documents Enter only.
   Reply `mode` values: `'edit'` (no selection, playhead path) and
   `'selection'` (clips selected); new i18n status `statusAppliedSelection`.
2. **Performance.** The beta blocked the single ExtendScript thread per apply:
   full prefs-XML read + regex parse on every transition (`EF_prefsTransitionFrames`)
   → now cached per session (`EF_prefsDurCache`, keyed by wantAudio+fps —
   Premiere flushes prefs on exit, so the value cannot change while running);
   fixed `$.sleep(350)` per cut → bounded poll (immediate check, then every
   ~60 ms up to ~1.2 s, early exit on success); QE track lookups memoized per
   apply (`qeTrackCache` passed to `EF_applyTransitionAtCut`).
3. **Positioning (the "window always at cursor" report).** The positioning
   chain was identical between beta and tree — the real mechanism was a latent
   clobber in `js/main.js` (~line 940): at window start in shell mode
   `persistPrefs()` ran even when `loadPrefs` failed, rewriting prefs.json
   from localStorage defaults (`position:'cursor'`) and pinning the setting.
   Now the write (and the initial `EFBridge.position` message) happens only
   when prefs were actually loaded; the shell still re-reads prefs.json on
   every show (`ApplyPositionMode`), so a skipped write is safe.
   (Refined in 0.8.4, §2.7: the window now merges **only `favs`/`recents`**
   into prefs.json and never writes panel-owned keys.)

Also: `EffectsFinderShell.cs` = tree's file + `AppVersion
"0.8.2"` only; `i18n.js` has the beta statuses and a new
`statusAppliedSelection`; the beta's ru typo «залокальных» → «залоченных»
fixed; manifest `?v=182`. Lock handling now exists in the selection path too
(`skippedLocked`).

Follow-up on the same version (user request, 2026-11-05): the
panel search-precision hint was removed again — `panel.html` `#searchNote`
(the div plus both wiring lines) and the `searchHint` i18n key (en+ru) are
gone, so the 0.8.0-era hint from §2.1 no longer exists either. Version strings
and the manifest `?v=182` cache-buster were deliberately left untouched (user
decision), so the CEP cache (`%TEMP%\cep_cache`, Premiere closed) was cleared
after reinstall to guarantee the fresh panel page — do the same for any
same-version panel change, leaving `?v=` untouched (see also §9 pitfall 2).

### 2.6 What 0.8.3 changed — the command mode UI and host plumbing (2026-11-06; the Smart Bins / Auto Bins scripts: HANDOFF-COMMANDS.md §2.6)

> **2026-11-13 update (audit item 4):** the mode flags described below are
> gone — `state.mode` is a single string (`search`/`fav`/`recent`/`cmd`/
> `cmdFav`/`cmdRecent`; tables in `js/modes.js`, Node-tested by
> `tools/test-modes.js`), `setMode()` is the only writer, and the five
> `toggle*` functions are deleted (call sites use
> `EFModes.nextFavToggle`/`nextRecentToggle`/`nextCmdToggle`/`parentOf`;
> `isCmdFamily(mode)` replaces `state.cmdMode` reads). The Esc order and
> everything user-visible are unchanged — see the 2026-11-13 entry at the
> top of this file.

> **0.8.5 update (2026-11-07, second pass):** the mode no longer lists
> commands on an empty query (bar stays collapsed, like the bare search) and
> it got command-owned favorites/recents plus the second hotkey — see the
> 0.8.5 summary block at the top of this file. `renderCommands()` now passes
> `favorites: state.cmdFavs, recents: state.cmdRecents, onlyFavorites:
> state.cmdFavMode` to EFSearch and has a recents sub-branch; `rowHtml`
> renders a ☆ for commands; `runCommand` records `pushCmdRecent`. The old
> "no recents, no favorites for commands (user decision)" rule from 0.8.3 is
> superseded by the 2026-11-07 request.

> **0.8.5 update (2026-11-07):** the interaction is no longer prefix-based.
> Command mode is a persistent flag `state.cmdMode` in `main.js`, toggled by
> clicking the lead icon (`.lead`, now `role="button"` with two SVGs —
> `.lead-mag`/`.lead-cmd` swapped by `#app.cmdmode` CSS) or by the `` ` `` key
> (`keydown` on the input, `e.code === 'Backquote'`, `preventDefault` +
> `e.repeat` guard; an `input`-event fallback strips `` ` ``/leading `ё` from
> pasted text via `isCommandQuery/restOfQuery`). The backtick never appears
> in the input. New `toggleCmdMode(force)` mirrors `toggleFavMode`; the three
> modes are mutually exclusive and use `syncPlaceholder()`. `render()` runs
> `renderCommands()` on `state.cmdMode || isCommandQuery(query)`, and
> `renderCommands()` uses the whole query as the filter (there is no prefix
> anymore). Esc: text → cmdMode → favMode → recentMode → hide. `resetSession()`
> clears cmdMode (the window always opens in search mode). Drag by the lead
> icon: mousedown records the point, the native `EFBridge.drag()` fires from
> `mousemove` only after >4px of movement, so a still click toggles instead.

**Command mode** (user request: commands are found only with a leading `` ` ``
— "ё в неправильной раскладке"; a bare `` ` `` lists everything; without the
prefix commands never appear). The mode is **always on** since 0.8.4 (0.8.3
also had a Commands On/Off toggle — pref `commands` default true, panel block
`#commandsSeg`, `LS_KEYS.commands` — removed in §2.7):

* `js/commands.js` (Node-tested as `tools/test-commands.js`):
  `isCommandQuery(q)` — first char `` ` `` or `EFSearch.toEnLayout(char) === '`'`
  (so `ё`/`Ё` count), `restOfQuery(q)` strips it, and `isShowAllQuery(q)` —
  the show-all keyword `all`: trimmed, any case, any layout (`фдд` maps to
  "all" through `EFSearch.toEnLayout`, like the search itself).
* `js/main.js`: `render()` branches to `renderCommands()` on a command query —
  **before** the "no database" guard, so commands work even if the effects
  list failed to load. Commands render as pseudo-items `{k:'cmd', n}`
  through the normal search engine (kind filter `{cmd:true}`), so
  layout/initials tolerance works for free; the header uses the `group_cmd`
  string (strings.js). Command rows show the name and a command-favorite star (descriptions were
  removed 2026-11-06; the ☆ returned in 0.8.5). Commands have their own
  favorites/recents (`state.cmdFavs`/`state.cmdRecents`) — the 0.8.3
  "never written to favorites/recents" rule is superseded. The unrendered
  `desc`/`source` fields
  are gone from the protocol as well (2026-11-16): `listCommands` returns
  filenames only and never reads the .jsx contents.
* **No command result is rendered anywhere** (user decision 2026-11-06, §7
  rule 9): `runCommand(item)` → `hostCall('runCommand', [name])`; success
  hides the window (like apply — the status plate itself is gone entirely
  since 2026-11-16, demo mode included), failure keeps it open with the query
  intact; `runCommand` sets no status at all. Commands still return
  `{ok, message}` per the contract — the reply data is just never rendered;
  the unused keys `statusCommandRun`/`statusCommandDone`/`statusCommandDoneNone`
  are gone.
* The command list is fetched once per window show (`refreshPrefs` clears the
  cache — the user folder may change between shows). The placeholder switches
  to `commandPlaceholder` in command mode (`syncPlaceholder()`, called by the
  input handler and the × clear button); since the 2026-11-07 pass its text
  is `Search commands…` (was `Type a command name…`).
* **Show-all keyword** (user request 2026-11-08): in command mode the query
  `all` lists every command. `renderCommands()` runs
  `EFCommands.isShowAllQuery(rest)` and feeds the engine an empty query —
  no token matching, the wide 500 limit — while the non-empty input keeps
  the list open (an empty query still collapses the bar). Works in any case
  and layout; in the favorites sub-mode `all` shows the whole favorites
  list, in the recents sub-mode — the recents. Ordinary effect search is
  untouched: there `all` is just a query (mock check 2026-11-08: 0 of the
  mock effects match, no list dump).
* **Host** (`jsx/ppro.jsx`): `listCommands()` lists `<ext>/commands/*.jsx` +
  `%APPDATA%\EffectsFinder\commands\*.jsx` (created on demand; user overrides
  built-in by name; filenames only — the .jsx contents are never read here,
  2026-11-16). `runCommand(name)` reads the file (user first), strips
  the BOM, wraps the body in `(function(){ … })()` and `eval`s it — the body
  may use `return`; the result is normalized to `{ok, message}` per contract.
  Names with path separators/invalid Windows chars are rejected; only these
  two folders are ever read. The extension path is resolved at **call time**
  (`EF_extFolder()`, cached: the load-time `$.fileName` capture → standard
  CEP install locations → the `jsx/ppro.jsx` marker) — see hotfix 1 below.

The built-in command scripts themselves — **Smart Bins** (bins,
classification, audio cascade, folders, the no-re-sort rule, plugin
inboxes, tests) and **Auto Bins** — and their deployment:
**docs/HANDOFF-COMMANDS.md §2.6**.

Live-verification hotfixes for the command mode (2026-11-06, found by probing
the running Premiere through the bridge mailbox — write `req-<id>.json` into
`%APPDATA%\EffectsFinder\bridge`, poll `res-<id>.json`):

1. `$.fileName` is **not** the script path when `ppro.jsx` loads via
   `<ScriptPath>` → the load-time-captured `EF_EXT_FOLDER` was empty and
   `listCommands` returned zero built-ins. Fix: the call-time resolver
   `EF_extFolder()` (see the host bullet above).
2. ExtendScript is **ES3**: `short` is a reserved word and `{ short: … }` in
   an object literal is a parse error ("Illegal use of reserved word").
   Browser syntax checks (`node --check`, `new Function`) do NOT catch ES3
   reserved-word properties — rename such properties (`isShort`).
3. **ProjectItem has no `move()` and no `moveToBin()` on Premiere 26.2.2** —
   the move API is **`projectItem.moveBin(bin)`** (found via
   `item.reflect.methods`, which is the reliable way to discover what really
   exists). `createBin` is on ProjectItem (any item), `isAdjustmentLayer()`
   exists natively and is used by Smart Bins.
4. **Live find (user report): the command list rendered "Smart%20Bins"** —
   ExtendScript `File.name` is the last element of the URI, so a space comes
   back as `%20` (invisible while the only command file was `Organize.jsx`).
   Fix: `EF_collectCommands` decodes the name with `File.decode()` before
   stripping `.jsx`; `runCommand` needs no change (it receives the decoded
   name and decoding a decoded name is a no-op). The command list itself was
   verified live end-to-end by the user (names rendered, only
   percent-encoded).

### 2.7 What 0.8.4 changed (UI single-language + commands always on, 2026-11-06)

* **Russian UI removed entirely**: `js/i18n.js` (two-language EN/RU table)
  → **`js/strings.js`** (English-only, global `EFStrings`, same
  `t(key, params)` API; keys `settingsLanguage`, `settingsCommands`, `cmdOn`,
  `cmdOff` deleted). `tools/test-i18n.js` → `tools/test-strings.js`
  (5 tests: `{0}` substitution + every `t('key')` used by `main.js`/
  `panel.html` must exist in the table).
* **Language setting removed**: the panel block `#langSeg`/`lblLanguage`,
  `setLanguage()`, `LS_KEYS.lang` (`eff_lang`), the `lang` key in prefs
  payloads (window `persistPrefs`, the panel mock, the `tools/mock-host.js`
  `--lang` flag). Stale `lang`/`commands` keys in existing `prefs.json`
  files are ignored by `applyPrefs` — no migration (user rule).
* **Commands toggle removed**: the pref `commands`, the panel block
  `#commandsSeg`, `state.commands`, `LS_KEYS.commands` (`eff_commands`) are
  gone. The `` ` ``/`ё` prefix always opens the command list
  (`render()`/`syncPlaceholder()` check only `EFCommands.isCommandQuery`).
* **Shell** (`EffectsFinderShell.cs`): both MessageBox dialogs are
  English-only, `ReadPrefsLanguage()` deleted. `launcher/index.html`
  `lang="ru"` → `lang="en"`.
* The version went to 0.8.4 (cs, manifest + `?v=184`, panel
  fallback, `ppro.jsx` version, `build-zxp.ps1` default); exe rebuilt,
  `--selftest` passed, all suites green (5+23+69+19+146+62); backup
  `backups/EffectsFinder-0.8.4.zip` (root `effectsfinder_src/`, 37 files)
  made on explicit user request; installed to the user CEP extensions
  location (the running old shell was stopped first — its exe is locked
  while Premiere runs). One full Premiere restart loads the new `ppro.jsx`,
  pages and exe.

Hotfixes for 0.8.4 (2026-11-07, user report: "position/scale settings and the
Telegram link do not work"):

* **Diagnosed live through CEP DevTools** (`http://localhost:8088`, the
  `.debug` port; probes via Runtime.evaluate): the panel page, its handlers
  and the host were healthy, and a synthetic click on a position button saved
  prefs.json correctly. The user's failing clicks had landed in the
  01:33–01:36 sessions where the host script was not yet up after three quick
  Premiere restarts (shell.log: `db error … EvalScript error`) — and
  `savePrefsPatch` swallowed that failure silently.
* **`savePrefsPatch` stays silent on failures** — an error note was briefly
  added and removed the same day at the user's request (2026-11-07: "не надо
  выводить никакие ошибки"). Consistent with §7 rule 9: no error/status
  output anywhere, even for failed settings saves.
* **Telegram author link fixed**: the code checked
  `window.cep.openURLInDefaultBrowser` (does not exist — the API lives on
  **`window.cep.util`**) and fell back to `createProcess('explorer.exe', url)`,
  which cannot launch system executables on this machine (err=3 even with the
  `C:\Windows\explorer.exe` full path; only the extension's own exe works —
  that is why the launcher's createProcess call is fine). Verified live on
  26.2.2: `cep.util.openURLInDefaultBrowser(url)` → `{err:0}` and the browser
  opens. openTelegram now uses it; `window.open` stays the last resort.
* **Prefs clobber fixed in the window** (`js/main.js` `persistPrefs`): it used
  to replace the whole prefs.json with the window's (possibly stale) state —
  scale/position/strict could silently revert panel changes made after the
  window's last refresh (while the host is down, refreshPrefs fails and the
  state stays default). Now the window loads the current file, merges **only
  `favs`/`recents`** (the keys it owns) and saves; scale/position/search mode
  are panel-owned and never written by the window. The localStorage mirror
  (all keys) is unchanged.
* Same-version page change → per the §2.5 convention `?v=` stays 184; after
  Premiere is closed, clear
  `%TEMP%\cep_cache\PPRO_26.2.2_com.effectsfinder.panel` (+ `.launcher`) and
  `%APPDATA%\EffectsFinder\WebView2` so the fixed panel/window pages load.

### 2.8–2.12, 2.14–2.15 — the command scripts (moved)

Briefed in **docs/HANDOFF-COMMANDS.md** under the original numbers: §2.8
MOGRT detection fix, §2.9 Smart Nest, §2.10 Remove Transitions, §2.11 Close
Gaps, §2.12 Remove Effects, §2.14 Unnest, §2.15 commands-pack installer exe.

### 2.13 premiere-pro-mcp adoption: API notes, bridge hardening, MCP server (2026-11-09)

* Analyzed [IsaiahDupree/premiere-pro-mcp](https://github.com/IsaiahDupree/premiere-pro-mcp)
  (MIT, TypeScript): an MCP server driving Premiere through **the same
  transport shape as our bridge mailbox** (`cmd_<id>.jsx`/`res_<id>.json` in a
  temp dir, CEP poller, `evalScript`, QE DOM, ES3). Their CEP side is weaker
  than ours (200 ms poll, no heartbeat, no throttling mitigation) — the
  architecture is confirmed, not adopted.
* **`docs/PREMIERE-API-NOTES.md`** (new): the distilled third-party API
  knowledge — QE DOM method tables, effect match names, transition names,
  blend modes, keyframe interpolation codes, gotchas, CEP-vs-UXP context for
  the §8 strategic risk — everything unverified marked "needs live probe on
  26.2.2", everything we probed carries a `§` reference.
* **Bridge hardening** (`com.effectsfinder/launcher/launcher.js`):
  - startup sweep deletes every leftover `req-*.json`/`res-*.json` (a stray
    req would otherwise be EXECUTED on the next Premiere start — it used to
    be manual cleanup per the probe workflow);
  - an age-gated periodic sweep (every 200 ticks ≈ 10 s, threshold 10 min —
    the same threshold the shell's own `CleanStaleResponses` uses);
  - the reply envelope is now `{id, result, ok[, error]}` — additive: the
    shell reads `result` only, `ok:false` flags `EvalScript error` strings
    (the CEP sentinel) for programmatic mailbox clients;
  - `state.swept` counter for observability.
  Tests: `tools/test-launcher.js` 19 → **33/33**. Deployed to the installed
  extension (identical copy); the running Premiere keeps the old launcher in
  memory until one full restart (the launcher page cache is cleared per §9
  pitfall 2).
* **MCP server** (`tools/mcp-server.js`, zero-dependency, ~370 lines): a
  minimal MCP stdio server (newline-delimited JSON-RPC: initialize / ping /
  tools/list / tools/call) that exposes the mailbox to MCP clients:
  - `ef_state` — read-only snapshot (app version, project, active sequence,
    playhead; standalone ES3 script with hand-built JSON);
  - `ef_effects` — `listKind` names for vfx/afx/vtr/atr (cold cache can take
    tens of seconds);
  - `ef_run_command` — `runCommand` by name (MUTATING, description says ask
    first);
  - `ef_probe` — arbitrary ES3 ExtendScript (MUTATING, the probed-recipe
    discipline).
  Guards adopted from premiere-pro-mcp: 500 KB script cap, `System.callSystem`
  block, 30 s response timeout with a structured error; the launcher
  heartbeat (`launcher-alive.txt`, ≤5 min old) is checked before every
  command. Env: `EF_BRIDGE_DIR`, `EF_TIMEOUT_MS`. The server serializes
  requests, never writes logs to stdout.
  Tests: `tools/test-mcp-server.js` — **29/29**. Live smoke: initialize →
  tools/list → `ef_state` over stdio returned the real project/sequence data
  (this smoke caught and fixed a `var`-closure bug that answered every
  request with the last message — per-line capture now).
  Hardened the same day (leancoderkavy adoption, §7 of the notes): mutating
  tools accept an optional `operationId` (idempotency replay — completed
  results cached in an LRU with cap 256, a repeat returns `replayed:true`
  without dispatching; pre-dispatch refusals are NOT cached, so a retry
  re-evaluates) and `expectSequence` (an exact active-sequence check via a
  read-only state probe before dispatch; a mismatch refuses with a structured
  error and nothing is executed — the "probe went to the wrong sequence"
  guard, HANDOFF-COMMANDS.md §2.9 gotcha class). Tests 29 → **47/47**; live smoke
  verified replay and the mismatch refusal against the running Premiere.
  Audit 2026-11-09 (implementation vs the knowledge base; 3 findings fixed):
  - `listKind` no longer caches an EMPTY enumeration as a fresh database
    (`ppro.jsx`; the leancoderkavy empty-`getVideoTransitionList()` report
    would otherwise wipe the kind from the search — the refusal leaves the
    stale cache and the version stamp untouched). New suite
    `tools/test-ppro-listkind.js` — **20/20** (ppro.jsx loaded into Node
    with Premiere stubs; unknown kinds refused too — they used to cache a
    `db-<kind>.json` with `[]`);
  - the MCP `ef_state` selection is counted per clip with `isSelected()`
    (`seq.selection` READ throws on 26.2.2 — the field silently reported 0);
  - `ef_effects` waits up to 180 s (`EFFECTS_TIMEOUT_MS`, the shell's own
    per-request ceiling) — a cold QE run takes ~60 s vs the 30 s default;
    `sendCommand` gained a per-call `timeoutMs` override. mcp-server tests
    47 → **52/52**.
* Connecting the server to an MCP client (ZCode/Claude Desktop), on request:
  point it at an Adobe-bundled node.exe (node is not on PATH; the concrete
  path below is one machine's example — adjust it to your install):

  ```json
  {
    "mcpServers": {
      "effectsfinder": {
        "command": "node",
        "args": ["D:\\AIAPPS\\ZCode\\EffectsFinder\\tools\\mcp-server.js"]
      }
    }
  }
  ```

  Use any Node.js 18+ on PATH. If node is not installed, point `command` at an
  Adobe-bundled `node.exe` (Photoshop ships one; adjust the path to your
  install) or install Node.js.

## 3. Architecture (core unchanged since 0.7.x)

```
Ctrl+Space (only while Premiere or the search window itself is active)
   └─ EffectsFinderShell.exe  (C#/WinForms/WebView2, borderless TopMost window)
        ├─ WH_KEYBOARD_LL hook (pid cache 5 s; passes the combo through elsewhere)
        ├─ loads index.html?shell=1&v=<AppVersion>
        └─ $._EFF_.apply(...) ── file mailbox (%APPDATA%\EffectsFinder) ──> CEP launcher ──> ExtendScript in Premiere
                                                                                   └─ QE DOM: addVideoEffect / addTransition
```

* **Shell** (`hotkey/EffectsFinderShell.cs`, ~1560 lines): window, hotkey,
  WebView2. Key behaviors:
  * show at cursor / center / custom; `suppressDeactivateUntil` = 700 ms guard
    against the WebView2 warm-up self-closing; `IsMouseButtonPhysicallyDown()`
    tells a real outside click (point of 0.7.9: closes it even within those 700 ms);
  * `pendingShow`: a `Ctrl+Space` press before WebView2 is ready is remembered and
    shown on `NavigationCompleted` (15 s safety net);
  * `shell.log` in `%APPDATA%\EffectsFinder` — English lines now.
* **CEP bundle** (`com.effectsfinder/`): manifest with two extensions —
  dockable **panel** (`panel.html`) and invisible **launcher**
  (`launcher/launcher.js`, `launcher/index.html`): launches the shell via
  `cep.process.createProcess` (up to 5 retries at Premiere startup), serves the
  file mailbox (req-/res-`<id>`.json, poll 50 ms, response pump 25 ms), heartbeat
  `launcher-alive.txt`, CEF flags against background throttling in the manifest.
* **Host script** (`jsx/ppro.jsx`, `$._EFF_`): per-kind cache
  (`db-<kind>.json`, per-kind stamp `db-app-<kind>.txt` = Premiere version; a
  stale cache is
  returned with `stale:true` and silently rebuilt by the page), `listKind`,
  `getDatabase`, `loadPrefs`, `hotkey.txt`/`hotkey2.txt` (slot
  param), `apply` via QE DOM
  (an unknown name comes back as an object without a name — check it, otherwise
  Cross Dissolve is applied silently), result verification by component/transition
  counts (presence, not rendered output — notes §7 #735), `diagnostics`,
  commands (`listCommands`/`runCommand`, §2.6).
* **Nothing is ever written into the extension folder at runtime** (the ZXP
  signature is verified on every Premiere 26.x start). All mutable state lives in
  `%APPDATA%\EffectsFinder`: `prefs.json` (now with `cmdFavs`/`cmdRecents`),
  `hotkey.txt`, `hotkey-active.txt`, `hotkey2.txt`, `hotkey2-active.txt`,
  `shell.json`, `shell.log`, `db-*.json`, the WebView2 profile, `bridge/` and
  the user command folder `commands/`.

## 4. File map (current)

```
docs/README.md                        Russian user/dev documentation (stays Russian); cleaned &
                                      split on 2026-11-10 (changelog wall, verification battery and
                                      deep command descriptions removed — see docs/COMMANDS.md)
docs/COMMANDS.md                      Russian short "what each command does" guide (2026-11-10,
                                      split out of README; behavior only, no internals)
docs/HANDOFF.md                       the plugin half of the English handoff (this file) — moved
                                      from the root into docs/ on 2026-11-08, split into two files
                                      2026-11-12 (the command-script half: docs/HANDOFF-COMMANDS.md)
docs/HANDOFF-COMMANDS.md              the command-scripts half of the English handoff — the built-in
                                      commands/*.jsx with their live-probed recipes, tests and
                                      deployment (2026-11-12)
docs/PREMIERE-API-NOTES.md            Premiere API reference distilled from the premiere-pro-mcp
                                      research (third-party knowledge, probe-marked; QE track-item
                                      methods, match names, gotchas, CEP-vs-UXP, bridge ideas)
LICENSE                               MIT license for the project code

Not in the git tree (gitignored or external): backups/, dist/,
com.effectsfinder/hotkey/ build output, .zcode/, .zwork/.

backups/EffectsFinder-0.8.5.zip        0.8.5 snapshot, rebuilt in place 2026-11-12 (55 files, dist/ not backed up; latest
                                      contents: the handoff split — docs/HANDOFF-COMMANDS.md
                                      added (the command-script briefing), docs/HANDOFF.md
                                      reworked to the plugin half, docs/README.md +
                                      docs/PREMIERE-API-NOTES.md cross-references
                                      re-pointed; before that the commands-pack installer
                                      (external since 2026-11-18 — not part of the
                                      repo), English UI,
                                      no version anywhere, expandable rows; the Smart
                                      Bins desc line without sub-folder enumerations;
                                      before that the Smart Bins `matte`/`матте` graphics keyword;
                                      before that the hetpatel-11 batch: docs/PREMIERE-API-NOTES.md
                                      §8 field reports + the Remove Effects gapped-track fix (QE clip
                                      found by start.ticks, 32-test suite, live e2e net zero) +
                                      the COMMANDS.md entry;
                                      earlier contents: docs restructure (docs/COMMANDS.md),
                                      Smart Bins сфх token +
                                      `3. Audio Extracted` sub-bin + `перебивка` keyword +
                                      Smart Nest inbox rule, 189-test suite, refreshed
                                      docs; before that: commands/Unnest.jsx + tools/test-unnest.js,
                                      the audit fixes (the listKind
                                      empty-enumeration guard in ppro.jsx, the per-clip ef_state
                                      selection and the 180 s ef_effects ceiling in the MCP server),
                                      docs/PREMIERE-API-NOTES.md,
                                      Close Gaps.jsx + Remove Effects.jsx with their mock suites, the MCP
                                      server tools/mcp-server.js + test-mcp-server.js, hardened launcher.js;
                                      command-mode toggle + cmd favs/recents + second hotkey, mogrt
                                      detection fix, Smart Nest command, the "all" show-all keyword,
                                      Clear Markers removed, Remove Transitions command, docs/ layout)
backups/EffectsFinder-0.8.4.zip        0.8.4 snapshot, 2026-11-06 (37 files; single-language UI, commands
                                      always on, strings.js/test-strings.js, exe + ?v=184)
backups/EffectsFinder-0.7.3..0.8.3.zip  history; 0.7.9.zip also contains the removed installer source
com.effectsfinder/
  CSXS/manifest.xml                   panel (dockable) + launcher (invisible); versions and ?v=087
  index.html                          search-window page
  panel.html                          dockable settings panel (inline script)
  css/style.css                       dark theme
  js/bridge.js                        transport: CEP evalScript (direct __adobe_cep__) or shell messages; shared call stack (t/parseHostResult/hostCall/ensureHostLoaded, mock hook)
  js/strings.js                       EN UI strings (English only — no i18n)
  js/search.js                        search + grouping + hidden pseudo-effects filter (Node-tested)
  js/commands.js                      command-mode prefix detection (` / ё) (Node-tested)
  js/modes.js                         window mode state machine: 6 modes + transition tables (Node-tested)
  js/main.js                          window logic: rendering, favorites, recents, sizing, filter wiring
  commands/Smart Bins.jsx             built-in command: sort into numbered category bins with
                                      service sub-bins (Graphics/Other) and name-mask audio
                                      routing, MotionBro/Smart Nest/MGT-media inboxes (UTF-8 with BOM!)
  commands/Auto Bins.jsx              built-in command: sort by extensions, unnumbered bins (UTF-8 with BOM!)
  commands/Smart Nest.jsx             built-in command: per-clip nesting into own named nests
                                      collected in a "Smart Nest" bin (UTF-8 with BOM!)
  commands/Remove Transitions.jsx     built-in command: remove transitions touching the
                                      selection, per track (UTF-8 with BOM!)
  commands/Close Gaps.jsx             built-in command: close the gaps between clips on the
                                      selected tracks (UTF-8 with BOM!)
  commands/Remove Effects.jsx         built-in command: strip injected effects from the selected
                                      clips, fixed components survive (UTF-8 with BOM!)
  commands/Unnest.jsx                 built-in command: dissolve selected nested-sequence clips
                                      back into their component clips in place — the Smart Nest
                                      inverse (§2.14; silent-fidelity rebuild per user decision;
                                      UTF-8 with BOM!)
  jsx/ppro.jsx                        ExtendScript host: QE DOM, apply, list cache, prefs, listCommands/runCommand
  launcher/index.html, launcher.js    1×1 invisible launcher page + file mailbox
  hotkey/EffectsFinderShell.exe       built shell (rebuild after .cs edits!)
  hotkey/Microsoft.Web.WebView2.*.dll WebView2 SDK (BSD-3) + loader
hotkey/EffectsFinderShell.cs          shell source (C#)
scripts/build-hotkey.ps1              build the shell (csc + WebView2 SDK from NuGet; --selftest)
scripts/build-zxp.ps1                 build a signed ZXP (ZXPSignCmd; default version 0.8.7)
scripts/install.ps1, uninstall.ps1    install / remove (PlayerDebugMode, copy to %APPDATA%\Adobe\CEP\extensions)
installer exes (dist\EffectsFinder-Plugin.exe, dist\EffectsFinder-Commands.exe)
                                      external distribution artifacts — their sources and build
                                      scripts are NOT in the repository (kept and used manually,
                                      see §5.1)
tools/test-search.js                  search/grouping/hidden-filter tests — 75
tools/test-commands.js                command-mode tests (prefix, filtering, layout, "all") — 34
tools/test-modes.js                   window mode state machine tests (transitions, Esc ladder) — 63
tools/test-launcher.js                launcher mailbox tests (sweep, envelope) — 37
tools/test-bridge.js                  page-side bridge tests (timeout, reply-wins) — 9
tools/test-strings.js                 UI strings tests (substitution + used keys) — 4
tools/test-smart-bins.js              Smart Bins tests (mock Premiere project) — 189
tools/test-auto-bins.js               Auto Bins tests (mock Premiere project) — 73
tools/test-smart-nest.js              Smart Nest tests (mock of the live-probed nest recipe,
                                      incl. the linked-pair half-selection cases) — 66
tools/test-close-gaps.js              Close Gaps tests (mock of the live-probed move recipe) — 34
tools/test-remove-effects.js          Remove Effects tests (mock of the live-probed QE recipe) — 35
tools/test-unnest.js                  Unnest tests (mock of the live-probed dissolve recipe,
                                      incl. the UI-nest video-only case) — 62
tools/test-mcp-server.js              MCP server tests (bridge client, JSON-RPC, replay, guard) — 57
tools/test-ppro-listkind.js           host listKind cache tests (ppro.jsx in Node with stubs) — 39
tools/test-ppro-apply.js              host apply-chain tests (fx resolution, both transition modes,
                                      effect attach polling; ppro.jsx in Node with stubs) — 24
tools/test-ppro-prefs.js              host patchPrefs tests (merge + \u0001 id round-trip) — 27
tools/test-lib.js                     shared test harness (ok/eq/mocks) — not a suite
tools/mcp-server.js                   zero-dependency MCP stdio server over the bridge mailbox (§2.13)
tools/mock-host.js                    Premiere mock for UI checks without Premiere
```

## 5. Build, install, verify

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-hotkey.ps1              # rebuild the exe
powershell -ExecutionPolicy Bypass -File scripts\build-hotkey.ps1 --selftest   # GUI self-test → selftest.txt + shell-selftest.png
node tools\test-search.js      # 75 tests
node tools\test-commands.js    # 34 tests (incl. the "all" show-all keyword)
node tools\test-modes.js       # 63 tests (window mode state machine)
node tools\test-launcher.js    # 37 tests (mailbox, sweep, reply envelope)
node tools\test-strings.js     # 4 tests
node tools\test-smart-bins.js  # 189 tests (Smart Bins on a mock Premiere project)
node tools\test-auto-bins.js   # 73 tests (Auto Bins on a mock Premiere project)
node tools\test-smart-nest.js  # 66 tests (Smart Nest on a mock of the probed recipe)
node tools\test-close-gaps.js  # 34 tests (Close Gaps on a mock of the probed recipe)
node tools\test-remove-effects.js  # 35 tests (Remove Effects on a mock of the probed recipe)
node tools\test-unnest.js      # 62 tests (Unnest on a mock of the probed dissolve recipe)
node tools\test-mcp-server.js  # 57 tests (MCP bridge client, JSON-RPC, replay, guard)
node tools\test-ppro-listkind.js  # 39 tests (host listKind cache, ppro.jsx in Node with stubs)
node tools\test-ppro-apply.js     # 24 tests (host apply chain: fx dispatch/quirk, transition modes, attach polling)
node tools\test-ppro-prefs.js     # 27 tests (patchPrefs merge + \u0001 id round-trip)
powershell -ExecutionPolicy Bypass -File scripts\install.ps1                   # install
powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1 [-Purge]        # remove (user location)
```

### 5.1 Installer exes — external tooling (not in the repository)

`dist\EffectsFinder-Plugin.exe` (installs/updates/repairs/uninstalls the
extension tree minus `commands/`) and `dist\EffectsFinder-Commands.exe`
(ships the command pack into `%APPDATA%\EffectsFinder\commands`) are
**external distribution artifacts**: their sources, manifests and build
scripts are not part of this repository — they are kept and used manually
(since 2026-11-18). The exes behave like the repo scripts (same targets,
backups, PlayerDebugMode handling; `--ext-root` redirects the CEP root and
skips the registry write — required for tests). The installer's CLI test
suite (26 checks, `test-plugin-installer.js`) travels with the external
tooling since 2026-11-21 — run it manually from `.zwork\scripts\` after
building the exe. No installer version anywhere — see
HANDOFF-COMMANDS.md §2.15 for the commands-pack exe.


⚠️ **BOM rule (bites every time):** `scripts/*.ps1`, `hotkey/EffectsFinderShell.cs`,
`com.effectsfinder/jsx/ppro.jsx` and `com.effectsfinder/commands/*.jsx` must be
**UTF-8 with BOM**. Windows
PowerShell 5.1, csc and ExtendScript read a BOM-less file as ANSI: Cyrillic and
em-dashes break the `.ps1` parser, and Russian text in the exe/jsx becomes
mojibake (Smart Bins.jsx / Auto Bins.jsx carry Russian keyword literals). Editing tools write
without BOM — after every edit check the first
three bytes (`EF BB BF`) and restore the BOM.

Syntax checks before packaging: `node --check` for every `js`; `ppro.jsx` and
`commands/*.jsx` via
temporary `.js` copies; the `panel.html` inline script extracted separately; the
manifest XML via `python -c "import xml.etree.ElementTree as ET; ET.parse(...)"`.

After `EffectsFinderShell.cs` changes the exe **must** be rebuilt; after JS/JSX/
manifest changes the installed extension must be updated and Premiere restarted.
The `?v=NNN` cache-buster in the manifest (NNN = version without dots) is what
makes CEP pick up new pages.

## 6. Where the project version lives

The version string is stored in these places (the user decides if and when it
changes — never change it on your own initiative):

| File | What holds the version |
|---|---|
| `hotkey/EffectsFinderShell.cs` | `AppVersion` (also drives the shell page `?v=`) |
| `com.effectsfinder/CSXS/manifest.xml` | `ExtensionBundleVersion` + `Version` of both extensions |
| `com.effectsfinder/CSXS/manifest.xml` | both `MainPath` `?v=NNN` (CEP cache reset) |
| `index.html` / `panel.html` / `launcher/index.html` | `?v=NNN` on every css/js sub-resource (added 2026-11-18 — the page URL alone did not refresh them) |
| `com.effectsfinder/panel.html` | the fallback version string in `versionLine` |
| `com.effectsfinder/jsx/ppro.jsx` | `version: '…'` in `$._EFF_` |

**Backups** (`backups/EffectsFinder-<version>.zip`, root folder
`effectsfinder_src/`) are created **only on explicit user request** (user-set
rule, 2026-11-05 — never make zips proactively; §7 rule 8). When one is made,
refresh HANDOFF.md in the same pass so the archive carries a briefing that
matches its content.

**Version control (2026-11-12):** the tree is now a git repository (initial
commit `2bb0c67`, tagged `v0.8.6`; `backups/`, `com.effectsfinder/hotkey/`,
`.zcode/`, `.zwork/` are gitignored — see `.gitignore`; `premiereproject/`,
`promo/` and the installer tooling moved out of the repo on 2026-11-18 —
their homes are covered by the `.zwork/` rule). Zip backups are superseded
by commits.

## 7. Critical rules (violations = rollback)

1. **Changes only after explicit user approval**: diagnosis → proposal →
   confirmation → implementation. (The 0.7.4 era had uncoordinated UI edits;
   everything was rolled back and the rule exists since.)
2. No "just in case" edits beyond the agreed scope.
3. Language policy as in §2.3: UI English-only, README Russian, everything
   else English.
4. Never hardcode the effect list — read it from Premiere (locale-correct names,
   including third-party effects).
5. Do not return the hotkey to `RegisterHotKey`; do not remove the 700 ms
   deactivation suppression (the 0.7.3 self-closing would come back).
6. Never write into the extension folder at runtime (ZXP signature on 26.x).
7. Do not weaken or delete tests to make them pass; the Russian fixture effect
   names in the tests are intentional.
8. **Backups only on explicit user request** (user-set 2026-11-05): never create
   `backups/*.zip` proactively.
9. **Never add hints, notifications, status plates, tooltips or any other
   informational UI without an explicit user instruction** (user-set
   2026-11-06). Command results are never rendered anywhere (user decision
   2026-11-06: success = the window closes, failure = it stays open); do not
   render errors, hints or notes into the list, the bar or the settings panel
   unprompted.
   The same applies to docs and messages: no explanatory text beyond what was
   asked for.
   2026-11-16: the rule is now ABSOLUTE ("нигде, абсолютно, во всём проекте") —
   the demo-mode status plate and both shell MessageBox popups were removed
   this day; native failures go to shell.log only. The only surviving texts
   are functional UI (in-field placeholders/hints, list content, panel
   labels) and the installer GUIs' approved one-line status.

## 8. Open items

* The command-scoped open items — the pending live confirmations for the
  commands, the missing `Remove Transitions` mock suite, the command
  backlog, the `qe.project.getSequenceAt` probe, the Unnest audio-nest e2e —
  live in **HANDOFF-COMMANDS.md §C**.
* **Live-pending (shell/UI)**: the tree is **0.8.7**. The installed
  user-location copy is 0.8.7 only after the last `install.ps1` re-run
  (kill the running `EffectsFinderShell.exe` first — it holds the mutex and
  the exe lock). The English-only window, command mode, cmd favorites/recents
  and the second hotkey have been in daily use since 0.8.5 (mock-browser
  verified 2026-11-07); the 0.8.6/0.8.7 passes were hotkey reliability, the
  panel restyle and version/docs work. Still worth the manual checklist in
  docs/README.md after any reinstall: window position (cursor/center/custom),
  transition semantics (all cut points of the selection), apply latency.
  Premiere Pro 26.2.2 IS installed on this machine. **One full Premiere
  restart loads everything current**
  (`ppro.jsx`, pages and shell exe; `?v=087` busts the CEP page cache) —
  until then the running Premiere keeps the previous host script, pages and
  exe in memory.
* **2026-11-09 batch, live-pending (plugin side)**: the hardened
  `launcher.js` (§2.13) is deployed but the running Premiere keeps the old
  one until one full restart (clear the launcher page cache per §9 pitfall
  2); the MCP server (§2.13) is not connected to any MCP client yet —
  connection on request via the §2.13 snippet.
* **The rare "zombie" case** (known since 0.7.8, deliberately not fixed): a focus
  failure *without* the mouse at show time can leave the window visible but
  inactive, and outside clicks no longer produce `OnDeactivate`. Agreed plan B —
  a `WH_MOUSE_LL` hook (~60 lines: keep the delegate in a field, close on clicks
  outside the window without swallowing the click). Implement only if the user
  actually hits it.
* **UXP transition** — a strategic risk for the whole CEP approach. Official
  Adobe plan (Developer Blog, 2026-09-24): ExtendScript is **not** affected;
  Premiere stops accepting new CEP submissions in December 2027, CEP becomes
  disabled by default in December 2028, CEP is removed from the apps starting
  December 2029. Context gathered 2026-11-09: UXP lands in Premiere
  25.6+ as an action-based API (project creation included, QE DOM absent);
  adb-mcp is a working UXP-based reference; see docs/PREMIERE-API-NOTES.md §5.
  Deeper intel from leancoderkavy/premiere-pro-mcp (§7 of the notes): their
  UXP bridge is a loopback WebSocket (token auth, versioned hello, uncertain
  operations require an explicit recovery ack) — and even in this most-mature
  MCP project the UXP surface is narrow (98 of 543 tools; work area,
  transcripts, encoder, markers, subclips, AAF export), with QE/CEP still the
  workhorse. Their docs date the third-party-scripting switch to UXP at
  **November 2025**; `leancoderkavy/premiere-pro-mcp` `uxp-plugin/` +
  `docs/uxp-capability-foundation.md` + `docs/adobe-uxp-26.3/26.5-coverage.md`
  are the migration map when the time comes.
* The **Windows installer** was removed on request — its source survives
  in `backups/EffectsFinder-0.7.9.zip`.

## 9. Pitfalls (already bitten, still valid)

1. **CEP blocks links**: `window.open` is blocked in CEP pages. The working
   way is **`cep.util.openURLInDefaultBrowser(url)`** (live-verified on
   26.2.2 → `{err:0}`; the API lives on **`window.cep.util`**, not on
   `window.cep`). `cep.process.createProcess('explorer.exe', url)` is **not**
   a link fallback on Windows — it cannot launch system executables on this
   machine (err=3 even with the full `C:\Windows\explorer.exe` path; only the
   extension's own exe works). Keep `window.open` as the last resort.
   (macOS `open` via createProcess — unverified.)
2. **WebView2 and CEP cache pages** → pages always carry `?v=<version>` (the
   version changes only when the user says so). For a page change within the
   same version do NOT touch `?v=` (user decision): clear the caches with
   Premiere closed instead —
   `%TEMP%\cep_cache` (folders matching `*effectsfinder*`, `PPRO_`-prefixed,
   incl. `.panel`/`.launcher`) and `%APPDATA%\EffectsFinder\WebView2`.
3. **CEF sleeps in the background** → the launcher manifest must keep the
   `--disable-background-timer-throttling` family of flags; otherwise the mailbox
   slows down to ~1 tick/s.
4. **`createProcess` can fail at Premiere startup** → up to 5 retries in
   `launcher.js`.
5. **WebView2 focus juggling**: the browser process lives separately and
   activation events arrive late (100–300 ms at cold start) — hence the 700 ms
   suppression window and the physical-mouse-button check.
6. **The WebView2 profile and all state stay outside the extension folder**
   (the ZXP signature rule).
7. **The Premiere locale affects effect names** — always read the list from the
   host; tests account for that.
8. **BOM** — see §5; this is the most frequent mechanical breakage.
9. **Never copy a `.cs`/`.jsx` into the tree wholesale — diff it first**
   (bitten with the 0.8.2 beta: its `EffectsFinderShell.cs` carried a hidden
   second hunk — an `LLKHF_INJECTED` filter that reverted the remote-desktop
   hotkey fix, the hotkey is dead in AnyDesk/RDP sessions — while the handoff
   of the time claimed the .cs differed only by `AppVersion`).
