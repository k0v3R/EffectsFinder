# Writing user commands

For coding agents. The user asks for a personal command; the flow is: agree the behavior, probe what is not yet known, write the `.jsx`, install it into the user folder, verify, report.

User-facing behavior: [COMMANDS.md](COMMANDS.md#user-commands). Built-in command development (probed recipes, mock suites, commands-pack rebuild): [HANDOFF-COMMANDS.md](HANDOFF-COMMANDS.md). Hard rules: [AGENTS.md](AGENTS.md).

## What a command is

One `.jsx` file. The filename minus `.jsx` is the command name. There is no manifest, no metadata, no per-command hotkey. The first `//` line is the human description — the plugin itself never reads it; the commands-pack installer uses it when the file ships as a built-in.

Runtime, `jsx/ppro.jsx`:

- `listCommands()` scans `%APPDATA%\EffectsFinder\commands\` first, then `<extension>\commands\`; a user file with the same name overrides the built-in. Filenames only, deduplicated, sorted case-insensitively.
- `runCommand(name)` reads user-then-builtin, strips the BOM, wraps the body in `(function(){ … })()`, evals it, normalizes the result to `{ok, message}`. The reply carries `source: "user" | "builtin"`.
- The name is validated: 1–100 characters; `\ / : * ? " < > |` and a leading `.` are rejected. A file whose name fails validation is listed but refuses to run.

## Hard constraints

- ES3 ExtendScript ([AGENTS.md](AGENTS.md#extendscript)). Reserved words as keys or variables (`in`, `out`, `short`, `final`) are parse errors `node --check` does not catch.
- UTF-8 **with BOM** — check the first three bytes (`EF BB BF`) after every write. PowerShell write: `[IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $true))`.
- A top-level `return` is legal — the host wraps the body in a function. Return `{ ok: true, message: '…' }`, a plain string, or nothing. `ok:false` leaves the window open; `message` is never rendered, it is reply data only. Success closes the window.
- Guard the environment: `typeof app === 'undefined' || !app.project` and a missing `activeSequence` both return `{ok:false}`.
- Give every top-level variable and function a unique short prefix (one per file), wrap every host call in try/catch, feature-detect with `typeof fn === 'function'`. Style reference: `com.effectsfinder/commands/Remove Transitions.jsx`.
- The user folder is the only install target for a personal command. The extension folder is not: on a signed ZXP a write there breaks the signature, and `EffectsFinder-Plugin.exe` update/repair deletes anything outside its payload (`commands\` is excluded from the payload).

## Workflow

1. **Agree the behavior** with the user: scope (selection only, which tracks), refusal paths (`ok:false` when there is nothing to do), undo expectations.
2. **Mine the known facts first.** [PREMIERE-API-NOTES.md](PREMIERE-API-NOTES.md) and the per-command recipes in [HANDOFF-COMMANDS.md](HANDOFF-COMMANDS.md) carry behavior probed on Premiere 26.2.2; a built-in often already contains the exact recipe.
3. **Probe what is missing** before implementing ([AGENTS.md](AGENTS.md#probes)): `tools/mcp-server.js` `ef_probe`, or `req-<id>.json` / `res-<id>.json` in `%APPDATA%\EffectsFinder\bridge`. Mutating probes: confirm the active sequence first, keep them net-zero.
4. **Write the file** in a scratch folder outside the repo tree — a personal command is not a repo file. Follow `Remove Transitions.jsx`: description line, block comment with behavior and probed facts, prefixed vars, guards, final report.
5. **Check statically**: `node --check` a `.js` copy, verify the BOM bytes.
6. **Pin with a Node mock** mirroring the probed semantics — the load pattern of `tools/test-*.js` (strip `\uFEFF`, `new Function('app', src)`), scratch test file. Recommended for a personal command; mandatory only when it becomes a built-in.
7. **Install**: copy the file to `%APPDATA%\EffectsFinder\commands\<Name>.jsx`, creating the folder if needed. No Premiere restart — the list is re-read every time the window opens; reopen the window if it is up. When overriding a built-in that came from the commands pack, keep a copy of the replaced file (the pack restores its own bytes on its next run).
8. **Verify live.** UI: open command mode ([COMMANDS.md](COMMANDS.md#open-command-mode)), `all` lists everything, run the command — success closes the window, `ok:false` leaves it open. Without the UI: `$._EFF_.listCommands()` / `$._EFF_.runCommand("Name")` through the bridge ([ARCHITECTURE.md](ARCHITECTURE.md)), check `source` is `"user"`. Mutating runs: net-zero evidence, the user does `Ctrl+Z`.
9. **Report** to the user: what the command does, how to run it, where the file lives, how to edit (in place) or remove it (delete the file), the same-name override semantics, undo is per action (no transactions on 26.2.2), results are not displayed.

## Skeleton

```jsx
// <Name> — <one-line description>.
/* Behavior and probed facts. xx = this file's unique variable prefix. */
var xxCount = 0;

if (typeof app === 'undefined' || !app.project) {
  return { ok: false, message: '<Name>: no project open.' };
}
var xxSeq = app.project.activeSequence;
if (!xxSeq) {
  return { ok: false, message: '<Name>: no active sequence.' };
}

/* ...prefixed vars; every host call in its own try/catch... */

return { ok: true, message: '<Name>: done.' };
```

## Promote to built-in

Move the file into `com.effectsfinder/commands/` (diff first — [AGENTS.md](AGENTS.md#never-copy-a-csjsx-into-the-tree-wholesale)), add a mock suite under `tools/` (mandatory there), then [HANDOFF-COMMANDS.md](HANDOFF-COMMANDS.md); the commands-pack rebuild is external.
