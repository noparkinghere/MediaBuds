$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    & npm.cmd run test:all
    if ($LASTEXITCODE -ne 0) { throw 'Full test suite failed' }
    & npm.cmd run dist:win
    if ($LASTEXITCODE -ne 0) { throw 'Windows build failed' }
    & (Join-Path $PSScriptRoot 'build-android.ps1')
    & (Join-Path $PSScriptRoot 'build-harmony.ps1')
} finally { Pop-Location }
