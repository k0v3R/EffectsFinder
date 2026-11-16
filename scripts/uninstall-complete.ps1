# Completely removes the EffectsFinder CEP extension for Adobe Premiere Pro.
#
# Removes:
#   - the extension folder in every CEP install location (per-user + machine-level);
#   - %APPDATA%\EffectsFinder (prefs.json, hotkey, shell.log, effect caches, WebView2 profile);
#   - CEP caches and logs that mention the extension (%TEMP%: cep_cache, CEPHtmlEngine*.log);
#   - the "CsxsTabcom.effectsfinder.*" tab entries left in the Premiere workspace layouts.
#
# Does NOT touch:
#   - the project itself (source tree, dist, backups) and *.prproj files;
#   - Premiere preferences (the document MRU may still mention the project - by design);
#   - other CEP extensions (Autosubs, fxsearch, MotionBro, BeatEditPr, ...).
#
# Options:
#   -DisableDebugMode  also set PlayerDebugMode=0 for CSXS.9..14. WARNING: shared setting,
#                      other unsigned extensions (e.g. Autosubs) will stop loading.
#   -ClearMediaCache   also delete Media Cache Files\EffectsFinder* (project media cache,
#                      Premiere regenerates it).
#   -NoElevate         never self-elevate (a machine-level copy is then left in place).
#   -WhatIf            print what would be removed, remove nothing.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\uninstall-complete.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\uninstall-complete.ps1 -WhatIf

[CmdletBinding(SupportsShouldProcess)]
param(
    [switch]$DisableDebugMode,
    [switch]$ClearMediaCache,
    [switch]$NoElevate,
    [switch]$SelfElevated   # internal: the script relaunched itself as Administrator
)

$ErrorActionPreference = 'Continue'

$Principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
$IsAdmin   = $Principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

$AppDataRoaming = [Environment]::GetFolderPath('ApplicationData')
$MyDocuments    = [Environment]::GetFolderPath('MyDocuments')

$ExtId      = 'com.effectsfinder'
$DataDir    = Join-Path $AppDataRoaming 'EffectsFinder'
$CepRoots   = @(
    (Join-Path $AppDataRoaming 'Adobe\CEP\extensions'),
    (Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::CommonProgramFiles)) 'Adobe\CEP\extensions'),
    (Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::CommonProgramFilesX86)) 'Adobe\CEP\extensions')
)
$CepCache   = Join-Path $env:TEMP 'cep_cache'
$MediaCache = Join-Path $AppDataRoaming 'Adobe\Common\Media Cache Files'

function Write-Section([string]$text) {
    Write-Host ''
    Write-Host $text
    Write-Host ('-' * 66)
}

function Test-PremiereRunning {
    return [bool](Get-Process -Name 'Adobe Premiere Pro' -ErrorAction SilentlyContinue)
}

Write-Section ("EffectsFinder complete uninstall  (admin: {0})" -f $IsAdmin)

# --- 0. Relaunch as Administrator when a machine-level copy exists --------------------------
$MachineLevelFound = @($CepRoots[1..2] | Where-Object { Test-Path (Join-Path $_ $ExtId) }).Count -gt 0
if ($MachineLevelFound -and -not $IsAdmin -and -not $NoElevate -and -not $SelfElevated -and -not $WhatIfPreference) {
    Write-Host 'A machine-level copy was found. Relaunching elevated (confirm the UAC prompt)...'
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $PSCommandPath, '-SelfElevated')
    foreach ($k in 'DisableDebugMode', 'ClearMediaCache') {
        if ($PSBoundParameters.ContainsKey($k)) { $argList += "-$k" }
    }
    try {
        Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -Verb RunAs -Wait | Out-Null
        Write-Host 'The elevated instance finished (it repeated the user-level steps - that is harmless).'
        # Fall through: everything is idempotent, the remaining checks run below.
    } catch {
        Write-Host 'UAC declined - the machine-level copy, if any, will be skipped.' -ForegroundColor Yellow
    }
}

# --- 1. Stop the EffectsFinder processes ------------------------------------------------------
Write-Section '1. Stopping the EffectsFinder processes'
$helpers = Get-Process -Name 'EffectsFinderShell', 'EffectsFinderHotkey' -ErrorAction SilentlyContinue
if ($helpers) {
    foreach ($p in $helpers) {
        if ($PSCmdlet.ShouldProcess(('EffectsFinder process {0} (pid {1})' -f $p.Name, $p.Id), 'Stop process')) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            Write-Host ("Stopped: {0} (pid {1})" -f $p.Name, $p.Id)
        }
    }
    Start-Sleep -Milliseconds 400
} else {
    Write-Host 'No EffectsFinder processes are running.'
}

$PremiereWasRunning = Test-PremiereRunning
if ($PremiereWasRunning) {
    Write-Host 'Adobe Premiere Pro is RUNNING. Close it so the extension unloads from' -ForegroundColor Yellow
    Write-Host 'memory and does not rewrite the workspace layout while we are cleaning.' -ForegroundColor Yellow
} else {
    Write-Host 'Adobe Premiere Pro is not running - safe to clean.'
}

# --- 2. Remove the extension folder from every install location -------------------------------
Write-Section '2. Removing the extension folders'
$SkippedNoRights = @()
foreach ($root in $CepRoots) {
    $target = Join-Path $root $ExtId
    if (-not (Test-Path $target)) {
        Write-Host ("Not installed here: {0}" -f $target)
        continue
    }
    if ($PSCmdlet.ShouldProcess($target, 'Remove folder')) {
        try {
            Remove-Item $target -Recurse -Force -ErrorAction Stop
            Write-Host ("Removed: {0}" -f $target)
        } catch {
            Write-Host ("FAILED: {0}  ({1})" -f $target, $_.Exception.Message) -ForegroundColor Red
            if ($_.Exception.Message -match 'Access to the path|denied') { $SkippedNoRights += $target }
        }
    }
}
if ($SkippedNoRights.Count -gt 0) {
    Write-Host 'Some machine-level copies need Administrator rights. Rerun the script from' -ForegroundColor Yellow
    Write-Host 'an elevated console, or rerun without -NoElevate to self-elevate via UAC.' -ForegroundColor Yellow
}

# --- 3. Remove the data directory (prefs, hotkey, logs, caches, WebView2 profile) -------------
Write-Section '3. Removing the data directory'
if (Test-Path $DataDir) {
    if ($PSCmdlet.ShouldProcess($DataDir, 'Remove folder')) {
        try {
            Remove-Item $DataDir -Recurse -Force -ErrorAction Stop
            Write-Host ("Removed: {0}" -f $DataDir)
        } catch {
            Write-Host ("FAILED: {0}  ({1})" -f $DataDir, $_.Exception.Message) -ForegroundColor Red
        }
    }
} else {
    Write-Host ("Already clean: {0}" -f $DataDir)
}

# --- 4. Clean the CEP caches and logs in %TEMP% -----------------------------------------------
Write-Section '4. Cleaning CEP caches and logs in %TEMP%'
if (Test-Path $CepCache) {
    $cacheDirs = @(Get-ChildItem $CepCache -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match [regex]::Escape($ExtId) })
    foreach ($d in $cacheDirs) {
        if ($PSCmdlet.ShouldProcess($d.FullName, 'Remove CEP cache folder')) {
            Remove-Item $d.FullName -Recurse -Force -ErrorAction SilentlyContinue
            Write-Host ("Removed: {0}" -f $d.FullName)
        }
    }
    if ($cacheDirs.Count -eq 0) { Write-Host 'No com.effectsfinder entries in cep_cache.' }
} else {
    Write-Host 'No cep_cache folder.'
}

$cepLogs = @(Get-ChildItem $env:TEMP -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^CEPHtmlEngine.+effectsfinder' })
foreach ($f in $cepLogs) {
    if ($PSCmdlet.ShouldProcess($f.FullName, 'Remove CEP log file')) {
        Remove-Item $f.FullName -Force -ErrorAction SilentlyContinue
        Write-Host ("Removed: {0}" -f $f.FullName)
    }
}
if ($cepLogs.Count -eq 0) { Write-Host 'No CEPHtmlEngine logs of the extension.' }

# --- 5. Clean the tab entries from the Premiere workspace layouts -----------------------------
Write-Section '5. Cleaning the Premieres workspace layouts'
$LAYOUT_ROOT = Join-Path $MyDocuments 'Adobe\Premiere Pro'
if ($PremiereWasRunning) {
    Write-Host 'Skipped: Premiere is running, it rewrites the layouts on exit.' -ForegroundColor Yellow
    Write-Host 'Close Premiere and rerun the script (or this step) later.' -ForegroundColor Yellow
} elseif (-not (Test-Path $LAYOUT_ROOT)) {
    Write-Host 'No Premiere profile folder found.'
} else {
    $layouts = @(Get-ChildItem $LAYOUT_ROOT -Recurse -File -Filter '*.xml' -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match '\\Profile-.*\\Layouts\\' })
    $dirtyFound = $false
    foreach ($layout in $layouts) {
        $bytes = [IO.File]::ReadAllBytes($layout.FullName)
        $hadBom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
        $text = [Text.Encoding]::UTF8.GetString($bytes)
        if ($hadBom) { $text = $text.TrimStart([char]0xFEFF) }
        if ($text -notmatch 'CsxsTabcom\.effectsfinder') { continue }
        $dirtyFound = $true
        $hits = ([regex]::Matches($text, '<string>CsxsTabcom\.effectsfinder\.[^<]*</string>')).Count
        if ($PSCmdlet.ShouldProcess($layout.FullName, ("Remove {0} Effects Finder tab entr{1}" -f $hits, ($(if ($hits -eq 1) { 'y' } else { 'ies' }))))) {
            # (\r?\n|\s*$): the entry usually ends with its newline, but at the
            # end of the file it may be followed only by a tab (or nothing) —
            # the old \r?\n-only pattern let such an entry survive.
            $clean = $text -replace '<string>CsxsTabcom\.effectsfinder\.[^<]*</string>(\r?\n|\s*$)', ''
            try {
                [void]([System.Xml.XmlDocument]$clean)   # fail loudly if the XML would break
            } catch {
                Write-Host ("FAILED: cleaned XML does not parse, layout kept as is: {0}  ({1})" -f $layout.FullName, $_.Exception.Message) -ForegroundColor Red
                continue   # $ErrorActionPreference is 'Continue' — an unchecked cast would not stop the script
            }
            $enc = New-Object System.Text.UTF8Encoding($hadBom)
            [IO.File]::WriteAllText($layout.FullName, $clean, $enc)
            Write-Host ("Cleaned {0} tab entr{1} from: {2}" -f $hits, ($(if ($hits -eq 1) { 'y' } else { 'ies' })), $layout.FullName)
        }
    }
    if (-not $dirtyFound) { Write-Host 'No Effects Finder tab entries in the layouts.' }
}

# --- 6. Optional: media cache of the project ---------------------------------------------------
Write-Section '6. Media cache (optional)'
if ($ClearMediaCache) {
    if (Test-Path $MediaCache) {
        $mc = @(Get-ChildItem $MediaCache -File -Filter 'EffectsFinder*' -ErrorAction SilentlyContinue)
        foreach ($f in $mc) {
            if ($PSCmdlet.ShouldProcess($f.FullName, 'Remove media cache file')) {
                Remove-Item $f.FullName -Force -ErrorAction SilentlyContinue
                Write-Host ("Removed: {0}" -f $f.FullName)
            }
        }
        if ($mc.Count -eq 0) { Write-Host 'No EffectsFinder* files in the media cache.' }
    } else {
        Write-Host 'No Media Cache Files folder.'
    }
} else {
    Write-Host 'Skipped. Pass -ClearMediaCache to also delete Media Cache Files\EffectsFinder* (regenerated by Premiere).'
}

# --- 7. Optional: turn PlayerDebugMode off -----------------------------------------------------
Write-Section '7. PlayerDebugMode (optional)'
if ($DisableDebugMode) {
    foreach ($v in 9..14) {
        $key = "HKCU:\Software\Adobe\CSXS.$v"
        if (-not (Test-Path $key)) { continue }
        if ($PSCmdlet.ShouldProcess($key, 'Set PlayerDebugMode = 0')) {
            Set-ItemProperty -Path $key -Name 'PlayerDebugMode' -Value '0' -Type String
            Write-Host ("{0}: PlayerDebugMode = 0" -f $key)
        }
    }
    Write-Host 'NOTE: unsigned extensions (Autosubs etc.) will no longer load.' -ForegroundColor Yellow
} else {
    Write-Host 'Skipped. Pass -DisableDebugMode to turn it off (breaks other unsigned extensions).'
}

# --- 8. Verify --------------------------------------------------------------------------------
Write-Section '8. Verification'
$ok = $true
foreach ($root in $CepRoots) {
    $target = Join-Path $root $ExtId
    $exists = Test-Path $target
    if ($exists) { $ok = $false }
    $state = if ($exists) { 'STILL THERE' } else { 'clean' }
    Write-Output ("{0}  {1}" -f $state, $target)
}
foreach ($p in @($DataDir, $CepCache)) {
    if (Test-Path $p) {
        $left = @(Get-ChildItem $p -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Name -match [regex]::Escape($ExtId) })
        if ($left.Count -gt 0) { $ok = $false; Write-Output ("STILL THERE  {0} ({1} items)" -f $p, $left.Count) }
        else { Write-Output ("clean        {0}" -f $p) }
    } else {
        Write-Output ("clean        {0}" -f $p)
    }
}
if ($PremiereWasRunning) {
    Write-Host ''
    Write-Host 'REMAINING TO DO: restart Premiere Pro so the extension unloads, then rerun' -ForegroundColor Yellow
    Write-Host 'this script once more (step 5 needs Premiere closed).' -ForegroundColor Yellow
}

Write-Section 'Done'
Write-Host 'Untouched on purpose: the project folder, *.prproj files, the Premiere document MRU'
Write-Host 'and all other CEP extensions. Restart Premiere to see the panel gone from the menu.'
if ($ok) { exit 0 } else { exit 1 }
