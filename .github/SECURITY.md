# Security policy

## Reporting a vulnerability

Do not open a public issue for a security problem.

Use GitHub’s **Report a vulnerability** (Security → Advisories) on this repository, or contact the maintainer [@k0v3R](https://github.com/k0v3R) directly.

## Scope

EffectsFinder is a Windows CEP extension plus a native WebView2 shell for Adobe Premiere Pro.

In-scope:

- The file mailbox in `%APPDATA%\EffectsFinder\bridge\` (privileged ExtendScript execution from a JSON request).
- The `WH_KEYBOARD_LL` hook and the frameless shell process.
- Installer behaviour (`scripts/install.ps1` writes `PlayerDebugMode` under `HKCU`).
- Anything that would turn the extension into a key logger, network client, or a write into the extension folder that breaks ZXP signing.

Out of scope:

- Adobe Premiere Pro, CEP, QE DOM and WebView2 Runtime vulnerabilities — report those to Adobe / Microsoft.
- The user’s own `.jsx` commands in `%APPDATA%\EffectsFinder\commands\` (they run with ExtendScript privileges by design).

## Hardening notes

- The product makes **no network requests**.
- The keyboard hook is filtered to Premiere and the search window; **no key log is written**.
- Mailbox requests are deleted before execution; writes are atomic (`*.tmp` + rename).
- Runtime state never lives inside the extension folder.
