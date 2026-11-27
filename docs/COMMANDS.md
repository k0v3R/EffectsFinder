# Commands

A command is a `.jsx` script run from the search window in **command mode**. Built-in commands live in `com.effectsfinder\commands\`. User commands live in `%APPDATA%\EffectsFinder\commands\`. A user file with the same name overrides the built-in. The list is re-read every time the window opens.

## Open command mode

Any of:

- click the magnifier icon on the left of the search field (it becomes a `\`);
- press `` ` `` (the physical key; `ё` on a Russian layout);
- the command hotkey, default `Alt+Space` — the window opens directly in command mode.

Typing filters commands. `all` shows the full list (any case, any layout). Double-click the empty field for recent commands; the star is command favorites — separate lists from the effect ones. `Enter` or a click runs the command. After a successful run the window closes. On failure it stays open. Command results are not displayed.

## Built-in commands

| Command | What it does |
|---|---|
| **Smart Bins** | Sorts project-panel sources into numbered category bins (sequences / video / graphics / images / audio / other). Audio is routed to music, SFX, voice, or extracted. The timeline is untouched. |
| **Auto Bins** | The same layout, classified strictly by file extension. Unnumbered bins. |
| **Smart Nest** | Wraps each selected timeline clip into its own nested sequence named after the clip; created nests go into a `Smart Nest` bin at the project root. |
| **Unnest** | Inverse of Smart Nest: dissolves selected nests in place — nest clips land on the parent timeline, the instance is removed, the nest stays in the project. |
| **Remove Transitions** | Removes video and audio transitions that touch selected clips (start, joints, end of the selection). Clips do not move. |
| **Close Gaps** | Closes gaps between clips on each selected track: clips after a gap slide left to butt against the previous clip. |
| **Remove Effects** | Strips all injected effects from selected clips (video and audio). Fixed Opacity/Motion components survive. |

## Smart Bins

Project-panel sort into flat dotted bins:

- `0. Sequences` — all sequences except nested;
- `1. Video`, `3. Images` — by extension;
- `2. Graphics` — `.aep` / `.aepx` (subfolder `1. Aep`), `.mogrt` and imported mogrt templates (subfolder `2. Mogrt`), files with graphics keywords in the name (заставка, отбивка, перебивка, интро, аутро, графика, рендер, intro, outro, packshot, render, logo, титр, matte, матте…). Keywords apply only to files that have an extension — Premiere Color Mattes without an extension stay in `2. Premiere Items`;
- `4. Audio` — ordered cascade, each file lands in exactly one place: Extract Audio output (`…_Audio Extracted.wav`) → `3. Audio Extracted`; voice/speech → `4. Audio` root; decisive sfx tokens (`sfx`/`fx`/`snd`/`сфх`, "sound effect") and effect words (whoosh, impact, riser, взрыв, переход…) → `2. SFX`; music (artist - title mask, feat., remix, genres, bpm, музыка, песня…) → `1. Music`; the rest → root;
- `9. Other` — nested sequences (`1. Nested Sequences`), extensionless Premiere items — adjustment layers, color mattes, titles (`2. Premiere Items`), unknown extensions → root.

Rules:

- all 13 folders (6 categories + 7 service subfolders) are created on every run, even empty ones;
- a folder whose contents are all one category moves whole; a mixed folder splits: the original goes with the majority category, other categories get a mirror copy with their files (subfolder structure preserved);
- contents of the command's own bins are never re-sorted — the command is safe to re-run; a misfile stays as is (Auto Bins does self-heal);
- three inbox bins are handled specially: **MotionBro** (sound → `4. Audio/2. SFX/MotionBro/…` with subfolder structure), **Smart Nest** (nests → `9. Other/1. Nested Sequences/Smart Nest/…`), **Motion Graphics Template Media** (mogrt media → flat into `2. Graphics/2. Mogrt`). Once everything has moved without errors, the empty inbox is deleted — the plugin or the command will recreate it.

## Auto Bins

The same mechanics (flat bins, safe re-runs, whole folders and mirrors, self-healing, all folders created even when empty), but classification is extension-only: `Video`, `Audio`, `Images`, `Graphics` (`.aep`/`.aepx`/`.mogrt` and imported mogrt without an extension), `Sequences`, `Nested Sequences` (by name), `Premiere Items` (adjustment layers, color mattes, anything with no extension), `Other` (`.prproj` and unknown). No keywords, no music mask, no duration. Numbered Smart-Bins bins are ordinary user folders for Auto Bins, and the other way around — the last command run defines the layout.

## Smart Nest

Each selected timeline clip becomes its own nest (like Clip > Nest, but per clip, not all selected into one). The nest is named after the clip; created nests move into a `Smart Nest` bin at the project root.

- Linked video+audio selected together go into one nest.
- If only one half of a linked pair is selected, only that half is nested; the other half stays untouched.
- Foreign clips in the range (a music bed, and similar) stay on the timeline — existing tracks are never overwritten. If every track of the needed type is busy, the command temporarily adds an empty track and removes it afterwards.
- Trims, effects, and speed are preserved inside the nest.
- Duplicate names get a ` 2`, ` 3` suffix.
- Sequence in/out points and the selection are restored.
- `Ctrl+Z` undoes a run step by step.

## Unnest

Inverse of Smart Nest: for each selected nest instance, the nest's clips are placed back into the parent sequence at the same timeline positions, and the instance is removed.

- Nest track `i` → instance track `+i` (the bottom layer stays on the instance's track).
- Trimmed windows map honestly — nest clips are placed with their original in/out inside the instance window.
- Retimed nests are skipped (the window stays open).
- The nest stays in the project, like native Unnest.
- Timeline effects with keyframes and speed do not transfer.
- `Ctrl+Z` undoes step by step.

## Remove Transitions

Removes transitions that touch the selection: on each track that has at least one selected clip, all transitions of that track whose span intersects a selected clip's span — the start, joints, and end of the selection.

- Other tracks, and tracks without a selection, are untouched; locked tracks are skipped.
- Removal is non-ripple — clips stay where they are.
- No selection → the window stays open (honest refusal).
- Each removed transition is one `Ctrl+Z` step.

## Close Gaps

Closes gaps between clips: on each unlocked track (video and audio) that has at least one selected clip, all clips after the first gap slide left to butt together.

- The first clip is the anchor: a gap before it (the head of the track) stays.
- Each selected track closes independently: linked tracks without their own selection are untouched.
- Overlaps are skipped.
- Transitions at moved boundaries are not moved — run Remove Transitions first if they get in the way.
- One closed gap is one `Ctrl+Z` step. No selection → the window stays open.

## Remove Effects

Strips all injected effects from selected clips (video and audio) — like manual Remove Effects on each clip.

- Fixed clip components (`AE.ADBE Opacity` / `AE.ADBE Motion`) stay.
- Locked tracks are skipped.
- The QE clip is found by matching `start.ticks`, skipping gaps (QE counts gaps as items — raw DOM and QE indexes diverge on gapped tracks). A name mismatch between DOM and QE is the second barrier; the clip is skipped with an honest report.
- One clip is one `Ctrl+Z` step. No selection → the window stays open.

## User commands

Put a `.jsx` file in `%APPDATA%\EffectsFinder\commands\`. It appears in the list the next time the window opens. The filename without `.jsx` is the command name. A file named like a built-in overrides it. The file body runs as a script; return `{ ok: true, message: '…' }` or just `return 'a string'`. `ok: false` leaves the window open. `message` is never displayed — it is reply data only.

Authoring a new command (for agents): [USER-COMMANDS.md](USER-COMMANDS.md).

## Commands-pack installer

`dist\EffectsFinder-Commands.exe` (distributed as a ready exe; sources are not in this repository) embeds every command from `com.effectsfinder\commands\` and installs them into the user folder over an already-installed plugin — no plugin reinstall, no Premiere restart, no write into the extension folder (safe on a signed ZXP). Replaced files with different bytes are backed up to `%APPDATA%\EffectsFinder\commands-backup\<date>\`. Uninstall (`--uninstall` or the marked rows in the GUI) removes only the pack's files — the updated plugin's built-ins take effect again. CLI: `--install`, `--uninstall`, `--data <folder>`. The installer UI is English.
