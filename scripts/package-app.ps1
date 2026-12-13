param(
    [string]$Version = "",
    [string]$GitSha = "local"
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$AppDir = Join-Path $RootDir "application"
$DistDir = Join-Path $RootDir "dist"

if ([string]::IsNullOrWhiteSpace($Version)) {
    $pkg = Get-Content (Join-Path $AppDir "package.json") -Raw | ConvertFrom-Json
    $Version = $pkg.version
}

$BuildTime = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$ArchiveName = "app-$Version-$GitSha.zip"
$ArchivePath = Join-Path $DistDir $ArchiveName

New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

@{
    version   = $Version
    gitSha    = $GitSha
    buildTime = $BuildTime
} | ConvertTo-Json | Set-Content (Join-Path $AppDir "version.json") -Encoding UTF8

if (Test-Path $ArchivePath) {
    Remove-Item $ArchivePath -Force
}

Compress-Archive -Path `
    (Join-Path $AppDir "src"), `
    (Join-Path $AppDir "package.json"), `
    (Join-Path $AppDir "package-lock.json"), `
    (Join-Path $AppDir "Procfile"), `
    (Join-Path $AppDir "version.json") `
    -DestinationPath $ArchivePath -CompressionLevel Optimal

Write-Host "[SUCCESS] Packaged $ArchivePath" -ForegroundColor Green
