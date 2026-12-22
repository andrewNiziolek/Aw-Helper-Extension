# Copyright (c) 2023-2026 Andrew Niziolek
# SPDX-License-Identifier: AGPL-3.0-or-later

# tools/build-firefox.ps1 - builds the Firefox package into dist/ (Windows PowerShell 5.1+, no Node)
# Usage: powershell -ExecutionPolicy Bypass -File tools\build-firefox.ps1
# Only the copied manifest is changed; manifest.json stays the source for Chrome, Edge and the version.

$ErrorActionPreference = "Stop"

$root    = Split-Path -Parent $PSScriptRoot
$dist    = Join-Path $root "dist"
$outDir  = Join-Path $dist "firefox"
$tarExe  = Join-Path $env:SystemRoot "System32\tar.exe" # bsdtar: writes zips with forward-slash paths

# Same include list as .github/workflows/release.yml
$include = @("manifest.json", "background.js", "popup.html", "popup.js", "sidepanel.html",
             "LICENSE", "assets", "css", "fonts", "scripts")
# No analytics config: this build can't send anything, and no key ends up in the zip
$exclude = @("scripts\telemetry\analyticsConfig.js", "scripts\telemetry\analyticsConfig.example.js")

# Keep in the importScripts order of background.js
$backgroundScripts = @(
  "scripts/markets.js", "scripts/settings.js", "scripts/awinLinks.js", "scripts/tabLists.js",
  "scripts/telemetry/identity.js", "scripts/telemetry/flags.js", "scripts/techConfig.js",
  "scripts/trackingDetect.js", "scripts/telemetry/reviewContext.js", "scripts/telemetry/analytics.js",
  "background.js"
)

# --- 1. Copy the extension files ---
if (Test-Path -LiteralPath $outDir) { Remove-Item -LiteralPath $outDir -Recurse -Force }
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
foreach ($item in $include) {
  Copy-Item -LiteralPath (Join-Path $root $item) -Destination $outDir -Recurse
}
foreach ($item in $exclude) {
  $path = Join-Path $outDir $item
  if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
}
Get-ChildItem -LiteralPath $outDir -Recurse -Force -Filter ".DS_Store" | Remove-Item -Force

# --- 2. Firefox manifest ---
$manifestPath = Join-Path $outDir "manifest.json"
$manifest = [IO.File]::ReadAllText($manifestPath) | ConvertFrom-Json

$manifest.background = [pscustomobject]@{ scripts = $backgroundScripts }
$manifest.PSObject.Properties.Remove("side_panel")
$manifest.permissions = @($manifest.permissions | Where-Object { $_ -ne "sidePanel" })
$manifest | Add-Member -NotePropertyName "browser_specific_settings" -NotePropertyValue ([pscustomobject]@{
  gecko = [pscustomobject]@{
    id = "awin-helper@andrewniziolek.com" # permanent after the first AMO submission
    strict_min_version = "140.0"          # data_collection_permissions and tab groups
    data_collection_permissions = [pscustomobject]@{
      required = @("none")
      optional = @("technicalAndInteraction")
    }
  }
})

foreach ($script in $backgroundScripts) {
  if (-not (Test-Path -LiteralPath (Join-Path $outDir $script))) { throw "Background script missing: $script" }
}

$json = $manifest | ConvertTo-Json -Depth 10
[IO.File]::WriteAllText($manifestPath, $json, (New-Object Text.UTF8Encoding $false)) # no BOM

# --- 3. Zip the contents, not the folder ---
$zip = Join-Path $dist "awin-helper-firefox-$($manifest.version).zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
& $tarExe -a -c -f $zip -C $outDir $include
if ($LASTEXITCODE -ne 0) { throw "tar failed with exit code $LASTEXITCODE" }

# --- 4. Check the zip ---
$entries = @(& $tarExe -t -f $zip)
if ($LASTEXITCODE -ne 0) { throw "Could not read $zip" }
$bad = @($entries | Where-Object { $_ -match "(^|/)\.(git|claude)" -or $_ -match "analyticsConfig" })
if ($entries -notcontains "manifest.json" -or $bad.Count) {
  Remove-Item -LiteralPath $zip -Force
  throw "Zip check failed; zip deleted. Unwanted entries: $($bad -join ', ')"
}

Write-Host "Built $zip ($($entries.Count) entries)"
