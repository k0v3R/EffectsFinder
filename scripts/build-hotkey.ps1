# Builds the native shell of the EffectsFinder search window (Windows, .NET Framework 4.6+).
# Requires the csc.exe that ships with the OS; the WebView2 SDK (NuGet, BSD-3 license)
# is downloaded automatically and placed next to the exe.
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\build-hotkey.ps1

param(
    [string]$WebView2Version = '1.0.4314.35'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'hotkey\EffectsFinderShell.cs'
$outDir = Join-Path $root 'com.effectsfinder\hotkey'
$out = Join-Path $outDir 'EffectsFinderShell.exe'
$sdk = Join-Path $env:TEMP ('webview2sdk-' + $WebView2Version)

if (-not (Test-Path $src)) { throw "Source not found: $src" }
if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Force -Path $outDir | Out-Null }

# --- 1. WebView2 SDK (Microsoft, BSD-3) ---
$coreDll = Join-Path $sdk 'Microsoft.Web.WebView2.Core.dll'
$winFormsDll = Join-Path $sdk 'Microsoft.Web.WebView2.WinForms.dll'
$loaderDll = Join-Path $sdk 'WebView2Loader.dll'

if (-not (Test-Path $coreDll) -or -not (Test-Path $winFormsDll) -or -not (Test-Path $loaderDll)) {
    Write-Host "Downloading WebView2 SDK $WebView2Version from NuGet…"
    $nupkg = Join-Path $env:TEMP ('microsoft.web.webview2.' + $WebView2Version + '.nupkg')
    if (-not (Test-Path $nupkg)) {
        Invoke-WebRequest ("https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/" +
            $WebView2Version + "/microsoft.web.webview2." + $WebView2Version + ".nupkg") `
            -OutFile $nupkg -UseBasicParsing -TimeoutSec 180
    }

    if (Test-Path $sdk) { Remove-Item $sdk -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $sdk | Out-Null

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = Join-Path $env:TEMP ('wv2-' + [guid]::NewGuid().ToString('N') + '.zip')
    Copy-Item $nupkg $zip
    $extract = Join-Path $env:TEMP ('wv2x-' + [guid]::NewGuid().ToString('N'))
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $extract)

    $libDir = Join-Path $extract 'lib\net462'
    if (-not (Test-Path $libDir)) { $libDir = Join-Path $extract 'lib\net45' }
    Copy-Item (Join-Path $libDir 'Microsoft.Web.WebView2.Core.dll') $sdk -Force
    Copy-Item (Join-Path $libDir 'Microsoft.Web.WebView2.WinForms.dll') $sdk -Force
    Copy-Item (Join-Path $extract 'runtimes\win-x64\native\WebView2Loader.dll') $sdk -Force
    Copy-Item (Join-Path $extract 'LICENSE.txt') (Join-Path $sdk 'LICENSE.txt') -Force
    Copy-Item (Join-Path $extract 'NOTICE.txt') (Join-Path $sdk 'NOTICE.txt') -Force

    Remove-Item $zip -Force -ErrorAction SilentlyContinue
    Remove-Item $extract -Recurse -Force -ErrorAction SilentlyContinue
}

# --- 2. Stop a stale instance of the output exe. CS0016: csc cannot overwrite
# a running exe, and the Copy-Item below cannot overwrite the WebView2 DLLs it
# has loaded — the build fails and the OLD files stay behind. Match by FULL
# PATH, never by name: the user's installed shell
# (%APPDATA%\Adobe\CEP\extensions\...\hotkey\) shares the process name and
# must not be touched (unlike uninstall*.ps1, which kill by name on purpose —
# an uninstall wants everything dead).
$stale = Get-Process -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path -ieq $out }
if ($stale) {
    $stale | Stop-Process -Force -ErrorAction SilentlyContinue
    Write-Host ("Stopped a stale instance: " + $out)
}
if (Test-Path $out) {
    $unlocked = $false
    $deadline = (Get-Date).AddSeconds(3)
    while (-not $unlocked -and (Get-Date) -lt $deadline) {
        try {
            $fs = [System.IO.File]::Open($out, [System.IO.FileMode]::Open,
                [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
            $fs.Dispose()
            $unlocked = $true
        } catch { Start-Sleep -Milliseconds 200 }
    }
    if (-not $unlocked) { throw ("Output is locked by another process: " + $out) }
}

# --- 3. DLLs next to the exe (redistributed with the app under BSD-3) ---
Copy-Item $coreDll $outDir -Force
Copy-Item $winFormsDll $outDir -Force
Copy-Item $loaderDll $outDir -Force
$licDir = Join-Path $outDir 'webview2'
if (-not (Test-Path $licDir)) { New-Item -ItemType Directory -Force -Path $licDir | Out-Null }
Copy-Item (Join-Path $sdk 'LICENSE.txt') $licDir -Force
Copy-Item (Join-Path $sdk 'NOTICE.txt') $licDir -Force

# --- 4. Compilation ---
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "csc.exe (.NET Framework 4.x) not found" }

& $csc /nologo /target:winexe /platform:x64 /optimize+ `
    /out:"$out" `
    /r:System.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll `
    /r:"$coreDll" /r:"$winFormsDll" `
    "$src"

if ($LASTEXITCODE -ne 0) { throw "Compilation failed (exit $LASTEXITCODE)" }

Write-Host ("Done: " + $out + " (" + [math]::Round((Get-Item $out).Length / 1KB, 1) + " KB)")
Get-ChildItem $outDir -File | ForEach-Object { Write-Host ("  " + $_.Name + "  " + [math]::Round($_.Length / 1KB, 1) + " KB") }
Write-Host 'Check:  .\com.effectsfinder\hotkey\EffectsFinderShell.exe --selftest --data "$env:TEMP\ef-shell-test"'

