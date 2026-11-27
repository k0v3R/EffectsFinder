# Handoff — command scripts

Current state of `com.effectsfinder/commands/*.jsx` and the commands-pack installer. User-facing behavior: [COMMANDS.md](COMMANDS.md). Plugin-side handoff: [HANDOFF.md](HANDOFF.md). Hard rules: [AGENTS.md](AGENTS.md). Authoring a personal (user-folder) command: [USER-COMMANDS.md](USER-COMMANDS.md).

Suggested skills: `tdd` (new command logic against the mock), `diagnosing-bugs` (a command that fails live), `code-review` before closing a command ticket.

---

## Host contract

`jsx/ppro.jsx`:

- `listCommands()` — filenames from `com.effectsfinder/commands/` and `%APPDATA%\EffectsFinder\commands\`. User file with the same name overrides the built-in. No `.jsx` contents are read. `File.name` is a URI tail; decode with `File.decode()`.
- `runCommand(name)` — read user-then-builtin, strip BOM, wrap the body in `(function(){ … })()`, `eval`. Reject path separators and invalid Windows characters. Normalize the result to `{ok, message}`.
- The UI never renders `message`. Success closes the window, `ok:false` leaves it open with the query intact.

Commands are re-read at every window open. Deploying a command does not require a Premiere restart. Changing `ppro.jsx` does.

## Shared mechanics

Every command is UTF-8 **with BOM**, ES3, and follows the same discipline:

1. Probe the recipe on the running Premiere 26.2.2 before implementing.
2. Implement against the probed facts, not the docs.
3. Pin with a Node mock that mirrors the probed semantics.
4. Verify end-to-end through the bridge on the deployed file; record net-zero evidence.
5. Deploy by copy into the installed extension (hot) and, for distribution, rebuild the external commands-pack exe.

Probe transport: `tools/mcp-server.js` `ef_probe`, or `req-<id>.json` / `res-<id>.json` in `%APPDATA%\EffectsFinder\bridge`. Mutating probes: `expectSequence` first, keep them net-zero, let the user Ctrl+Z the rest.

General API facts: [docs/PREMIERE-API-NOTES.md](PREMIERE-API-NOTES.md). Command-specific probes that the notes do not carry are below.

## Smart Bins (`commands/Smart Bins.jsx`)

Sorts project-panel items into flat numbered bins. Timeline untouched.

Bins, always created even when empty: `0. Sequences`, `1. Video`, `2. Graphics` (`1. Aep`, `2. Mogrt`), `3. Images`, `4. Audio` (`1. Music`, `2. SFX`, `3. Audio Extracted`), `9. Other` (`1. Nested Sequences`, `2. Premiere Items`).

Classification order (first match wins):

1. Sequence → `0. Sequences`; name `Nested Sequence…` / `Вложенная последовательность…` → `9. Other/1. Nested Sequences` (by name, user decision).
2. Native `isAdjustmentLayer()` → `9. Other/2. Premiere Items`.
3. No extension at all → `9. Other/2. Premiere Items` (a Legacy Title is not a graphic). Checked before the keyword scan.
4. Audio extension → the audio cascade.
5. Graphics keyword (RU+EN, including `packshot`, `перебивка`, `matte`/`матте`) or `.aep`/`.aepx`/`.mogrt` → Graphics (`.aep`/`.aepx` → `1. Aep`, `.mogrt` → `2. Mogrt`).
6. Video / image extensions → Video / Images.
7. Unknown extension → `9. Other` root.

Extension comes from the item name, falling back to the media path (renamed items). Matching is token-based; Russian markers are stems (`музык` → музыка/музыки). Both the item name and the media file name are checked.

Audio cascade, mutually exclusive, duration is never read:

1. `audio extracted` in the item name or media base → `3. Audio Extracted` (structural, beats every name mask; the two name parts are checked separately).
2. Voice / spoken markers → `4. Audio` root (spoken beats name masks).
3. Decisive sfx tokens (`sfx`/`fx`/`snd`/`сфх`, including token prefix: `SFX_Whoosh_01`, `сфх01`) and effect words → `2. SFX`.
4. Music: `X - Y` dash mask (either order) or music markers → `1. Music` (dash mask beats bare effect words).
5. Bare effect words (whoosh, impact, riser, взрыв, переход…) → `2. SFX`.
6. Rest → `4. Audio` root.

Folders: homogeneous move whole (all-one-sub-bin goes straight into it). Mixed → original to the majority category (tie: Video → Graphics → Images → Audio → Sequences → Other), other categories get a mirror bin with the same name, relative subfolders preserved, no per-file sub-routing in mirrors.

**No re-sorting inside the script's bins.** Only items outside the six category bins (project root + the three inboxes) are sorted. A misfile stays. Auto Bins keeps its own self-healing. No legacy-name migration.

Inboxes — the only bins that may be deleted, and only when every leaf moved without error:

- **MotionBro**: all audio → `4. Audio/2. SFX/<bin name>/<original subfolders>`, location beats the name. A nested MotionBro bin only forces sfx classification.
- **Smart Nest**: every leaf to its category under `<bin name>/…`; any sequence inside is forced to `9. Other/1. Nested Sequences/Smart Nest/…`.
- **Motion Graphics Template Media**: everything flat into `2. Graphics/2. Mogrt`. Premiere recreates the bin when a template needs media again.

`deleteBin()` deletes contents too — it only runs on a bin with no leaf items left. A failed move keeps the bin and is reported.

Probed facts this command depends on: `projectItem.moveBin(bin)` exists; `move()` / `moveToBin()` do not (26.2.2). `createBin` is on any ProjectItem. `isAdjustmentLayer()` exists natively. `isMGT` is absent on 26.2.2 — mogrt is detected via media-path `.aegraphic`.

Tests: `tools/test-smart-bins.js`, 189.

## Auto Bins (`commands/Auto Bins.jsx`)

Same mechanics as Smart Bins (flat bins, safe re-runs, whole-folder / mirror split, self-healing, empty bins created). Classification is extension-only. Unnumbered bins: `Video`, `Audio`, `Images`, `Graphics`, `Sequences`, `Nested Sequences` (by name), `Premiere Items` (adjustment layers, color mattes, anything with no extension), `Other` (`.prproj` and unknown).

Numbered Smart-Bins bins are user bins for Auto Bins, and the other way around. The last command run defines the layout.

The Premiere "Motion Graphics Template Media" folder is not an inbox here: at the root it moves whole into Graphics and is never deleted.

Tests: `tools/test-auto-bins.js`, 73.

## Smart Nest (`commands/Smart Nest.jsx`)

Every selected timeline clip becomes its own nested sequence, named after the clip, collected in a root `Smart Nest` bin. Linked AV pairs selected together go into one nest. Duplicate names get ` 2` / ` 3`. Nothing outside the selection is touched.

Probed recipe (26.2.2) — these facts contradict the docs and intuition:

- `Sequence.createSubsequence(ignoreTrackTargeting)` builds from the **sequence IN/OUT range on all tracks**. The selection plays no role. The command sets in/out per clip group and restores them (unset in/out reads as `-400000` s ticks / `-101606400000000000`; restoring writes that sentinel back).
- The nest lands in the root as `<seq>_Sub_NN`, mirrors track structure, keeps source in/out, trims, and effects.
- Foreign clips inside the range are removed with `trackItem.remove(false, false)` — non-ripple. A bare `remove()` throws.
- Empty tracks are dropped via QE `removeEmptyAudioTracks` / `removeEmptyVideoTracks`; one audio and one video track always survive.
- QE sees a sequence only while it is `proj.activeSequence` (fresh subsequences are invisible to `qe.project.getSequenceAt/ItemAt`). `proj.activeSequence` is writable both ways.
- `overwriteClip(projectItem, time, vTrack, aTrack)` — 4-arg form. `-1` silently fails. Placing a sequence auto-places one item of the other media type; the command aims it at a track empty in the clip's range and deletes it right after (name + start match). When every track of the other type is busy, a scratch track is added: QE `addTracks(videoCount, audioCount)` **inserts at index 0** — identify the new track by diffing per-track clip signatures, never by position. Scratch is removed only when empty.
- Rename **before** `overwriteClip`. Renaming a sequence that already has placed instances spawns same-named copies.
- `nest.name = x` syncs with `projectItem.name`. `moveBin(bin)` moves sequence items. `setSelection([trackItem…])` works. `ti.getLinkedItems()` returns counterparts or `null`. `openSequence(sequenceID)` works; `openSequence(nodeId)` returns false. `ProjectItem.setName` does not exist.

Half-selection (video-only or audio-only of a linked pair): the auto-item cleanup scans **only the one explicit track** the auto item was aimed at. The unselected half lives on a different track and can never match.

Smart Bins treats the `Smart Nest` bin as an inbox, so each run starts from a clean inbox.

Tests: `tools/test-smart-nest.js`, 66.

## Unnest (`commands/Unnest.jsx`)

Inverse of Smart Nest: for each selected nested-sequence clip, the nest's own clips are rebuilt into the parent at the instance's position; the instance is removed. The nest sequence stays in the project. **Silent about fidelity losses** — timeline effects/keyframes and speed do not transfer (user decision; the only fidelity-preserving path is UXP `createCloneTrackItemAction`).

Probed recipe:

- A nest instance declares itself only via `projectItem.isSequence()` (a function). `projectItem.type` is 1 for sequences too. `getSequence()` does not exist in CEP. Resolve the nest Sequence by matching `projectItem.nodeId` against `app.project.sequences[i].projectItem.nodeId`.
- Instance inPoint/outPoint are nest-relative ticks. Mapping: `target = instStart + (srcStart − instIn)`; nest video `i` → parent `vIdx+i`; nest audio `j` → parent `aIdx+j`.
- Nest duration is the max clip end over its tracks. `seq.end.ticks` reads as NaN on 26.2.2.
- Writing inPoint/outPoint on a nest instance **refits content into the unchanged span** (a silent speed change). `duration != out−in` is the retime/reverse discriminator; such instances are skipped.
- Rebuild: `projectItem.setInPoint(sec, 4)` + `setOutPoint(sec, 4)`, then `seq.overwriteClip(pi, targetSec, vTrack, aTrack)`. `setInPoint(-1, 4)` resets. `projectItem.inPoint`/`outPoint` are not readable on 26.2.2.
- `overwriteClip` of a sequence always auto-places an audio half; it is linked and removed together with the video half.
- A UI-nest (right-click > Nest) of video-only content has **no linked audio half** while the nest still keeps an empty audio track. Empty nest tracks are skipped before the track-base checks.
- Trimmed (edge-dragged) instances are supported; constituents clamp into the window at the projectItem level.
- ES3: plan keys are `sIn`/`sOut` — `in`/`out` are reserved words.

Guard rails: nothing foreign may overlap the target ranges on the target tracks. Partial placement rolls back the placed clips and keeps the nest. Instance halves are removed by name+span signature (reference equality of trackItems is unreliable). A same-named twin on another track is never touched.

Tests: `tools/test-unnest.js`, 62.

## Remove Transitions (`commands/Remove Transitions.jsx`)

On every track that has at least one selected clip, every video or audio transition whose span intersects a selected clip's span is removed. Per-track scoping. Locked tracks skipped. No selection → `{ok:false}`.

Probed recipe:

- `track.transitions` exists on every DOM track. Items expose `start.seconds` / `end.seconds` / `name` / `remove`.
- `transition.remove(true, true)` deletes the transition and leaves every clip span byte-identical. `remove()` requires exactly two arguments. The command uses `(true, true)` and falls back to `(false, false)` on throw.
- Iterate backward (`k = numItems-1 → 0`). After the walk, re-read the live count; a silent no-op is a failure.
- `track.isLocked` is a **method** on 26.2.2.
- `clip.components[i].remove` is `undefined` on 26.2.2 — kills any "remove as effect" fallback.
- `project.createNewSequence(name, id)` opens the modal New Sequence dialog on 26.2.2 and blocks `evalScript`. Avoid it.

Every `remove()` is its own undo step (no `beginTransaction` on 26.2.2).

**No mock suite yet.** Live-verified twice. See open items.

## Close Gaps (`commands/Close Gaps.jsx`)

On every unlocked track that has at least one selected clip, every gap **between** clips is closed. The first clip anchors the walk (a head gap stays). Each selected track closes independently. Linked tracks are untouched unless they have their own selection. Overlaps are left as is and reported.

Probed recipe:

- `trackItem.move(Time)` on 26.2.2 is a **relative shift** (`start += arg`, `end += arg`). The command passes the negative gap delta and verifies the resulting span by re-reading `track.clips[i]`. The move does not ripple.
- `getLinkedItems()` returns `null` for clips without counterparts.
- `seq.selection` READ throws. Selection is `clip.isSelected()`.
- No QE DOM and no `createNewSequence` involved.

Transitions at moved boundaries are not adjusted. One undo step per moved clip.

Tests: `tools/test-close-gaps.js`, 34.

## Remove Effects (`commands/Remove Effects.jsx`)

For every selected clip (video and audio) all injected effects are removed. Fixed components (`AE.ADBE Opacity` / `AE.ADBE Motion`) survive. Locked tracks skipped. No selection → `{ok:false}`.

Probed recipe:

- QE `clip.removeEffects()` is the only removal path. DOM `clip.components[i].remove` is `undefined` on 26.2.2.
- `removeEffects()` keeps the fixed components. 26.x can emit new-style match names (`AE.Impact_Blur_FX` for a Gaussian Blur) — never hardcode match-name expectations.
- `component.name` and `component.enabled` are `undefined` on 26.2.2. Only `matchName` identifies a component.
- The QE clip is found by matching `start.ticks` (half-frame epsilon) and skipping non-Clip items. QE items include gaps. The name cross-check is the second guard.
- Audio clips use the same QE path (`getAudioTrackAt`). The audio side is typeof-guarded. **No audio clip existed in the probe project — unverified live.**

One undo step per clip.

Tests: `tools/test-remove-effects.js`, 35.

## Commands-pack installer

`dist/EffectsFinder-Commands.exe` — external since 2026-11-18. Sources, manifests, and build scripts are not in this repository.

Payload: every `com.effectsfinder/commands/*.jsx` embedded byte-exact (BOM included, base64) into a generated `Payload` class, compiled with the OS `csc.exe` (C# 5). Installs into `%APPDATA%\EffectsFinder\commands\` — the user folder, not the extension folder (a write inside a signed ZXP breaks the signature).

CLI: `--install`, `--uninstall`, `--data <folder>`. Exit 0 ok / 1 errors / 2 usage. An existing file with different bytes is backed up to `commands-backup/<yyyy-MM-dd HH.mm.ss>/`. Uninstall removes only the pack's own filenames. Plugin presence is a warning, not a blocker.

No version anywhere — not in the UI, the CLI, or the filename. English-only UI. Dark theme matching `css/style.css`.

After changing a command's first `//` description line: rebuild the installer manually and re-sync the user folder via the installer CLI.

## Tests and deployment

```powershell
node tools\test-smart-bins.js         # 189
node tools\test-auto-bins.js          # 73
node tools\test-smart-nest.js         # 66
node tools\test-close-gaps.js         # 34
node tools\test-remove-effects.js     # 35
node tools\test-unnest.js             # 62
```

Deployment targets:

| Target | Path | Restart |
|---|---|---|
| Repo built-ins | `com.effectsfinder/commands/*.jsx` | n/a |
| Installed extension | `%APPDATA%\Adobe\CEP\extensions\com.effectsfinder\commands\` | none (re-read at call time) |
| User folder | `%APPDATA%\EffectsFinder\commands\` | none |

Never copy a `.jsx` into the tree wholesale — diff it first.

## Open items

- `tools/test-remove-transitions.js` does not exist. The command is live-verified twice; every other command has a mock suite.
- Remove Effects audio side: unverified live (no audio clip in the probe project).
- Unnest: live e2e with a real A/V nest, including independently trimmed halves, is pending. Also worth probing: whether the auto audio half appears when the nest already has real audio content.
- `qe.project.getSequenceAt(i)` on 26.2.2 (hetpatel-11 report): if open non-active sequences are addressable, future commands can stop switching `proj.activeSequence`. Probe must cover `numSequences` over-reporting, "Unknown error exception" on some indices, and never-opened sequences staying invisible.
- Backlog, each needs a live probe before implementation: Slip/Slide trims (QE `roll`/`slide`/`slip`, `[needs live probe]`), Speed/Reverse (API-locked in leancoderkavy's ledger; conflicts with IsaiahDupree's claims — expect a refusal path).
- Older live-confirmations from 2026-11-06 (mixed-folder mirror in the window UI, SFX for short audio) were superseded by later redesigns; do not reopen them as tickets.
