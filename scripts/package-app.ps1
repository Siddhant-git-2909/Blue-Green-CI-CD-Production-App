param(
    [string]$Version = "",
    [string]$GitSha = "local"
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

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

$versionMeta = @{
    version   = $Version
    gitSha    = $GitSha
    buildTime = $BuildTime
} | ConvertTo-Json
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $AppDir "version.json"), $versionMeta + "`n", $utf8NoBom)

if (Test-Path $ArchivePath) {
    Remove-Item $ArchivePath -Force
}

# Build ZIP with explicit POSIX forward-slash (/) paths so Linux unzip on Elastic Beanstalk never rejects Windows backslashes.
$zip = [System.IO.Compression.ZipFile]::Open($ArchivePath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $srcDir = Join-Path $AppDir "src"
    $filesToPack = @(Get-ChildItem -Path $srcDir -Recurse -File) + @(
        (Get-Item (Join-Path $AppDir "package.json")),
        (Get-Item (Join-Path $AppDir "package-lock.json")),
        (Get-Item (Join-Path $AppDir "Procfile")),
        (Get-Item (Join-Path $AppDir "version.json"))
    )

    foreach ($file in $filesToPack) {
        $relPath = $file.FullName.Substring($AppDir.Length).TrimStart('\', '/')
        $posixEntry = $relPath -replace '\\', '/'
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip,
            $file.FullName,
            $posixEntry,
            [System.IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
    }
} finally {
    $zip.Dispose()
}

Write-Host "[SUCCESS] Packaged $ArchivePath" -ForegroundColor Green
