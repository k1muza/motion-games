<#
.SYNOPSIS
  Builds the Windows release and packages it as a portable ZIP (and an installer when Inno Setup 6
  is available).

.DESCRIPTION
  From the repository root:
    powershell -ExecutionPolicy Bypass -File tools\windows\package_windows.ps1
  Output: build\dist\MotionGames-<version>-windows-x64.zip and, with Inno Setup's ISCC.exe on PATH
  or in its default location, build\dist\MotionGames-<version>-setup.exe.

  The bundle is self-contained: Flutter engine, app-local MSVC runtime, game assets, the pose model
  and MediaPipe runtime. It uses the Microsoft Edge WebView2 Runtime that ships with Windows 11 and
  current Windows 10; the installer installs it when missing, and the app explains how otherwise.
#>
param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
$version = ((Select-String -Path pubspec.yaml -Pattern '^version:\s*(.+)$').Matches[0].Groups[1].Value -split '\+')[0]
if (-not $SkipBuild) {
  flutter build windows --release
  if ($LASTEXITCODE -ne 0) { throw 'flutter build windows failed' }
}
$bundle = Join-Path $root 'build\windows\x64\runner\Release'
foreach ($required in 'motion_games.exe', 'flutter_windows.dll', 'vcruntime140.dll', 'data\flutter_assets\assets\display\desktop\play.html',
                      'data\flutter_assets\assets\display\desktop\pose_landmarker_lite.task', 'data\flutter_assets\assets\display\desktop\motion_bridge.js') {
  if (-not (Test-Path (Join-Path $bundle $required))) { throw "Release bundle is missing $required" }
}
$dist = Join-Path $root 'build\dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zip = Join-Path $dist "MotionGames-$version-windows-x64.zip"
if (Test-Path $zip) { Remove-Item $zip }
$stage = Join-Path $dist "MotionGames"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
Copy-Item -Recurse $bundle $stage
Copy-Item (Join-Path $PSScriptRoot 'README-player.txt') (Join-Path $stage 'README.txt')
Compress-Archive -Path $stage -DestinationPath $zip
Write-Host "Portable package: $zip ($([math]::Round((Get-Item $zip).Length / 1MB, 1)) MB)"

$iscc = (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source
if (-not $iscc) { $iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1 }
if ($iscc) {
  & $iscc "/DAppVersion=$version" "/DBundleDir=$stage" "/O$dist" (Join-Path $PSScriptRoot 'motion_games.iss')
  if ($LASTEXITCODE -ne 0) { throw 'Installer build failed' }
} else {
  Write-Host 'Inno Setup 6 not found: skipped the installer (portable ZIP only).'
}
