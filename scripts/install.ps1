# Installs the EffectsFinder extension for Adobe Premiere Pro (Windows).
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\install.ps1
param(
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

$src = Join-Path $PSScriptRoot '..\com.effectsfinder'
$manifest = Join-Path $src 'CSXS\manifest.xml'
if (-not (Test-Path $manifest)) {
    throw "Extension manifest not found: $manifest"
}

$appData = [Environment]::GetFolderPath('ApplicationData')
$cepRoot = Join-Path $appData 'Adobe\CEP\extensions'
$dst = Join-Path $cepRoot 'com.effectsfinder'

# Stop the native hotkey helper BEFORE touching the tree: its exe lives inside
# the extension folder, and while the process runs Windows locks the file — the
# recursive copy below would die halfway (a mixed old/new tree), and Remove-Item
# in the -Uninstall branch fails the same way (same block as uninstall.ps1).
$helper = Get-Process -Name 'EffectsFinderShell','EffectsFinderHotkey' -ErrorAction SilentlyContinue
if ($helper) {
    $helper | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 400
    Write-Host "Stopped the search window (EffectsFinderShell) — its files are being replaced."
}

if ($Uninstall) {
    $data = Join-Path $appData 'EffectsFinder'
    if (Test-Path $dst) {
        Remove-Item $dst -Recurse -Force
        Write-Host "Removed: $dst"
    } else {
        Write-Host "The extension was not installed."
    }
    Write-Host "Data (favorites, hotkey, logs) kept in: $data"
    exit 0
}

New-Item -ItemType Directory -Force -Path $dst | Out-Null
Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force
Write-Host "Copied to: $dst"

# Files from a downloaded archive are marked "from the internet" — unblock them,
# otherwise Windows may refuse to start the native hotkey helper.
Get-ChildItem -Path $dst -Recurse -Include *.exe, *.dll -ErrorAction SilentlyContinue |
    Unblock-File -ErrorAction SilentlyContinue

# Allow loading unsigned extensions (PlayerDebugMode)
# for all current CEP versions (Premiere 2020 = CSXS 9 ... Premiere 2026 = CSXS 12+).
foreach ($v in 9..14) {
    $key = "HKCU:\Software\Adobe\CSXS.$v"
    if (-not (Test-Path $key)) {
        New-Item -Path $key -Force | Out-Null
    }
    Set-ItemProperty -Path $key -Name PlayerDebugMode -Value '1' -Type String
}
Write-Host "PlayerDebugMode enabled for CSXS.9 ... CSXS.14 (HKCU)."

Write-Host ""
Write-Host "Done. Now:"
Write-Host "  1. Restart Premiere Pro (extensions load only at startup)."
Write-Host "  2. Press Ctrl+Space — the frameless search bar appears."
Write-Host "  3. Settings (hotkey, scale, position): the 'Window > Extensions > Effects Finder' panel."
Write-Host "  4. The search bar itself has no settings — only the search field, the favorites star and the clear button."
Write-Host "     No tray icon: the window lives while Premiere is open."
Write-Host ""
Write-Host "Note: if Premiere Pro 26.x does not show the unsigned panel"
Write-Host "despite PlayerDebugMode — the ZXP must be signed (see docs/README.md)."





