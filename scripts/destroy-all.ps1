<#
.SYNOPSIS
  Safely tears down the Blue-Green Elastic Beanstalk AWS environment to stop billing.
  Empties the versioned S3 artifacts bucket first so Terraform destroy succeeds cleanly.
#>
[CmdletBinding()]
param(
    [switch]$AutoApprove
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$ProdDir = Join-Path $RootDir "infrastructure\terraform\environments\prod"

if (-not (Test-Path (Join-Path $ProdDir "backend.hcl"))) {
    Write-Host "[INFO] backend.hcl not found; nothing deployed via setup-all.ps1." -ForegroundColor Yellow
    exit 0
}

if (-not $AutoApprove) {
    $confirm = Read-Host "Destroy all Blue-Green AWS resources in environments/prod? (yes/no)"
    if ($confirm -ne "yes") {
        Write-Host "Aborted." -ForegroundColor Yellow
        exit 0
    }
}

Push-Location $ProdDir
try {
    $bucket = (terraform output -raw artifacts_s3_bucket 2>$null)
    if (-not [string]::IsNullOrWhiteSpace($bucket)) {
        Write-Host "=== Emptying versioned S3 artifacts bucket: $bucket ===" -ForegroundColor Cyan
        $versionsJson = aws s3api list-object-versions --bucket $bucket --output json 2>$null
        if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($versionsJson)) {
            $parsed = $versionsJson | ConvertFrom-Json
            $objectsToDelete = @()
            if ($parsed.Versions) {
                foreach ($v in $parsed.Versions) {
                    $objectsToDelete += @{ Key = $v.Key; VersionId = $v.VersionId }
                }
            }
            if ($parsed.DeleteMarkers) {
                foreach ($d in $parsed.DeleteMarkers) {
                    $objectsToDelete += @{ Key = $d.Key; VersionId = $d.VersionId }
                }
            }
            if ($objectsToDelete.Count -gt 0) {
                $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
                for ($i = 0; $i -lt $objectsToDelete.Count; $i += 500) {
                    $end = [Math]::Min($i + 499, $objectsToDelete.Count - 1)
                    $batch = $objectsToDelete[$i..$end]
                    $payloadFile = [System.IO.Path]::GetTempFileName()
                    try {
                        $payload = @{ Objects = @($batch); Quiet = $true } | ConvertTo-Json -Depth 4 -Compress
                        [System.IO.File]::WriteAllText($payloadFile, $payload, $utf8NoBom)
                        aws s3api delete-objects --bucket $bucket --delete "file://$payloadFile" | Out-Null
                    } finally {
                        Remove-Item $payloadFile -Force -ErrorAction SilentlyContinue
                    }
                }
                Write-Host "Deleted $($objectsToDelete.Count) object version(s) from $bucket." -ForegroundColor Green
            }
        }
    }

    Write-Host "=== Running terraform destroy in environments/prod ===" -ForegroundColor Cyan
    terraform destroy -auto-approve "-input=false"
    if ($LASTEXITCODE -ne 0) { throw "terraform destroy failed." }

    $awsTargetsPath = Join-Path $RootDir "monitoring\prometheus\targets\aws-eb.json"
    if (Test-Path $awsTargetsPath) {
        Remove-Item $awsTargetsPath -Force -ErrorAction SilentlyContinue
    }
    Write-Host "[SUCCESS] Production Blue-Green AWS resources destroyed." -ForegroundColor Green
} finally {
    Pop-Location
}
