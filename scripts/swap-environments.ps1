# Helper script for manual / emergency Blue-Green CNAME swap on Windows PowerShell.
param(
    [Parameter(Mandatory = $false)]
    [string]$Region = "us-east-1",

    [Parameter(Mandatory = $false)]
    [string]$SourceEnv = "",

    [Parameter(Mandatory = $false)]
    [string]$DestinationEnv = "",

    [switch]$AutoApprove
)

$ErrorActionPreference = "Stop"

Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "Blue-Green Environment CNAME Swap" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan

if ([string]::IsNullOrWhiteSpace($SourceEnv) -or [string]::IsNullOrWhiteSpace($DestinationEnv)) {
    $tfDir = Join-Path (Split-Path -Parent $PSScriptRoot) "infrastructure\terraform\environments\prod"
    Write-Host "Reading environment names from Terraform output in $tfDir..." -ForegroundColor Yellow
    Push-Location $tfDir
    try {
        $tfOutput = terraform output -json | ConvertFrom-Json
        $SourceEnv = $tfOutput.blue_environment_name.value
        $DestinationEnv = $tfOutput.green_environment_name.value
    } finally {
        Pop-Location
    }
}

Write-Host "Source Environment      : $SourceEnv" -ForegroundColor Blue
Write-Host "Destination Environment : $DestinationEnv" -ForegroundColor Green

if (-not $AutoApprove) {
    $confirm = Read-Host "Proceed with CNAME swap? (yes/no)"
    if ($confirm -ne "yes") {
        Write-Host "Aborted." -ForegroundColor Yellow
        exit 0
    }
}

aws elasticbeanstalk swap-environment-cnames `
    --source-environment-name $SourceEnv `
    --destination-environment-name $DestinationEnv `
    --region $Region

Write-Host "[SUCCESS] CNAME swap initiated. Allow 1-2 minutes for DNS propagation and verify /version." -ForegroundColor Green
