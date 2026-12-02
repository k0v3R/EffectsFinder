# Contributing

Thank you for looking at EffectsFinder.

Build, test, BOM, version locations and coding conventions live in
[docs/CONTRIBUTING.md](../docs/CONTRIBUTING.md).
Hard rules (UI text, ES3, no runtime writes into the extension folder) live in
[docs/AGENTS.md](../docs/AGENTS.md).
Architecture: [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).

Quick start:

```powershell
npm test
powershell -ExecutionPolicy Bypass -File scripts\build-hotkey.ps1
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

Run all 16 suites before claiming done. Do not bump the version on your own.
