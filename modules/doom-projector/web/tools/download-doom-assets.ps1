$ErrorActionPreference = "Stop"

$webRoot = Split-Path -Parent $PSScriptRoot
$assetDirectory = Join-Path $webRoot "assets\doom"
$manifestPath = Join-Path $webRoot "doom-assets.json"
$manifest = Get-Content -Raw $manifestPath | ConvertFrom-Json
$commit = $manifest.upstream.commit
$baseUrl = "https://raw.githubusercontent.com/danborden1/doom-web/$commit"

New-Item -ItemType Directory -Force $assetDirectory | Out-Null

foreach ($property in $manifest.files.PSObject.Properties) {
  $name = [string]$property.Name
  $expected = $property.Value
  $target = Join-Path $assetDirectory $name
  $needsDownload = $true

  if (Test-Path -LiteralPath $target) {
    $current = Get-FileHash -LiteralPath $target -Algorithm SHA256
    $length = (Get-Item -LiteralPath $target).Length
    $needsDownload = ($length -ne [int64]$expected.bytes) -or
      ($current.Hash.ToUpperInvariant() -ne ([string]$expected.sha256).ToUpperInvariant())
  }

  if ($needsDownload) {
    Write-Host "Downloading $name from $baseUrl/$name"
    Invoke-WebRequest -Uri "$baseUrl/$name" -OutFile $target
  } else {
    Write-Host "Already verified: $name"
  }

  $actual = Get-FileHash -LiteralPath $target -Algorithm SHA256
  $actualLength = (Get-Item -LiteralPath $target).Length
  if ($actualLength -ne [int64]$expected.bytes) {
    throw "$name has $actualLength bytes; expected $($expected.bytes)"
  }
  if ($actual.Hash.ToUpperInvariant() -ne ([string]$expected.sha256).ToUpperInvariant()) {
    throw "$name SHA-256 mismatch: $($actual.Hash)"
  }
}

Write-Host "Verified pinned Doom + Freedoom assets at $assetDirectory"
