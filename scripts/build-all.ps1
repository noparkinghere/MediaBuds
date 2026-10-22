$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    & npm test; if ($LASTEXITCODE -ne 0) { throw '共享检查失败' }
    & npm run dist:win; if ($LASTEXITCODE -ne 0) { throw 'Windows 构建失败' }
    & (Join-Path $PSScriptRoot 'build-android.ps1')
    & (Join-Path $PSScriptRoot 'build-harmony.ps1')
} finally { Pop-Location }
