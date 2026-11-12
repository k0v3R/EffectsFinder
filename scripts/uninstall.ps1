# Uninstalls the EffectsFinder extension (Windows).
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1          # remove the panel, keep the data
#   powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1 -Purge   # remove both the panel and the data
param(
    [switch]$Purge
)

$ErrorActionPreference = 'Stop'

# Do not rely on the APPDATA environment variable — ask the system for the path.
$appData = [Environment]::GetFolderPath('ApplicationData')
$dst  = Join-Path $appData 'Adobe\CEP\extensions\com.effectsfinder'
$data = Join-Path $appData 'EffectsFinder'

# 1. Stop the native hotkey helper: its exe lives inside the extension folder,
#    and while the process is running Windows will not let the file be deleted.
$helper = Get-Process -Name 'EffectsFinderShell','EffectsFinderHotkey' -ErrorAction SilentlyContinue
if ($helper) {
    $helper | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 400
    Write-Host "Stopped the search window (EffectsFinderShell)."
}

# 2. Remove the extension itself.
if (Test-Path $dst) {
    Remove-Item $dst -Recurse -Force
    Write-Host "Extension removed: $dst"
} else {
    Write-Host "Extension not installed: $dst"
}

# 3. Data (favorites, recents, hotkey.txt, logs, bridge).
if ($Purge) {
    if (Test-Path $data) {
        Remove-Item $data -Recurse -Force
        Write-Host "Data removed: $data"
    } else {
        Write-Host "Data directory not found: $data"
    }
} else {
    Write-Host "Data kept: $data"
    Write-Host "  (favorites, recents, hotkey.txt, logs). To remove: scripts\uninstall.ps1 -Purge"
}

Write-Host ""
Write-Host "Left to do:"
Write-Host "  - restart Premiere Pro so the extension unloads from memory;"
Write-Host "  - PlayerDebugMode in HKCU\Software\Adobe\CSXS.9..14 was NOT disabled —"
Write-Host "    it is shared by all unsigned extensions and may be needed by others."
if (-not $Purge) {
    Write-Host "  - the data directory $data (see above)."
}


