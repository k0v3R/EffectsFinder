# Builds the signed ZXP package of Effects Finder.
# Uses ZXPSignCmd from Adobe-CEP/CEP-Resources (downloaded on first run).
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\build-zxp.ps1

param(
    [string]$Version = '0.8.8',
    [string]$CertPassword
)

# The password is not kept in the repository: pass it with -CertPassword
# or the EF_CERT_PASSWORD environment variable. (2026-12-06: removed the
# hardcoded default before the first remote push.)
if (-not $CertPassword) { $CertPassword = $env:EF_CERT_PASSWORD }
if (-not $CertPassword) {
    throw 'Certificate password is not set: use -CertPassword or the EF_CERT_PASSWORD environment variable.'
}

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = Split-Path -Parent $PSScriptRoot
$extDir = Join-Path $root 'com.effectsfinder'
$distDir = Join-Path $root 'dist'
$out = Join-Path $distDir ("EffectsFinder-" + $Version + ".zxp")

if (-not (Test-Path $extDir)) { throw "Extension not found: $extDir" }
if (-not (Test-Path $distDir)) { New-Item -ItemType Directory -Force -Path $distDir | Out-Null }

# 1. ZXPSignCmd
$tool = Join-Path $env:TEMP 'ZXPSignCmd.exe'
if (-not (Test-Path $tool)) {
    Write-Host 'Downloading ZXPSignCmd…'
    Invoke-WebRequest 'https://raw.githubusercontent.com/Adobe-CEP/CEP-Resources/master/ZXPSignCMD/4.1.103/win64/ZXPSignCmd.exe' `
        -OutFile $tool -UseBasicParsing -TimeoutSec 180
}

# 2. Self-signed certificate (created once, cached between builds)
$cert = Join-Path $env:TEMP 'ef-signing.p12'
if (-not (Test-Path $cert)) {
    Write-Host 'Creating a self-signed certificate…'
    & $tool -selfSignedCert RU Moscow 'Effects Finder' 'Effects Finder' $CertPassword $cert | Out-Null
    if (-not (Test-Path $cert)) { throw 'Failed to create the certificate' }
}

# 3. Signing: the extension folder is the input (its contents become the ZXP root)
if (Test-Path $out) { Remove-Item $out -Force }
Write-Host 'Signing the package…'
& $tool -sign $extDir $out $cert $CertPassword | Out-Null
if (-not (Test-Path $out)) { throw 'ZXP was not created' }

# 4. Signature check
$verify = & $tool -verify $out
Write-Host ($verify | Select-Object -Last 1)
Write-Host ("Done: " + $out + " (" + [math]::Round((Get-Item $out).Length / 1MB, 2) + " MB)")

