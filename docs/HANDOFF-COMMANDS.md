# EffectsFinder — handoff: the command scripts (current state)

> **Version 0.8.7 (2026-11-15).** No command-script changes; version bump
> only after the settings-panel restyle (see docs/HANDOFF.md, the
> 2026-11-15 entry). The commands-pack installer payload still embeds
> 0.8.6 until the next `build-commands-installer.ps1` run.

> **2026-11-14.** Both clip-matcher copies fixed (AUDIT-COMMANDS.md §2.2,
> together with the primary source — docs/HANDOFF.md, the 2026-11-14
> entry). `Remove Effects.jsx`: `RE_TICKS_EPS = 5080320` was commented as
> "20 ms" but equals 20 µs (1000× off; 20 ms = 5 080 320 000 ticks) —
> the window was accidentally strict; `reQeClipAt(qeTrack, startTicks,
> epsTicks)` now takes the caller's tolerance and the run computes
> `reHalfFrameTicks = EF_frameSeconds(reSeq) * EF_TICKS_PER_SECOND / 2`
> right after the active-sequence guard (both helpers are ppro.jsx
> globals visible to commands through the same eval engine — the recipe
> `EF_selectedClips` already uses). `Smart Nest.jsx`: `SN_START_TOL
> = 0.02` was a real 20 ms — at ≥50 fps the auto-item cleanup (:385)
> could delete a same-named flash-frame neighbour and the placement
> verify (:599) could accept it; it is now computed from the sequence
> after `snSeq` resolves (`EF_frameSeconds(snSeq) / 2`, under half a
> frame — neighbours never start closer than a full frame). Pinned by
> `tools/test-remove-effects.js` and `tools/test-smart-nest.js`
> (60 fps one-frame-apart twin cases; the harnesses inject a mirroring
> `EF_frameSeconds` and mock sequences carry `timebase`).

> **Version 0.8.6 (2026-11-12).** No command-script changes; see
> docs/HANDOFF.md, the 0.8.6 entry (plugin-side hotkey reliability fixes
> and the version renumber across the tree).
> **Version 0.8.5 (working tree).** Split from the single-file handoff on
> 2026-11-12: this file briefs the **command scripts**
> (`com.effectsfinder/commands/*.jsx`), their live-probed Premiere recipes,
> tests, deployment and the commands-pack installer. The plugin itself —
> shell exe, CEP bundle, host script, command-mode UI, bridge/MCP tooling —
> is briefed in **docs/HANDOFF.md** (same folder); `docs/README.md` is the
> Russian user/dev documentation; `docs/COMMANDS.md` is the Russian
> "what each command does" guide. The original handoff's § numbering is
> preserved: §2.6 (the command-script half), §2.8–2.12 and §2.14–2.15 live
> here; §1–§7, §8–§9 and §2.13 live in HANDOFF.md. A bare § reference may
> point into either file.
> 2026-11-12: the **commands-pack installer** landed (§2.15) —
> `dist/EffectsFinder-Commands.exe` built by
> `scripts/build-commands-installer.ps1` from `scripts/CommandsInstaller.cs`
> (+ PerMonitorV2 manifest); dark GUI (the plugin's own theme since
> 2026-11-12, before that PI-Desktop) with expandable two-line
> rows, 7+13+7 chevron strip, app icon, no version anywhere (UI, CLI or the
> exe filename), English-only UI; installs/updates/removes the command pack
> over an installed plugin without touching the extension folder. Smart
> Bins.jsx desc line trimmed (sub-folder enumerations removed; behavior
> unchanged, 189 tests green) and redeployed hot; synced to
> `%APPDATA%\EffectsFinder\commands` via the installer CLI; installer
> payload rebuilt (old desc verified absent from the exe bytes, new
> present).
> 2026-11-09 (three batches): the live-probed `Close Gaps` (§2.11)
> and `Remove Effects` (§2.12) commands — both deployed to the installed
> extension and verified net-zero through the bridge; `Remove Transitions`
> (§2.10) — it implements the command once deferred as `Clear`; and the
> **`Unnest` command** (§2.14 — the Smart Nest inverse, silent-fidelity
> rebuild per user decision; the first live run refused a UI-nest
> video-only instance, fixed and re-verified the same day; tests 62/62; the
> user's real nest dissolved in place and left there). The same days also
> brought the Smart Bins `сфх` decisive token + the `3. Audio Extracted`
> sub-bin, the `перебивка` and `matte`/`матте` graphics keywords and the
> Smart Nest inbox rule (§2.6, §2.8); the command-adjacent `ppro.jsx` audit
> fixes (the `listKind` empty-enumeration guard, the 180 s ceiling) are
> logged in HANDOFF.md §2.13. The leancoderkavy field reports and the
> command backlog (Unnest, Slip/Slide, Speed/Reverse) live in §7 of
> `docs/PREMIERE-API-NOTES.md` and §C below.
> 2026-11-08 fix: imported MOGRT items classify via their
> `.aegraphic` media path (`isMGT` is absent on Premiere 26.2.2); in Auto
> Bins the "Motion Graphics Template Media" folder sorts like any other
> folder and is never deleted (inbox deletion is Smart Bins-only); Smart
> Bins' `orgBaseName` media-path fallback typo fixed (§2.8).
> 0.8.3 (2026-11-06) introduced the commands: `Smart Bins` (renamed from
> `Organize`) sorts project sources into numbered category bins; `Auto
> Bins` sorts them by file extensions into unnumbered bins; `Smart Nest`
> (2026-11-08, §2.9) nests every selected clip into its own named nest;
> `Remove Transitions` (2026-11-09, §2.10) removes the transitions that
> touch the selection.
> Language: command status messages are English (HANDOFF.md §2.3); the
> Russian keyword literals inside Smart Bins/Auto Bins are data, not UI.
> 2026-11-12: **Smart Bins self-healing removed** (user rule —
> "после сортировки в папки скрипта файлы внутри этих папок не должны
> пересортировываться"): `orgReFileCategoryBins`/`orgReFileSubBins` deleted;
> only items outside the script's bins (project root + the three inboxes)
> are sorted, everything already inside a category bin or service sub-bin
> stays exactly where it is. Auto Bins keeps its self-healing. Tests
> flipped to stay-put assertions, count unchanged (189/189); deployed hot.
## 2. The command scripts (original § numbering preserved)

### 2.6 What 0.8.3 changed — Smart Bins / Auto Bins (2026-11-06)

> The command-mode UI and the host plumbing (`listCommands`/`runCommand`,
> `EF_extFolder`, the live hotfixes) are briefed in **HANDOFF.md §2.6**;
> this section is the command scripts themselves. The ExtendScript facts
> discovered by those hotfixes are restated in §A below.

**Built-in `commands/Smart Bins.jsx`** (renamed from `Organize.jsx` on
2026-11-06 — same behavior, first-line description updated, status messages
still say "Organized:"; mock command lists and the `ppro.jsx` doc-comment
example updated to match; UTF-8 **with BOM** — Cyrillic keyword literals
inside):

* **Bins**: the six flat category bins `0. Sequences`, `1. Video`,
  `2. Graphics`, `3. Images`, `4. Audio`, `9. Other` (user decisions: Other is
  9, categories are English, dot format "N. Name" — "\" is not a bin-name
  element and the user chose ". " over nesting) with the seven service sub-bins:
  `1. Aep`/`2. Mogrt` in `2. Graphics`, `1. Music`/`2. SFX`/`3. Audio
  Extracted` in `4. Audio`, `1. Nested Sequences`/`2. Premiere Items` in
  `9. Other`. **All thirteen bins
  always exist after a run**, even when empty (`orgEnsureAllBins()` runs after
  the main pass; a failed creation is reported as an error).
* **Classification order**: sequence → `0. Sequences` (name
  `Nested Sequence…`/`Вложенная последовательность…` →
  `9. Other/1. Nested Sequences` — user chose **by name**); native
  `isAdjustmentLayer()` → `9. Other/2. Premiere Items`; **no extension at
  all** (checked before the keyword scan — a "Legacy Title 01" is a premiere
  item, not a graphic) → `9. Other/2. Premiere Items`; audio extension → the
  audio cascade below; graphics keyword (RU+EN list, incl. `packshot`,
  `перебивка`, `matte`/`матте` — added on user request; the extensionless
  native "Color Matte" stays a premiere item — the no-extension check runs
  before the keyword scan) or
  `.aep`/`.aepx`/`.mogrt` → Graphics (`.aep`/`.aepx` → `1. Aep`, `.mogrt` →
  `2. Mogrt`, keyword-matched renders keep the `2. Graphics` root);
  video/image extensions → Video/Images; unknown extensions (.prproj, .txt)
  → `9. Other` root. The extension comes from the item name, falling back to
  the media path (renamed items). Matching is token-based (`orgTokens`):
  latin words match whole or with a plural/digit tail (`hits`, `whoosh01`),
  russian markers are stems matched by token prefix («музык» →
  музыка/музыки); both the item name and the media file name are checked.
* **Audio cascade** (`orgAudioSub`, ordered and mutually exclusive — the
  masks never intersect; duration is not read at all):
  1. "audio extracted" in the item name or the media base (Premiere's
     "Extract Audio" output, `Clip_Audio Extracted.wav`) →
     `4. Audio/3. Audio Extracted` — a structural marker that beats every
     name mask (2026-11-09 user request; the two name parts are checked
     separately, so they cannot fuse across the boundary);
  2. voice/spoken markers (voice, озвучка, интервью…) → `4. Audio` root —
     spoken beats every name mask ("Интервью - Иван" stays in the root, not
     Music, user decision);
  3. decisive sfx tokens — sfx/fx/snd and сфх (also as a token prefix:
     `SFX_Whoosh_01`, `90_FXRiser_02`, `сфх01`), "sound effect(s)", "sound
     fx", effect/эффект → `4. Audio/2. SFX` whatever else the name says
     (сфх added 2026-11-09 by user request);
  4. music — the `X - Y` dash mask (either order) or music markers (feat.,
     remix, radio edit, genres, bpm, ncs/no copyright/royalty free, музыка,
     песня, минус…) → `4. Audio/1. Music` (the dash mask beats bare effect
     words — "Imagine Dragons - Thunder" stays music, user decision);
  5. bare effect words (whoosh, impact, riser, взрыв, переход…) →
     `4. Audio/2. SFX`;
  6. rest → `4. Audio` root.
  The old 15-second duration rule is **removed** (2026-11-06 user request —
  short voice recordings kept landing in SFX);
  `ORG_SFX_SECONDS`/`isShort`/`orgDurationSeconds` are deleted.
* **Folders**: homogeneous (all leaves one category) move whole — and if all
  files of the folder share one non-empty service sub-bin, the folder goes
  straight into it (all-music → `1. Music`, all-aep → `1. Aep`, all nested →
  `1. Nested Sequences`; all-audio but mixed music/sfx → the `4. Audio` root;
  a mixed aep+mogrt folder → the `2. Graphics` root). Mixed categories → the
  original goes to the **majority** category (tie: Video → Graphics → Images
  → Audio → Sequences → Other), every other category gets a **mirror bin**
  with the same name holding just its files, relative subfolder structure
  preserved (mirrors get no per-file sub-routing — grouping preserved).
  Mechanics: `ORG_SUB_BINS` maps routing keys to `{cat, name}` (+ `keepAll`);
  `orgLeafDestBin`/`orgSubBin` route every leaf;
  `orgAnalyzeBin`/`orgMoveWholeBin`/`orgSplitMixedBin` do the folder cases.
  The **report** shows subtotals: `Graphics 5 (Aep 2, Mogrt 1)`,
  `Other 3 (Nested 1, Premiere 2)` next to the audio ones.
* **No re-sorting inside the script's bins** (user rule, 2026-11-12 —
  "после сортировки в папки скрипта файлы внутри этих папок не должны
  пересортировываться"; replaces the former self-healing): **only the six
  category bins have special treatment** — their contents (and the service
  sub-bins' contents) are never touched at all; a misfiled item stays where
  the previous run left it. The former `orgReFileCategoryBins` +
  `orgReFileSubBins` pair was deleted. Every other bin — including bare
  "0".."9" — is a user bin sorted like any folder. Empty bins are left
  alone. Auto Bins keeps its own self-healing (§ below).
* **No legacy-name migrations** (user rule — "миграция старых имен вообще не
  нужна в скрипте"): three were briefly added and removed the same day
  (2026-11-06) — a migration from the first build's nested bins
  (`0` → `Sequences`) into the flat ones, `orgMigrateLegacySfx`/
  `orgMigrateLegacySubBin`/`ORG_SFX_LEGACY_BIN` (an old-scheme
  `4. Audio/SFX`), and the old-cased sub-bin names (`1. Nested sequences`/
  `2. Premiere items`). Old-named bins are user bins — never touched,
  contents included. Renaming bins = just change the constants.
* **Plugin inboxes — the only exceptions to "nothing is ever deleted"**
  (shared `orgDeleteEmptiedInbox` + `deleteBin()` guards: a failed move keeps
  the bin and is reported; a bin holding nothing is left alone):
  * **MotionBro** (`ORG_SFX_PACK_BINS`/`orgIsSfxPackBin`): the Motion Bro
    plugin creates a root bin named "MotionBro"/"Motion Bro"
    (case-insensitive) and drops its imports there (745 audio files in the
    free pack, all named `Author - Category - Sound - N` — they dash-match
    the music mask, so the whole inbox used to land in `1. Music`). All audio
    inside goes to `4. Audio/2. SFX/<bin name>/<original subfolders>`
    whatever its name says (location beats the masks — pack context flows
    through `orgCollectLeaves(bin, relPath, out, inKind)` /
    `orgAnalyzeBin(bin, inKind)` and forces `sub='audio_sfx'`), other items
    to their categories the same way. Once
    everything moved out without errors, the empty inbox is deleted via
    `ProjectItem.deleteBin()` (deletes contents too — it only runs on a bin
    with no leaf items left; verified against ppro-scripting.docsforadobe.dev:
    returns 0 on success). Deletion is a user decision — otherwise the plugin
    recreates the bin and duplicates pile up. A MotionBro bin nested inside
    another user folder only forces the sfx classification (no
    extraction/deletion); the containing folder sorts by the normal
    whole/mirror rules.
  * **Smart Nest** (`ORG_NEST_INBOX_BINS`/`orgIsNestInboxBin`, added
    2026-11-09 by user request — "те же правила, что и для MotionBro"): the
    Smart Nest command (§2.9) creates a root bin named `Smart Nest`
    (case-insensitive match) and drops the nests it made there — renamed
    after their clips, so by name alone they would classify as plain
    `0. Sequences`. The extraction (`orgExtractInboxBin(bin, inKind)`,
    shared with MotionBro — the boolean `inPack` flag became the kind
    string `''`/`'sfx'`/`'nest'`) moves every leaf to its category with the
    `<bin name>/<original subfolders>` namespace, and `inKind='nest'` forces
    any sequence inside to `9. Other/1. Nested Sequences/Smart Nest/…`
    whatever the nest is renamed to (location beats the name). Same
    deletion/retention guards as MotionBro; a nested Smart Nest bin only
    forces the nest classification.
  * **Motion Graphics Template Media** (`ORG_MGT_MEDIA_BINS`,
    `orgExtractMgtMediaBin`): Premiere auto-creates this root bin when a
    .mogrt template uses external media. Everything in it goes **flat** (no
    subfolder structure) into `2. Graphics/2. Mogrt` next to the .mogrt
    files (user decision — Graphics, not Video), and the emptied bin is
    deleted. Premiere recreates the bin when a template needs media again;
    the next run appends into the same `2. Mogrt`. **`2. Mogrt` carries
    `keepAll: true` in `ORG_SUB_BINS`** — a leftover of the removed
    self-healing pass (`orgReFileSubBins` used it to skip evicting the
    non-mogrt media, mp4/png/wav, that legitimately lives there); with the
    re-file gone (2026-11-12) the flag is inert but kept as documentation
    of intent. Bin-name matching is generalized:
    `orgBinNameIn(bin, list)` serves both inbox families.
* **Tests**: `tools/test-smart-bins.js` — **189**, against the shared mock
  (`tools/mock-host.js`; the mock + `main.js mockCall` also answer
  `listCommands`/`runCommand`, so the demo mode works). 2026-11-06 count
  evolution: 75 → 116 (sub-bins + audio masks) → 144 (MotionBro) → 153
  (MGT Media) → 146 (the temporary migration tests removed together with the
  migrations) → 150 (imported-mogrt coverage) → 162 (2026-11-09: the
  `сфх` decisive token + the `3. Audio Extracted` sub-bin — cascade step 1,
  self-healing, whole-folder routing, the 7th sub-bin in the skeleton check;
  the same day the `перебивка` graphics keyword joined without a count
  change) → **189** (the Smart Nest inbox — extraction with the namespace,
  renamed-nest forcing, case insensitivity, failed-move retention, the
  nested-bin case, re-created-bin append, empty-bin guard) → still **189**
  (2026-11-12: self-healing removed — the healing tests flipped to
  stay-put assertions, one assert per old assert, count unchanged).
  Coverage: the audio cascade, both sub-bin families,
  whole-folder sub-routing, the no-re-sort rule, all three inboxes (extraction with
  structure, deletion, re-import accumulation, case insensitivity,
  failed-move retention, nested-bin behavior, idempotency, flat MGT pour,
  no-eviction re-run, re-created-bin append); the mock gained a `deleteBin`
  matching the real API semantics (empty sub-bins are removed with the bin,
  leaf items block it).

**Built-in `commands/Auto Bins.jsx`** (new 2026-11-06; UTF-8 **with BOM**):
the same mechanics as Smart Bins (flat bins, safe re-runs, whole-folder/mirror
split, self-healing, all bins created even when empty) with dumb
extension-only classification and **unnumbered** bins: `Video`, `Audio`,
`Images`, `Graphics`, `Sequences` (not nested), `Nested Sequences` (by name),
`Premiere Items` (adjustment layers, color mattes — also anything with no
extension at all), `Other` (unknown extensions like .prproj). No keywords, no
duration, no music mask; the extension falls back to the media file name for
renamed items. Numbered Smart-Bins bins count as user bins for Auto Bins and
vice versa — the last command run defines the layout. Tests:
`tools/test-auto-bins.js` — **73** (62 at introduction; 63 → 73 with the
mogrt fix, §2.8; both suites run against the same mock).

**Deployment** (2026-11-06): command files are deployed to the installed
extension (unsigned user-location copy at
`C:\Users\k0v3R\AppData\Roaming\Adobe\CEP\extensions\com.effectsfinder`) —
`Organize.jsx` removed, `Smart Bins.jsx` + `Auto Bins.jsx` copied in; the
%20-fixed `ppro.jsx` (hotfix 4) is deployed too. Command files are read fresh
at call time; the running Premiere keeps the old host script in memory until
one full Premiere restart (see the §8 note in HANDOFF.md).

**Done (was deferred as `Clear`)** — implemented 2026-11-09 as the
`Remove Transitions` command (user-named), see §2.10 for the live-probed
recipe. The old "read-only blocker" note turned out to be stale: the
removal API always existed as the undocumented
`track.transitions[i].remove(bool, bool)` on the DOM track (the official
docs still have no TrackTransition class — the collection itself remains
undocumented).

### 2.8 MOGRT detection fix (2026-11-08)

* Bug: imported `.mogrt` items landed in **Other** (Auto Bins) / "9. Other"
  (Smart Bins). Premiere strips the `.mogrt` extension from the project item
  name on import; `getMediaPath()` points at the unpacked cache
  `…\Motion Graphics Template Media\<uuid>\<name>.aegraphic`, and `aegraphic`
  was in no extension map (`abClassify` fall-through → `AB_CAT.OTHER`). A
  live probe (bridge mailbox, Premiere 26.2.2) also showed `ProjectItem.isMGT`
  is **absent** on this build (`typeof` → undefined) despite the pymiere
  docs, so it cannot be the primary signal.
* `commands/Auto Bins.jsx`: new `abIsMogrt(item)` (guarded `item.isMGT()` when
  the API appears, fallback to the media-path extension `mogrt`/`aegraphic`)
  checked in `abClassify` before the extension maps → **Graphics**. The
  Premiere "Motion Graphics Template Media" folder gets no special casing
  (user decision 2026-11-08): at the root its mogrt leaves make it
  homogeneous → it moves whole into Graphics as a subfolder and is **never
  deleted** — inbox extraction/deletion is Smart Bins-only behavior; a
  folder buried inside a category bin is left alone like any user sub-bin.
  An initial version of this fix extracted the inbox flat into Graphics and
  deleted it — rolled back on the user's instruction the same day.
* `commands/Smart Bins.jsx`: new `orgIsMogrt(item)` → `2. Graphics/2. Mogrt`
  in `orgClassify` (also catches the empty-extension case that previously
  went to `other_premiere`). Plus a pre-existing typo fix in `orgBaseName`:
  `String(p == null ? '' : s)` → `'' : p`; the old code returned the string
  `"undefined"`, silently breaking **every** media-path extension fallback in
  Smart Bins (no test covered that path; the mogrt case exposed it).
* Tests: `tools/test-auto-bins.js` 63 → 73 (mogrt via isMGT, via `.aegraphic`
  media path, mogrt-media folder at the root moves whole into Graphics and
  survives re-runs, buried folder left untouched; the mock `leaf` gained
  `opts.mogrt`); `tools/test-smart-bins.js` 148 → 150 (imported mogrt →
  "2. Graphics/2. Mogrt").
* Verified live via the bridge probe: the two real mogrt masters
  ("[Toko] Text Message_05", "Сибур Титр") were extracted from the inbox into
  Graphics ("Sorted: … Graphics 3 …"); the user undid the run (Ctrl+Z) and
  re-runs the command from the UI themselves. Deployed via `install.ps1`
  (commands are re-read at call time — no Premiere restart needed).

### 2.9 Smart Nest command (2026-11-08)

* New built-in command `commands/Smart Nest.jsx` (UTF-8 with BOM, ES3):
  every selected timeline clip becomes its own nested sequence, named after
  the clip, all nests moved into a `Smart Nest` bin at the project root
  (get-or-create). Linked AV pairs selected together go into one nest;
  duplicate clip names get ` 2`/` 3` suffixes (checked against the bin's
  children and the current run). Nothing outside the selection is touched.
  2026-11-09: Smart Bins treats that bin as an inbox (§2.6) — nests are
  extracted into `9. Other/1. Nested Sequences/Smart Nest/…` and the emptied
  bin is deleted, so each Smart Nest run starts from a clean inbox.
* The recipe is entirely live-probed on Premiere 26.2.2 (bridge mailbox,
  2026-11-08) — every fact below differs from what the docs or intuition
  suggest:
  - `Sequence.createSubsequence(ignoreTrackTargeting)` builds the nest from
    the **sequence IN/OUT range on all tracks** — the selection plays no
    role (verified: with garbage in/out the subsequence copied the whole
    sequence, with in/out set it grabbed every clip overlapping the range on
    every track, selected or not; `true`/`false` made no difference). So the
    command sets in/out per clip group and restores them afterwards (unset
    in/out reads as `-400000 s` ticks `-101606400000000000`; restoring writes
    that sentinel back).
  - The nest lands in the project root as `<seq>_Sub_NN`, mirrors the track
    structure, and its clips keep source in/out, trims and effects.
  - Foreign clips inside the nest's range are removed with
    `trackItem.remove(false, false)` — a non-ripple delete (probed signature:
    `remove()` and `remove(false)` throw "Not Enough Parameters").
  - Empty tracks are dropped via QE `removeEmptyAudioTracks` /
    `removeEmptyVideoTracks`, but **one audio and one video track always
    survive** (Premiere minimum; `removeAudioTrack` no-ops on the last one).
  - QE sees a sequence only while it is `proj.activeSequence` (fresh
    subsequences are invisible to `qe.project.getSequenceAt/ItemAt`), and
    **`proj.activeSequence` is writable both ways** — the command switches
    to the nest, strips empty tracks, and switches back (verified restored).
  - Placing a sequence via `overwriteClip` auto-places one item of the other
    media type (even from an empty track). The full 4-arg form
    `overwriteClip(projectItem, time, vTrackIndex, aTrackIndex)` sends it to
    an explicit track; `-1` silently returns `false` (no placement), an
    out-of-range index also fails. The command aims the auto item at a track
    that is **empty in the clip's range** and deletes it right after
    (name + start match, `remove(false,false)`), so a music bed survives
    (verified live). When every track of the other media type is busy in the
    range, a **scratch track** is added for the auto item and removed again
    after the placement: QE `addTracks(videoCount, audioCount)` (live-probed
    signature) — **it inserts the new track at INDEX 0, shifting the
    existing ones down**, so the new track is identified by diffing per-track
    clip signatures, never by position (the first attempt assumed
    append-at-end and clobbered a shifted track — caught by the live test on
    2026-11-08, fixed, re-verified live: all four busy tracks kept their
    exact content, the count was restored). The scratch is removed only when
    it is empty (track removal deletes its clips). A clip is skipped with an
    honest message when foreign clips overlap a linked pair's union range,
    or when the scratch track cannot be added/identified.
  - Renaming a sequence that **already has placed instances** spawns a
    same-named copy in the container (probed: run 1 left `Temp 1_Sub_01`/
    `_Sub_03` orphans at the root); renaming **before** placement is clean.
    The rename is therefore done before `overwriteClip`, and the name is
    read back because Premiere silently suffixes it when the target name
    already exists in the container.
  - `nest.name = x` syncs with `projectItem.name`; `moveBin(bin)` moves
    sequence items; `setSelection([trackItem…])` works (per-item
    `setSelected` needs more args — "Not Enough Parameters");
    `ti.getLinkedItems()` returns the linked counterparts (null when none);
    `openSequence(sequenceID)` works, `openSequence(nodeId)` returns false.
  - `ProjectItem.setName` does not exist; `name` is read/written as a
    property.
* Tests: `tools/test-smart-nest.js` — **63/63** (guards, single clip, linked
  AV → one nest, two clips → two nests, duplicate-name suffix, music bed
  survives and is not sucked into the nest, auto-item cleanup, scratch track
  on a fully busy range with the insertion shift, scratch-add failure →
  honest skip, scratch video track for a busy video range, existing bin
  reuse, in/out restore, heuristic fallback when `getLinkedItems` is
  absent/throws, foreign-overlap skip; since 2026-11-09 also video-half-only
  and audio-half-only selections with the linked counterpart intact and
  video-half-only on a fully busy audio range). The mock mirrors the probed
  semantics (range-driven subsequence, non-ripple remove, sticky-one-track
  surgery, auto other-media item on the explicit track, addTracks inserting
  at index 0, writable activeSequence, sentinel in/out).
* Verified live twice through the bridge (`$._EFF_.runCommand('Smart Nest')`
  on the deployed file): both runs created per-clip nests, the wav music bed
  at A0 survived untouched, duplicate names were suffixed, in/out and
  selection were restored. Deployed by direct copy into the installed
  extension's `commands/` (hot — no Premiere restart).
* **Half-selection fix (2026-11-09, user report)**: nesting just the video
  (or just the audio) half of a linked pair deleted the unselected half.
  Root cause: `snCleanupAuto` scanned **every** track of the other media
  type for name+start matches — and the unselected half carries the clip's
  name AND start, identical to the nest's, so it matched and was removed
  instead of the auto-placed item. The AV-both-selected path never hit it
  because both sides were then marked "keep". Fix: the cleanup scans only
  the ONE explicit track the auto item was aimed at (`keepV ? -1 : vIdx` /
  `keepA ? -1 : aIdx`); the unselected half lives on a different track and
  can never match. Grouping needed no change — a linked counterpart merges
  into a group only when it is itself selected, so a lone half nests alone
  (its copy inside the nest is doomed by the `aKeep`/`vKeep = -1` strip).
  Re-verified live on the real linked pair (`Авто.ру Бизнес 16.10.mp4`,
  V0+A0 10.68–127.56): video-half-only → nest on V0, original audio intact
  on A0; audio-half-only → nest on A0, video nest untouched on V0;
  video-half-only with all three audio tracks busy → scratch path, the
  counterpart audio and both wav beds intact, track count restored. 63/63
  mock tests green, `node --check` + BOM OK, redeployed by direct copy.
* Probe scratch was left in the live test sequence (`Temp 1` in
  `premiereproject/EffectsFinder.prproj`) — junk nests live in the
  `SN probe bin`/`Smart Nest` bins; the user rolls the whole probe session
  back with Ctrl+Z. The 2026-11-09 half-selection runs added more junk
  (five test nests in `Smart Nest`, trimmed nest stumps at 10.68–20, wav
  fillers on A1/A2) — same Ctrl+Z rollback.

### 2.10 Remove Transitions command (2026-11-09)

* New built-in command `commands/Remove Transitions.jsx` (UTF-8 with BOM,
  ES3): on every track that has at least one selected clip, every video or
  audio transition whose span intersects a selected clip's span is removed
  (head, joint and tail transitions of the selection). Per-track scoping —
  a transition is only removed when its own track has a selection; locked
  tracks are skipped; nothing else is touched. No selection → honest
  `{ok:false}` (the window stays open, HANDOFF.md §7.9).
* The deferred `Clear` blocker was re-researched on 2026-11-09 (GitHub):
  the only public code anywhere using the removal path is
  leancoderkavy/premiere-pro-mcp (`src/tools/transitions.ts`,
  `TrackTransition.remove(false, false)`, self-described as "pending native
  verification") and the Captioneer "Run Scripts (.jsx)" sample
  `PPro_removeAllTransitions.jsx` (kept at `.zcode/PPro_removeAllTransitions.jsx`;
  it removes ALL transitions in the sequence with `remove(true, true)`).
  The official docs still document no TrackTransition class — the whole
  surface is undocumented.
* Recipe live-probed on Premiere 26.2.2 (bridge mailbox, 2026-11-09):
  - `track.transitions` exists on every DOM track (`numItems` + index
    access); items expose `start.seconds` / `end.seconds` / `name` and
    `remove` (typeof `function`);
  - **`transition.remove(true, true)` deletes the transition and leaves
    every clip span byte-identical** (no ripple, no shift — verified by
    before/after span snapshots); `remove()` requires exactly two
    arguments, a bare `remove()` throws — the command uses `(true, true)`
    and falls back to `(false, false)` on throw;
  - backward iteration (`k = numItems-1 → 0`) avoids index invalidation
    while removing; after the walk the live count is re-read and silent
    no-ops are reported as failures;
  - `track.isLocked` is a **method** on 26.2.2 (`isLocked()`, not a
    property — matches §2.6);
  - `clip.components[i].remove` is **undefined** on 26.2.2 (hetpatel-11
    reported the same for 26.0.2) — irrelevant here (transitions are not
    clip components) but it kills any "remove as effect" fallback idea;
  - **`project.createNewSequence(name, id)` opens the modal New Sequence
    dialog on 26.2.2** and returns `null` when it is cancelled — the first
    probe hung on it twice (evalScript blocks while the modal is up; the
    launcher keeps heart-beating). Avoid it in commands.
  - selection can be driven from script: `trackItem.setSelected(true, true)`
    / `(false, true)` work (refines §2.9: the "Not Enough Parameters" was
    only the 1-arg form; `sequence.setSelection([trackItem…])` also works).
* Verified live through the bridge on the deployed file:
  `runCommand('Remove Transitions')` with no selection → honest guard
  message; then a Cross Dissolve added at the `Temp 1` joint via the
  production QE path, the right clip selected with `setSelected(true,true)`,
  the command run for real → `{ok:true, …Removed 1 transition(s) on 1
  track(s)…}`, `trans=0`, both clip spans intact, the selection preserved
  and then cleared with `setSelected(false,true)`. Net zero on the test
  sequence. Deployed by direct copy into the installed extension's
  `commands/` (hot — no Premiere restart).
* Known limits: every `remove()` is its own undo step (no beginTransaction
  on 26.2.2) — Ctrl+Z rolls back one transition at a time; the command
  says so in its result message.
* Backup zip rebuilt 2026-11-09 on request — **40 files**, includes
  `Remove Transitions.jsx` (see the §4 snapshot line). No mock test suite
  yet (§8 open item).

### 2.11 Close Gaps command (2026-11-09)

* New built-in command `commands/Close Gaps.jsx` (UTF-8 with BOM, ES3): on
  every unlocked track (video or audio) that has at least one selected clip,
  every gap BETWEEN clips is closed — each following clip moves left to butt
  against the previous one. The first clip anchors the walk (a head gap
  stays); each selected track closes independently; linked tracks are never
  touched unless they have their own selection. Overlaps are left as is and
  reported; locked tracks are skipped; no selection → honest `{ok:false}`.
* Recipe live-probed on Premiere 26.2.2 (bridge mailbox, 2026-11-09):
  - **`trackItem.move(Time)` on 26.2.2 is a RELATIVE shift** — `start += arg`,
    `end += arg` (a move to an "absolute" target landed at `start + target`;
    two moves added up). The command therefore passes the negative gap delta
    and verifies the resulting span by re-reading `track.clips[i]`. Negative
    deltas work; the move does not ripple or shift other clips (before/after
    span snapshots byte-identical for the neighbours);
  - `getLinkedItems()` returns null for clips without counterparts;
  - `seq.selection` READ throws `TypeError: undefined is not an object` on
    26.2.2 — selection is detected per clip with `isSelected()` (a function);
    this refines §2.9/§2.10: `setSelection`/`setSelected` write fine, the
    read-back property does not exist;
  - no QE DOM and no `createNewSequence` involved (§2.10 modal-dialog trap).
* Tests: `tools/test-close-gaps.js` — **34/34**; the mock `move` implements
  the probed relative semantics, so the delta math is verified against it.
* Verified live end-to-end through the bridge on `Temp 1`: a 2 s gap opened
  by probe, the deployed command run via `$._EFF_.runCommand('Close Gaps')`
  → `{ok:true, …Closed 1 gap(s) on 1 track(s).…}`, spans byte-identical to
  the original, selection preserved (probe deselected). Net zero footprint.
* Known limits: one undo step per moved clip; transitions at the moved
  boundaries are not adjusted (run Remove Transitions if needed).

### 2.12 Remove Effects command (2026-11-09)

* New built-in command `commands/Remove Effects.jsx` (UTF-8 with BOM, ES3):
  for every selected clip on the timeline (video and audio) all injected
  effects are removed; the fixed components (AE.ADBE Opacity / AE.ADBE
  Motion) survive. Locked tracks skipped; no selection → honest `{ok:false}`.
* Recipe live-probed on Premiere 26.2.2 (bridge mailbox, 2026-11-09):
  - **QE `clip.removeEffects()` is the only removal path** — DOM
    `clip.components[i].remove` is undefined on 26.2.2 (§2.10);
  - removeEffects() strips the injected effects and KEEPS the fixed
    components: probe added a Gaussian Blur (component appeared as
    `AE.Impact_Blur_FX` — 26.x-style match names differ from the classic
    catalogues), then removed it with Opacity/Motion intact — the net-zero
    probe;
  - the QE clip index equals the DOM `track.clips` index (probed
    `getItemAt(1)` hit the second DOM clip); the command cross-checks clip
    names and skips a clip on mismatch;
  - `component.name` and `component.enabled` are **undefined** on 26.2.2 —
    only `matchName` identifies a component;
  - audio clips use the same QE path (`getAudioTrackAt`) but no audio clip
    existed in the probe project — the audio side is typeof-guarded and
    reported when unavailable (**unverified**, §8).
* Tests: `tools/test-remove-effects.js` — **26/26** (fixed-survive mock,
  totals across clips, unselected untouched, locked skip, name-mismatch
  skip, missing QE clip/method, throw, silent no-op).
* Verified live end-to-end through the bridge on `Temp 1`: Gaussian Blur
  added, the deployed command run → `{ok:true, …Removed 1 effect
  component(s) from 1 clip(s).…}`, components back to the fixed pair,
  selection preserved. Net zero footprint.
* Known limits: one undo step per clip.
* **2026-11-10 fix (hetpatel-11 adoption, notes §8):** QE track items include
  GAPS (their live report on 26.0.2: 3 clips + 1 gap = 5 QE items), so the
  old raw-index lookup `getItemAt(reI)` misaddressed on any track with a gap
  before the clip — the name guard then honestly skipped the clip instead of
  cleaning it. The command now finds the QE clip by matching `start.ticks`
  (20 ms epsilon) and skipping non-Clip items — the `EF_qeClipAt` recipe
  from ppro.jsx, as a local self-contained helper; the name cross-check
  stays as a second guard. Mock suite extended with QE gap items — 26 →
  **32/32** (`tools/test-remove-effects.js`). Verified live end-to-end on a
  real gapped track through the bridge (gap + Gaussian Blur behind it →
  `Removed 1 effect component(s) from 1 clip(s)`, net zero; the QE
  enumeration dumped live during the probe: `[Clip@0, Empty@5s, Clip@7s,
  Empty@12s]` — the hetpatel-11 fact confirmed on 26.2.2 first-hand).
  Probe-writing side-note: the e2e probe died three times on
  `var final = …` — an ES3 future reserved word, a parse error no Node
  syntax check catches (§2.6 hotfix 2 again, this time in a throwaway
  probe).

### 2.14 Unnest command (2026-11-09)

* New built-in command `commands/Unnest.jsx` (UTF-8 with BOM, ES3) — the
  inverse of Smart Nest (§2.9): for every selected nested-sequence clip the
  nest's own clips are rebuilt into the parent sequence at the instance's
  position and the instance is removed. **The rebuild is intentionally
  silent about fidelity losses** (per user decision 2026-11-09: timeline
  effects/keyframes and speed do not transfer — the only fidelity-preserving
  path is UXP's `createCloneTrackItemAction`, unreachable from CEP;
  leancoderkavy's own legacy CEP route is the same lossy rebuild, their
  `docs/uxp-unnest-workflows.md` documents the trade-off). The nest sequence
  itself stays in the project (native Unnest parity).
* Recipe live-probed on Premiere 26.2.2 (bridge mailbox, 2026-11-09; probes
  `.zcode/probe/un_probe1/2/2b/un_e2e/un_live.jsx`):
  - a nest instance declares itself ONLY via `projectItem.isSequence()` (a
    function on 26.2.2) — `projectItem.type` is 1 for sequences too, and
    `getSequence()` does not exist in CEP; the nest Sequence object is
    resolved by matching `projectItem.nodeId` against
    `app.project.sequences[i].projectItem.nodeId` (`numSequences` is a
    plain number property);
  - instance inPoint/outPoint are **nest-relative ticks** (fresh instance:
    0 .. nest duration); the mapping is
    `target = instStart + (srcStart − instIn)`, track mapping is
    nest video i → parent vIdx+i, nest audio j → parent aIdx+j (bottom
    layer stays on the instance's track — verified with nest content on v1);
  - the nest duration is the **max clip end over its tracks —
    `seq.end.ticks` reads as NaN on 26.2.2**;
  - **writing inPoint/outPoint on a nest instance REFITS the content into
    the unchanged span (a silent speed change)** — it does not move the
    edges; therefore `duration != out−in` is the retime/reverse
    discriminator and such instances are skipped;
  - rebuild: `projectItem.setInPoint(sec, 4)` + `setOutPoint(sec, 4)` then
    `seq.overwriteClip(pi, targetSec, vTrack, aTrack)` — the placed clip
    carries the exact source in/out (probed: 3601..3603 s → 2 s span,
    in/out read back exactly); a video-only constituent places nothing on
    the audio track; `setInPoint(-1, 4)` resets cleanly
    (`projectItem.inPoint`/`outPoint` are NOT readable on 26.2.2 — only
    writable — so originals cannot be restored);
  - placing a sequence via overwriteClip ALWAYS auto-places an audio half
    (even for an empty-audio nest); it is linked (`getLinkedItems`) and the
    command removes it together with the video half;
  - **a UI-nest (right-click > Nest) of video-only content is different**:
    the instance has NO linked audio half (`getLinkedItems` may even throw)
    while the nest still keeps an empty audio track — the first live run
    refused exactly such an instance ("4K intro - заставка.mov" on Temp 1,
    2026-11-09); the fix: empty nest tracks are skipped BEFORE the
    track-base checks, and when the nest carries no audio content an A/V
    constituent (.mov with sound) is swept off stray audio it may bring;
  - when a nest is named after its own source, the placed constituent
    carries the SAME name+span as the removed instance had — the halves
    sweep excludes freshly placed clips (placedSigs) so it cannot eat what
    it just placed;
  - trimmed (UI-style edge-dragged) instances ARE supported: the mapping
    clamps constituents into the window at the projectItem level;
  - ES3 trap hit again: `in`/`out` are reserved words — plan keys are
    `sIn`/`sOut` (`node --check` does not catch this, §2.6).
* Guard rails (Smart Nest discipline): hard rule enforced — nothing
  foreign may overlap the target ranges on the target tracks (locked
  tracks, missing tracks and retimed nests are skipped honestly); partial
  placement rolls back the placed clips and KEEPS the nest; the instance
  halves are removed by name+span signature matching (reference equality
  of trackItems is unreliable); a same-named twin instance stacked on
  another track is never touched (the sweep is limited to the instance's
  own tracks and the placed ranges).
* Tests: `tools/test-unnest.js` — **62/62** (roundtrip parity, retime skip,
  foreign/locked/capacity skips, not-a-nest/empty-selection refusals,
  trimmed-window clamps, partial-placement rollback, audio-half-only
  selection, two instances in one run, empty nest, unresolved sequence,
  clobber-on-own-track case, **UI-nest video-only instance (the live-run
  refusal case), A/V constituent stray-audio sweep, nest-with-audio-content
  but no audio half → honest skip**, nest stays in project, halves dedupe).
* Verified live end-to-end through the bridge on `Temp 1` (2026-11-09):
  nest instance placed at 10 s, halves selected via
  `setSelected(true, true)`, the deployed command run via
  `$._EFF_.runCommand('Unnest')` → `{ok:true, "Unnested 1 nest(s) — 2
  clip(s) placed…"}`, content parity exact (constituents on v1 at 10..20 s
  with the source in/out 3600..3605 s), auto audio half gone. Net zero.
  Second live run on the user's real nest (UI-nest, video-only, named after
  its source): `{ok:true, "Unnested 1 nest(s) — 1 clip(s) placed…"}`, the
  constituent replaced the instance in place with the nest's source in/out;
  the result was left in place (the user's intended outcome).
* Known limits: one undo step per placement/removal; independently trimmed
  picture/sound halves inside a nest are placed with the shared in/out
  (the shared-window case is the Smart Nest roundtrip norm; disagreeing
  windows inside one pair are unprobed — **no audio-content nest existed in
  the probe project**, audio constituents follow the same probed
  primitives and the mock covers them, but a live audio-nest e2e is still
  pending, §8).

### 2.15 Commands-pack installer exe (2026-11-11)

* New distribution artifact `dist/EffectsFinder-Commands.exe` — a
  standalone installer of **only the commands** over an already-installed
  plugin (user request 2026-11-11: update commands without reinstalling the
  plugin). No plugin files change.
* Build: `powershell -ExecutionPolicy Bypass -File scripts\build-commands-installer.ps1`
  — reads `ExtensionBundleVersion` from the manifest, embeds every
  `com.effectsfinder/commands/*.jsx` byte-exact (BOM included, base64) into a
  generated `Payload` class (temp .cs), compiles with the OS csc.exe
  (`/target:winexe /platform:anycpu /codepage:65001`) together with
  `scripts/CommandsInstaller.cs` (C# 5 — the v4.0.30319 csc accepts no newer
  syntax). Source: `scripts/CommandsInstaller.cs` (installer) +
  `scripts/build-commands-installer.ps1` (build).
* Installs into `%APPDATA%\EffectsFinder\commands\` — deliberately the user
  folder, NOT the extension folder: writing into a signed-ZXP extension folder
  breaks the signature (README "Premiere 26.x и подпись"), while the user
  folder overrides built-ins by name with no list duplicates
  (`EF_collectCommands` dedup, §2.6) and no Premiere restart (commands are
  re-read on every window open).
* Behavior: GUI (checked list + a one-line status, English UI) on double-click;
  CLI `--install` / `--uninstall` (exit 0 ok / 1 errors / 2 usage);
  `--data <folder>` redirects the data dir for testing. An existing file with
  different bytes is backed up to `%APPDATA%\EffectsFinder\commands-backup\<yyyy-MM-dd HH.mm.ss>\`
  before replacement (user edits are never lost); identical files are
  untouched. Uninstall removes only the pack's own file names (so a plugin
  update's built-ins take effect again); foreign user files and backups are
  never touched. Plugin presence is probed via the same roots+marker as
  `EF_extFolder()` (`jsx/ppro.jsx`); missing plugin is a warning, not a
  blocker.
* Verified on 2026-11-11 against `--data %TEMP%` (real %APPDATA% untouched):
  byte-exact SHA1 match for all 7 files incl. BOM; idempotent second run (no
  backup dir); modified file → updated with the old content in the backup;
  uninstall keeps foreign `My Command.jsx`; `commands` replaced by a file →
  exit 1; GUI launches with the correct window title.
* **GUI redesigned to the plugin's own theme** (user request 2026-11-11
  PI-Desktop, then 2026-11-12 re-targeted to the plugin's `css\style.css` —
  one dark field, no brand color except Premiere accent): tokens in the `Ds`
  class — field #191919, text #B4B4B4/#8A8A8A/--faint #6A6A6A, icons
  #A9A9A9/#CFCFCF, row hover #333335, Premiere accent #005cc8 (only the
  primary button and the checked box; hover/press #1668D1/#004EA6),
  separators #2E2E31/#2B2B2E/#333333, shell border
  #303030, status #3FB950/#D9B25C/#F14C4C. All stock WinForms controls
  replaced: 46px `TitleBar` (drag via WM_NCLBUTTONDOWN, 28px round close),
  `DsButton` (primary 32px accent "Install", white text / danger 32px red
  "Uninstall" / ghost 28px, radius 3, hover/press only — NO focus ring:
  the dark cutout on filled buttons and the blue ring on Close were both
  removed, user request 2026-11-12; the two action buttons share ONE size —
  max preferred width — Close is the ghost exception), `DsCheckList` (rows
  directly on the field — no
  card, 64px rows with a two-line word-wrapped description, 18px r4 checkboxes
  filled with the accent + white check, hover is the ONLY row highlight — it
  resets on mouse leave, a clicked row does not keep the fill (no blue
  selection either; user requests 2026-11-12);
  arrows+Space; names shown via `CommandFile.DisplayName` — without the .jsx
  extension, matching the plugin UI),
  result = one status line under the list (10.5px --dim with a #333 border-top
  like the plugin .status; a #2e2e31 line above the list; per-file reports are
  CLI-only, colored there). Fonts: Segoe UI (the plugin's body font) and
  JetBrains Mono→Consolas for paths (never bundled); web 150ms hovers
  approximated by instant states.
  `scripts/CommandsInstaller.manifest` (PerMonitorV2 + comctl6,
  `/win32manifest`) — all pixel constants go through `Ds.S()`, fonts as pt so
  DPI scales.
* **Expandable rows** (user requests 2026-11-11/12): descriptions longer than the
  2-line clamp show a small chevron button (13px glyph) in the row's
  BOTTOM-right corner inside a FULL-HEIGHT hit strip along the right edge
  (27px wide, inset 8px — 7px margin + 13px glyph + 7px margin, equal on both
  sides per user request 2026-11-12; the glyph
  is centered in the strip; the whole
  strip lights up on hover; Lucide chevron-down /
  chevron-up when open); a click anywhere in the strip (or Enter on the
  focused row) expands the row to the full wrapped text.
  **Expanding never re-fits the window** (user request 2026-11-12 — the
  `ContentChanged` re-fit is removed): the list scrolls INTERNALLY with the
  wheel + a thin `#3A3A3A` thumb, `RevealExpanded` keeps the toggled row in
  view; the window keeps its initial size (capped by the work area).
  **The window launches centered** (user request 2026-11-12): explicit
  centering in `OnLoad` on the monitor the form landed on —
  `StartPosition.CenterScreen` alone proved unreliable for the borderless
  window (scattered cascade positions across launches, observed 52/234/130).
  The collapsed clamp is exactly `2 × the RENDERED DrawText line advance`
  (`_clampH`; NO extra −1 — the off-by-one shaved the last pixel row off
  line 2's descenders, user-reported 2026-11-12). The advance is MEASURED
  with the same engine that renders
  (`MeasureText("Ag\nAg") − MeasureText("Ag")` = 12px) because `Font.Height`
  (15px) is NOT what DrawText spaces lines by — a clamp from `Font.Height`
  (or a fixed 32px) left 5-7px for a clipped 3rd line to peek through (the
  user-reported "torchat" fragments; root cause found 2026-11-12).
  `FullDescH` rounds UP to whole advances +2px. Rows are variable-height
  (`_tops` offsets, descs measured once per width). Chevron clicks never
  toggle the checkbox (hit-tested first); form-level Enter→install removed
  (Enter now expands the focused row).
  Verified by scripted PostMessage clicks to the list child + PrintWindow
  captures (screen captures were occluded by an Edge window on the right —
  PW_RENDERFULLCONTENT is the reliable route here): 520×700 in all three
  states (no transform); thumb present when expanded, absent when collapsed;
  full desc below the clamp only when expanded; chevron strip present;
  checkbox untouched.
* **Smart Bins.jsx desc line trimmed** (user request 2026-11-12): the first
  `//` line now lists only the main bins — the sub-folder enumerations
  ("1. Aep"/"2. Mogrt", "1. Music"/"2. SFX"/"3. Audio Extracted",
  "1. Nested Sequences"/"2. Premiere Items") are removed from the
  description (the command still creates them; 189 tests green). Redeployed
  hot to the installed extension's commands/ + synced to
  `%APPDATA%\EffectsFinder\commands` via the installer CLI; installer payload
  rebuilt (old desc verified absent from the exe bytes, new present).
* **No version anywhere in the installer** (user requests 2026-11-11/12: the
  pack version is not tied to the app version): no `Payload.Version`, no
  badge in the header, no version in the CLI banner, and — since 2026-11-12 —
  no version in the exe FILENAME either (`dist/EffectsFinder-Commands.exe`,
  fixed name; the build script no longer reads `ExtensionBundleVersion`).
  **The installer UI is English-only** (user request 2026-11-12, matches the
  §7 rule 3 language policy): all GUI strings (title "Effects Finder —
  Command Pack", header, banner, buttons, status line) and all CLI output
  (`--help`, per-file statuses "installed/updated/unchanged/removed/not
  found", "(backup: …)") are English; verified byte-wise — no Cyrillic in
  the exe string heap. The
  exe embeds a 7-size PNG-entry .ico generated by the build script — dark
  #191919 rounded square with the #B4B4B4 command-mode backslash (the `\`
  exe embeds a 7-size PNG-entry .ico generated by the build script — dark
  #191919 rounded square with the #B4B4B4 command-mode backslash (the `\`
  lead mark, ref. promo\assets\cmd4.png); the same recipe is drawn as a
  vector in the titlebar by `Ds.DrawAppIcon` (Form.Icon comes from
  `Icon.ExtractAssociatedIcon` for the taskbar). UI verified by screenshot +
  pixel probes (.zwork/installer-collapsed.png / installer-expanded.png): icon stroke, tile rows, two desc
  lines populated, no version text, empty status, button fills — all OK;
  CLI regression green after the changes (same results as above).

## A. Command-script rules and gotchas

The project-wide rules live in **HANDOFF.md §7** (violations = rollback).
The subset that bites command work:

1. Changes only after explicit user approval: diagnosis → proposal →
   confirmation → implementation (§7.1).
2. **No informational UI**: a command's `{ok, message}` reply is never
   rendered anywhere — success hides the window, failure keeps it open with
   the query intact (§7.9). No statuses, hints, notes or tooltips without
   an explicit user instruction; the same applies to docs and messages.
3. Never weaken or delete tests to make them pass (§7.7); the Russian
   fixture names in the mock suites are intentional.
4. Language: command messages are English (§2.3); Russian keyword literals
   are data.
5. Never write into the extension folder at runtime (§7.6 — the ZXP
   signature on 26.x); command deployment is an explicit copy/install step,
   not runtime behavior.
6. Commands and the installer never carry a version (§2.15).

**ExtendScript/ES3 gotchas — every one has bitten:**

* ES3 reserved words as object keys or variable names are parse errors that
  `node --check` and `new Function` do NOT catch: `short` (§2.6 hotfix 2),
  `in`/`out` (§2.14 — plan keys are `sIn`/`sOut`), `var final` (§2.12). A
  command or probe dying on a parse error looks like a dead bridge.
* Discover the real API with `item.reflect.methods` — the docs lie:
  `ProjectItem.moveBin(bin)` exists while `move()`/`moveToBin()` do not
  (§2.6 hotfix 3); `track.isLocked` is a method, not a property (§2.10);
  `ProjectItem.isMGT` is absent on 26.2.2 (§2.8); counts may be methods.
* `trackItem.remove(false, false)` is the non-ripple delete; a bare
  `remove()` throws "Not Enough Parameters" (§2.9, §2.10).
* `seq.selection` READ throws on 26.2.2 — detect selection per clip with
  `isSelected()`; `setSelection`/`setSelected` writes work (§2.10, §2.11).
* `project.createNewSequence` opens the modal New Sequence dialog on 26.2.2
  and blocks evalScript — avoid it in commands and probes (§2.10).
* `File.name` returns the last URI element — spaces come back as `%20`;
  decode with `File.decode()` (§2.6 hotfix 4).
* QE track items include GAPS — find a QE clip by matching `start.ticks`,
  never by raw index (§2.12).

**Live-probe discipline (every command recipe was probed first):**

* Probe the running Premiere before implementing anything: preferred — the
  MCP `ef_probe` tool of `tools/mcp-server.js` (HANDOFF.md §2.13);
  fallback — drop `req-<id>.json` into `%APPDATA%\EffectsFinder\bridge`,
  poll `res-<id>.json`. Only while Premiere runs.
* Distilled API knowledge: `docs/PREMIERE-API-NOTES.md` (probe-marked).
* Mutating probes: verify the active sequence first (`expectSequence` on
  the MCP tools), keep the probe net-zero where possible, let the user
  Ctrl+Z the rest; probe junk historically lives in
  `premiereproject/EffectsFinder.prproj` test bins.
* Verify every command end-to-end through the bridge on the deployed file
  (`$._EFF_.runCommand('…')`) and record the net-zero evidence in this
  file.

**Mechanical:**

* `commands/*.jsx` are **UTF-8 with BOM** (they carry Cyrillic keyword
  literals) — after every edit check the first three bytes (`EF BB BF`) and
  restore the BOM (HANDOFF.md §5).
* Syntax check via a temporary `.js` copy (`node --check`) — remembering it
  does not catch the ES3 reserved words above.
* Never copy a `.jsx` into the tree wholesale — diff it first (HANDOFF.md
  §9.9).

## B. Files, tests, deployment

```
com.effectsfinder/commands/Smart Bins.jsx         built-in: numbered category bins + service
                                                  sub-bins, keyword audio routing, three
                                                  plugin inboxes (UTF-8 with BOM!)
com.effectsfinder/commands/Auto Bins.jsx          built-in: extension-only classification,
                                                  unnumbered bins (UTF-8 with BOM!)
com.effectsfinder/commands/Smart Nest.jsx         built-in: per-clip nests into a "Smart Nest" bin
com.effectsfinder/commands/Remove Transitions.jsx built-in: remove transitions touching the selection
com.effectsfinder/commands/Close Gaps.jsx         built-in: close the gaps on the selected tracks
com.effectsfinder/commands/Remove Effects.jsx     built-in: strip injected effects, fixed
                                                  components survive (UTF-8 with BOM!)
com.effectsfinder/commands/Unnest.jsx             built-in: dissolve selected nests in place
tools/test-smart-bins.js        189 tests         tools/test-close-gaps.js       34 tests
tools/test-auto-bins.js          73 tests         tools/test-remove-effects.js   32 tests
tools/test-smart-nest.js         63 tests         tools/test-unnest.js           62 tests
scripts/CommandsInstaller.cs            installer source (GUI + --install/--uninstall CLI)
scripts/CommandsInstaller.manifest      PerMonitorV2 + comctl6 manifest
scripts/build-commands-installer.ps1    build → dist\EffectsFinder-Commands.exe
```

(Remove Transitions has no mock suite yet — §C. The rest of the repo map:
HANDOFF.md §4.)

Tests (the same Node the other suites use — see HANDOFF.md §5):

```powershell
node tools\test-smart-bins.js         # 189
node tools\test-auto-bins.js          # 73
node tools\test-smart-nest.js         # 63
node tools\test-close-gaps.js         # 34
node tools\test-remove-effects.js     # 32
node tools\test-unnest.js             # 62
```

Deployment targets:

* **repo**: `com.effectsfinder/commands/*.jsx` — the built-ins, embedded
  into the installer payload at build time;
* **installed extension**: copy into
  `%APPDATA%\Adobe\CEP\extensions\com.effectsfinder\commands\` — **hot**:
  commands are re-read at call time, no Premiere restart needed;
* **user folder**: `%APPDATA%\EffectsFinder\commands\` — the installer
  target, overrides built-ins by name (no list duplicates);
* after changing a command's first `//` description line: rebuild the
  installer (`powershell -ExecutionPolicy Bypass -File
  scripts\build-commands-installer.ps1`) and re-sync the user folder via
  the installer CLI — the 2026-11-12 Smart Bins desc pass worked exactly
  so (§2.15).

The host contract (`runCommand` eval, `{ok, message}` normalization, name
validation) and the command-mode UI: **HANDOFF.md §2.6**. The host script
itself is cold: the running Premiere keeps `ppro.jsx` in memory until one
full Premiere restart (HANDOFF.md §8).

## C. Open items and backlog (commands)

* **Live-verified on 2026-11-06** (via the bridge mailbox on the user's
  real project, Premiere 26.2.2): `listCommands`/`runCommand` end-to-end;
  Organize run five times through its evolution — `moveBin` sorting
  (Sequences/Other), the user folder "1" sorted whole (64 videos →
  `1. Video/1`), the self-healing re-file (packshot.mp4 → `2. Graphics`),
  the final no-op re-run ("Nothing to organize"). Still awaiting user
  confirmation in the window UI: a real mixed-folder split with a mirror
  (Cam01 case); SFX for short audio; the 2026-11-06 follow-ups (audio
  sub-bins `1. Music`/`2. SFX`, guaranteed empty-bin creation, the
  no-migration cleanups); the rename to `Smart Bins` + the new `Auto Bins`
  (deployed to the installed extension; the user has opened the command
  list live — it rendered with the %20 name bug, fixed the same day in
  `ppro.jsx`); the no-command-messages change.
* **Remove Transitions mock tests** — the command is live-verified twice
  (§2.10) but has no `tools/test-remove-transitions.js` mock suite yet,
  unlike the other commands (Close Gaps and Remove Effects got theirs on
  day one, §2.11–2.12).
* **2026-11-09 batch, live-pending**: the user has not yet run the new
  `Close Gaps` / `Remove Effects` commands from the command mode (they are
  bridge-verified end-to-end, §2.11–2.12); the `Remove Effects` audio side
  is unverified (no audio clip in the probe project).
* **Command backlog from leancoderkavy workflows (2026-11-09, each needs a
  live probe per the §2.9–2.12 discipline before any implementation)**:
  `Unnest` is done (§2.14), Slip/Slide trims remain (QE `roll`/`slide`/
  `slip`, `[needs live probe]` in the notes) and Speed/Reverse (API-locked
  in their ledger — conflict with IsaiahDupree's claims; probe carefully,
  expect a refusal path). Close Gaps from the same source list is already
  done (§2.11).
* **Live-probe backlog: `qe.project.getSequenceAt(i)` on 26.2.2** (from
  hetpatel-11, notes §8): if open non-active sequences are addressable the
  same way, future commands could stop switching `proj.activeSequence` back
  and forth (the §2.9 scratch dance) — the probe must cover the reported
  gotchas: `numSequences` over-reporting, "Unknown error exception" on some
  indices, and never-opened sequences staying invisible.
* **Unnest follow-up: live audio-nest e2e** — no audio-content nest existed
  in the probe project; audio constituents follow the same probed
  primitives and the mock covers them (§2.14), but a live e2e with a real
  A/V nest (including independently trimmed halves) is pending. Probe when
  an A/V nest is available; also worth probing: whether the auto audio
  half appears when the nest already has real audio content.
