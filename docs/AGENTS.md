# AGENTS.md

Rules for coding agents working in this repository. A violation is a rollback, not a discussion point.

## Scope

Change only what the current request describes. Diagnose, propose, wait for approval, then implement. No "just in case" edits.

## Language

- UI: English only (`js/strings.js`). Do not add a `ru` dictionary, a language switch, or Russian UI strings.
- Code comments, logs, host errors, tests, build output, handoffs: English.
- `README.md`: English.
- Russian is data in three places, on purpose: effect names in test/mock fixtures, Smart Bins / Auto Bins keyword masks, the `` ` `` / `ё` command-prefix mapping.

## Effects

Never hardcode the effect list. Read it from Premiere (`qe.project.get*List()`). Names must match the locale and include third-party effects.

## Hotkey and window

Do not return the hotkey to `RegisterHotKey`. Do not remove the 700 ms deactivation suppression. Both reintroduce the 0.7.3 self-closing bug.

## Filesystem

Never write into the extension folder at runtime. Premiere 26.x verifies the ZXP signature at every start. Mutable state belongs in `%APPDATA%\EffectsFinder`.

## Tests

Do not weaken or delete tests to make them pass. Russian fixture effect names are intentional.

## Interface text

Never add hints, notifications, status plates, tooltips, or any other informational UI without an explicit instruction. Command results are never rendered: success closes the window, failure leaves it open. Failures in the shell go to `shell.log` only. The same rule applies to docs and messages: no explanatory text beyond what was asked for.

## ExtendScript

- `ppro.jsx` and `commands/*.jsx` are ES3. Reserved words as keys or variables (`short`, `in`, `out`, `final`) are parse errors that `node --check` does not catch.
- These files are UTF-8 **with BOM**. After every edit check the first three bytes (`EF BB BF`) and restore the BOM. Same for `scripts/*.ps1` and `hotkey/EffectsFinderShell.cs`.
- `scripts/*.ps1`, `hotkey/EffectsFinderShell.cs`, `com.effectsfinder/jsx/ppro.jsx`, and `com.effectsfinder/commands/*.jsx` must be UTF-8 **with BOM**. Windows PowerShell 5.1, csc, and ExtendScript read a BOM-less file as ANSI.

## Version

Do not change the version string on your own initiative. Locations: [CONTRIBUTING.md](CONTRIBUTING.md#version-locations).

## Probes

Probe the running Premiere before implementing a new host recipe. Prefer `tools/mcp-server.js` `ef_probe`; fallback: `req-<id>.json` in `%APPDATA%\EffectsFinder\bridge`. Mutating probes: confirm the active sequence first, keep them net-zero where possible. Record verified facts in [PREMIERE-API-NOTES.md](PREMIERE-API-NOTES.md) or the relevant handoff; unverified third-party claims stay marked `[needs live probe]`.

## Never copy a `.cs`/`.jsx` into the tree wholesale

Diff it first. A past beta `EffectsFinderShell.cs` carried a hidden `LLKHF_INJECTED` filter that killed the hotkey in RDP while the accompanying note claimed a version-string-only change.

## Docs for agents

When updating agent-facing documents, follow the discipline in mattpocock/skills `writing-for-agents`: one meaning in one place, steps before reference, prune sediment, no restated environment lookups.

## Suggested skills

| Task | Skill |
|---|---|
| Continuing work after a break | `handoff` — read [HANDOFF.md](HANDOFF.md) first |
| New host API recipe | `diagnosing-bugs` + a live probe |
| New command script | `tdd` against the mock, then a live e2e |
| Personal (user-folder) command | `tdd` + [USER-COMMANDS.md](USER-COMMANDS.md) |
| Refactor of a module | `codebase-design` — deep module, small interface |
| Review of a diff | `code-review` — standards + spec |
