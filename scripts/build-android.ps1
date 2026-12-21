$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
& node (Join-Path $root 'packages/ui/scripts/sync.js') --check
if ($LASTEXITCODE -ne 0) { throw '共享界面未同步' }
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr' }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
Push-Location (Join-Path $root 'apps/android')
try { & .\gradlew.bat assembleDebug --no-daemon; if ($LASTEXITCODE -ne 0) { throw 'Android 构建失败' } }
finally { Pop-Location }
$destination = Join-Path $root 'release/Android'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'apps/android/app/build/outputs/apk/debug/app-debug.apk') -Destination (Join-Path $destination "MediaBuds-Android-${version}-debug.apk") -Force
