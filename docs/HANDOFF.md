# Handoff — EffectsFinder

Briefing for a fresh agent continuing work on this repository. Written to the `handoff` discipline: current state, open work, pointers — not a second README and not a changelog.

Suggested skills for the next session: `handoff` (this file), `writing-for-agents` (if editing agent docs), `diagnosing-bugs` (host failures), `tdd` (new command logic), `code-review` (before a commit that closes a ticket).

---

## What this project is

[README.md](../README.md). EffectsFinder — CEP extension + native WebView2 shell for Adobe Premiere Pro (Windows). Popup search on `Ctrl+Space`, applies effects and transitions to selected clips through QE DOM. Command mode runs project/timeline `.jsx` scripts.

How the pieces fit: [ARCHITECTURE.md](ARCHITECTURE.md).
Rules that rollback a violation: [AGENTS.md](AGENTS.md).
Build, tests, version locations: [CONTRIBUTING.md](CONTRIBUTING.md).
Version history: [CHANGELOG.md](CHANGELOG.md).

## Where a new session should look first

| Need | File |
|---|---|
| What the product does, install, keys | [README.md](../README.md) |
| Processes, mailbox, apply chain, state files | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Hard rules (UI text, BOM, ES3, no runtime writes) | [AGENTS.md](AGENTS.md) |
| How to build, test, which files hold the version | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Command behavior for users | [docs/COMMANDS.md](COMMANDS.md) |
| Command scripts, probed recipes, command backlog | [docs/HANDOFF-COMMANDS.md](HANDOFF-COMMANDS.md) |
| QE DOM / ExtendScript facts, probe marks | [docs/PREMIERE-API-NOTES.md](PREMIERE-API-NOTES.md) |

Do not restate those files here. If a fact moved, move it once and point at it.

## Current state

- Tree version: **0.8.7**. Tag `v0.8.7` exists; later work is on the default branch without a version bump.
- 16 Node suites, 828 tests, all green at the last full run (2026-11-21 docs pass; no code change since).
- `tools/test-plugin-installer.js` left the repository on 2026-11-21 (external tooling in `.zwork\scripts\`). Repo runs are 16 suites, not 17.
- Installer sources are not in the repo (since 2026-11-18). `dist\EffectsFinder-Plugin.exe` and `dist\EffectsFinder-Commands.exe` are external artifacts.
- Premiere Pro 26.2.2 is installed on the development machine. Live probes go through the mailbox or `tools/mcp-server.js`.
- The MCP server is not connected to a client in this workspace. Connection snippet: [ARCHITECTURE.md](ARCHITECTURE.md), mailbox section.

Running Premiere keeps the old `ppro.jsx`, pages, and shell exe in memory until one full restart. After changing any of those, stop `EffectsFinderShell.exe`, re-run `scripts\install.ps1`, restart Premiere. A same-version page change does not touch `?v=`; clear `%TEMP%\cep_cache` (anything `*effectsfinder*`) and `%APPDATA%\EffectsFinder\WebView2` with Premiere closed.

## What is done and stable

Treat these as settled. Reopening one is a user decision, not an agent cleanup.

- Search (quick + strict, layout correction, RAW pseudo-effect filter), grouping, favorites, recents.
- Command mode: toggle by lead icon / `` ` `` / `Alt+Space`; own favorites and recents; `all` shows everything; results are never rendered.
- Built-in commands: Smart Bins, Auto Bins, Smart Nest, Unnest, Remove Transitions, Close Gaps, Remove Effects.
- English-only UI. No status plates, no MessageBox, no hints.
- Per-kind effect cache, host-side `patchPrefs`, atomic mailbox writes, 200 s shell eval timeout.
- Panel restyle (0.8.7). Hotkey re-invoke semantics (0.8.6).

User-set product decisions that look like bugs if you do not know them:

- No informational UI anywhere. Success = the window closes. Failure = it stays open. Shell failures log to `shell.log`.
- Smart Bins does not re-sort inside its own bins. No legacy bin-name migration.
- Unnest is a silent-fidelity rebuild (timeline effects/keyframes and speed do not transfer). The only fidelity-preserving path is UXP `createCloneTrackItemAction`, unreachable from CEP.
- Command pack and installer carry no version.

## Open items

Work only on these, or on what the user asks next.

### Plugin / shell

- **Zombie window** (known since 0.7.8, deliberately unfixed): a focus failure without the mouse at show time can leave the window visible but inactive; outside clicks then produce no `OnDeactivate`. Agreed plan B is a `WH_MOUSE_LL` hook (~60 lines, close on outside click without swallowing it). Implement only if the user hits it.
- **UXP transition** is a strategic risk, not a near-term ticket. Adobe plan: Marketplace CEP submissions stop Dec 2027, CEP disabled by default Dec 2028, removed from apps starting Dec 2029; ExtendScript is not affected. QE DOM has no UXP equivalent. Migration map: `leancoderkavy/premiere-pro-mcp` `uxp-plugin/` and its `docs/uxp-capability-foundation.md`. Details: [docs/PREMIERE-API-NOTES.md](PREMIERE-API-NOTES.md), sections 5–7.
- Manual checklist after a reinstall (from the old README, still the acceptance set): window position (cursor/center/custom), transition semantics (all cuts of the selection), apply latency, favorites across restart.

### Commands

Command-scoped open items live in [docs/HANDOFF-COMMANDS.md](HANDOFF-COMMANDS.md) → Open items: missing Remove Transitions mock suite, Remove Effects audio side unverified, Unnest audio-nest e2e, `qe.project.getSequenceAt` probe, Slip/Slide and Speed/Reverse backlog.

### Documentation (this pass)

This restructure (2026-11-24) moved architecture, rules, build, and history out of the old handoff into [ARCHITECTURE.md](ARCHITECTURE.md), [AGENTS.md](AGENTS.md), [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md). The old Russian `docs/README.md` is replaced by the English root README. A stale `§` reference from an older note points into one of those four files.

## Pitfalls that are easy to re-bite

The mechanical ones (BOM, ES3 reserved words, wholesale `.cs`/`.jsx` copies) are in [AGENTS.md](AGENTS.md). The host ones (CEP links, CEF throttling, `createNewSequence` modal, ZXP signature) are in [ARCHITECTURE.md](ARCHITECTURE.md).

Three that do not fit those files:

1. **`seq.selection` READ throws** on 26.2.2. Detect selection with `clip.isSelected()`. `setSelection` / `setSelected` writes work.
2. **QE track items include gaps and transitions.** Find a QE clip by `start.ticks`, never by DOM index.
3. **`File.name` is a URI tail.** Spaces arrive as `%20`. Decode with `File.decode()`.

## Session-start checklist

1. Read this file, [AGENTS.md](AGENTS.md), and the section of [ARCHITECTURE.md](ARCHITECTURE.md) that matches the task.
2. `node tools\test-lib.js` is not a suite. Run the suites that cover the files you will touch; run all 16 before claiming done.
3. After a `.cs` change, rebuild the exe. After a `ppro.jsx` / page / manifest change, reinstall and restart Premiere.
4. New host recipe: probe first, then implement, then pin with a mock test.
5. Do not bump the version, do not create a zip backup, do not add UI text.
