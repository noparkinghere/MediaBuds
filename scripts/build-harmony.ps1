$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
& node (Join-Path $root 'packages/ui/scripts/sync.js') --check
if ($LASTEXITCODE -ne 0) { throw '共享界面未同步' }
if (-not $env:DEVECO_HOME) { $env:DEVECO_HOME = 'D:\Program Files\Huawei\DevEco Studio' }
if (-not $env:DEVECO_SDK_HOME) { $env:DEVECO_SDK_HOME = Join-Path $env:DEVECO_HOME 'sdk' }
$ohpm = Join-Path $env:DEVECO_HOME 'tools/ohpm/bin/ohpm.bat'
$hvigor = Join-Path $env:DEVECO_HOME 'tools/hvigor/bin/hvigorw.bat'
Push-Location (Join-Path $root 'apps/harmony')
try {
    & $ohpm install; if ($LASTEXITCODE -ne 0) { throw 'ohpm 安装失败' }
    & $hvigor assembleHap --mode module -p module=entry@default -p product=default --no-daemon
    if ($LASTEXITCODE -ne 0) { throw '鸿蒙构建失败' }
} finally { Pop-Location }
$destination = Join-Path $root 'release/HarmonyOS'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'apps/harmony/entry/build/default/outputs/default/entry-default-unsigned.hap') -Destination (Join-Path $destination "MediaBuds-Harmony-${version}-unsigned.hap") -Force
