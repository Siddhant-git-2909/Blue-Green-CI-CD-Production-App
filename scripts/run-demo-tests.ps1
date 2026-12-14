<#
.SYNOPSIS
  One-click pre-demo runner: executes all automated unit, integration, Terraform,
  deployment lifecycle, k6 smoke/load, Blue vs Green comparison, Before/After probe,
  failure injection, regression detection, and regenerates HTML/Markdown/CSV/PNG reports.
#>
[CmdletBinding()]
param(
    [switch]$IncludeHeavy,
    [switch]$UseAwsComparison,
    [switch]$OpenReport
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
$RunId = "run-" + (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$env:RUN_ID = $RunId

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "Blue-Green Pre-Demo Full Testing & Benchmarking Suite" -ForegroundColor Cyan
Write-Host "RUN_ID = $RunId" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Cyan

Push-Location $RootDir
try {
    if ($UseAwsComparison) {
        $appName = if ($env:EB_APP_NAME) { $env:EB_APP_NAME } else { "bluegreen-823074" }
        $region = if ($env:AWS_REGION) { $env:AWS_REGION } else { "us-east-1" }
        Write-Host "[INFO] Checking live AWS EB environments for $appName..." -ForegroundColor Cyan
        $envsJson = aws elasticbeanstalk describe-environments --application-name $appName --region $region --no-include-deleted --output json 2>$null
        if ($LASTEXITCODE -eq 0 -and $envsJson) {
            $envs = ($envsJson | ConvertFrom-Json).Environments | Where-Object { $_.Status -eq "Ready" -and $_.Health -eq "Green" }
            $blueEnv = $envs | Where-Object { $_.EnvironmentName -like "*-blue" } | Select-Object -First 1
            $greenEnv = $envs | Where-Object { $_.EnvironmentName -like "*-green" } | Select-Object -First 1
            if ($blueEnv -and $greenEnv) {
                $env:BLUE_URL = "http://$($blueEnv.CNAME)"
                $env:GREEN_URL = "http://$($greenEnv.CNAME)"
                $env:BLUE_EB_ENV = $blueEnv.EnvironmentName
                $env:GREEN_EB_ENV = $greenEnv.EnvironmentName
                Write-Host "[INFO] Live AWS targets: Blue=$($env:BLUE_URL) | Green=$($env:GREEN_URL)" -ForegroundColor Green
            } else {
                Write-Host "[WARN] Live Ready/Green AWS pair not found; falling back to local controlled Blue/Green." -ForegroundColor Yellow
            }
        }
    }

    $argsList = @("testing/run_all.py", "--run-id", $RunId)
    if ($IncludeHeavy) {
        $argsList += "--include-heavy"
    }

    python @argsList
    $exitCode = $LASTEXITCODE

    Write-Host "`n============================================================" -ForegroundColor Green
    Write-Host "TESTING & REPORT GENERATION COMPLETE ($RunId)" -ForegroundColor Green
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host "HTML Dashboard : $(Join-Path $RootDir 'reports\html\index.html')"
    Write-Host "Charts Folder  : $(Join-Path $RootDir 'reports\charts')"
    Write-Host "Markdown Reports: $(Join-Path $RootDir 'reports\final')"
    Write-Host "Grafana Live   : http://localhost:3000"
    Write-Host "Prometheus     : http://localhost:9090"

    if ($OpenReport) {
        Start-Process (Join-Path $RootDir "reports\html\index.html")
    }

    exit $exitCode
} finally {
    Pop-Location
}
