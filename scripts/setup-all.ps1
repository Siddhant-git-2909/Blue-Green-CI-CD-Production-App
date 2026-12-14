<#
.SYNOPSIS
  One-command setup for AWS remote state, Blue-Green Elastic Beanstalk infrastructure,
  and GitHub Actions repository variables/environments.
#>
[CmdletBinding()]
param(
    [string]$AwsRegion = "",
    [string]$AppName = "",
    [string]$GitHubOrg = "",
    [string]$GitHubRepo = "",
    [string]$GitHubToken = $env:GITHUB_TOKEN,
    [switch]$AutoApprove
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$BootstrapDir = Join-Path $RootDir "infrastructure\terraform\bootstrap"
$ProdDir = Join-Path $RootDir "infrastructure\terraform\environments\prod"

function Require-Command {
    param([string]$Name)
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "Required tool '$Name' was not found on PATH. Install it and re-run."
    }
}

function Write-Utf8NoBom {
    param([string]$Path, [string]$Content)
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Content, $utf8NoBom)
}

function Set-GitHubVariable {
    param(
        [string]$Owner,
        [string]$Repo,
        [string]$Name,
        [string]$Value,
        [hashtable]$Headers
    )
    $baseUri = "https://api.github.com/repos/$Owner/$Repo/actions/variables"
    $body = (@{ name = $Name; value = $Value } | ConvertTo-Json -Compress)

    try {
        Invoke-RestMethod -Method Patch -Uri "$baseUri/$Name" -Headers $Headers -Body $body -ContentType "application/json" | Out-Null
        Write-Host "  Updated GitHub variable: $Name" -ForegroundColor Green
    } catch {
        $statusCode = $_.Exception.Response.StatusCode.value__
        if ($statusCode -eq 404) {
            Invoke-RestMethod -Method Post -Uri $baseUri -Headers $Headers -Body $body -ContentType "application/json" | Out-Null
            Write-Host "  Created GitHub variable: $Name" -ForegroundColor Green
        } else {
            throw
        }
    }
}

function Ensure-GitHubEnvironment {
    param(
        [string]$Owner,
        [string]$Repo,
        [string]$EnvironmentName,
        [hashtable]$Headers
    )
    $uri = "https://api.github.com/repos/$Owner/$Repo/environments/$EnvironmentName"
    Invoke-RestMethod -Method Put -Uri $uri -Headers $Headers -Body "{}" -ContentType "application/json" | Out-Null
    Write-Host "  Ensured GitHub environment: $EnvironmentName" -ForegroundColor Green
}

Write-Host "=== 1. Checking Prerequisites & AWS Identity ===" -ForegroundColor Cyan
Require-Command "aws"
Require-Command "terraform"
Require-Command "node"

$callerJson = aws sts get-caller-identity --output json 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] AWS CLI is not authenticated. Run 'aws configure' first and then re-run this script." -ForegroundColor Red
    exit 1
}
$caller = $callerJson | ConvertFrom-Json
$accountId = $caller.Account
Write-Host "AWS Account : $accountId ($($caller.Arn))" -ForegroundColor Gray

if ([string]::IsNullOrWhiteSpace($AwsRegion)) {
    $configuredRegion = (aws configure get region 2>$null)
    $AwsRegion = if ([string]::IsNullOrWhiteSpace($configuredRegion)) { "us-east-1" } else { $configuredRegion.Trim() }
}

if ([string]::IsNullOrWhiteSpace($AppName)) {
    $suffix = $accountId.Substring([Math]::Max(0, $accountId.Length - 6))
    $AppName = "bluegreen-$suffix"
}

# Detect GitHub owner/repo from git remote origin when available
$remoteUrl = (git -C $RootDir remote get-url origin 2>$null)
if ($remoteUrl -match "github\.com[:/]([^/]+)/([^/.]+?)(\.git)?$") {
    if ([string]::IsNullOrWhiteSpace($GitHubOrg)) { $GitHubOrg = $Matches[1] }
    if ([string]::IsNullOrWhiteSpace($GitHubRepo)) { $GitHubRepo = $Matches[2] }
}
if ([string]::IsNullOrWhiteSpace($GitHubOrg)) {
    $gitUser = (git config --global user.name 2>$null)
    $GitHubOrg = if ([string]::IsNullOrWhiteSpace($gitUser)) { "your-github-username" } else { $gitUser.Trim() }
}
if ([string]::IsNullOrWhiteSpace($GitHubRepo)) {
    $GitHubRepo = Split-Path -Leaf $RootDir
}

Write-Host "AWS Region  : $AwsRegion" -ForegroundColor Gray
Write-Host "App Name    : $AppName" -ForegroundColor Gray
Write-Host "GitHub Repo : $GitHubOrg/$GitHubRepo" -ForegroundColor Gray

if (-not $AutoApprove) {
    Write-Host "`n[COST NOTICE] This will provision AWS S3, DynamoDB, IAM OIDC, and 2 Elastic Beanstalk environments (t3.micro + ALB)." -ForegroundColor Yellow
    $confirm = Read-Host "Proceed with AWS provisioning? (yes/no)"
    if ($confirm -ne "yes") {
        Write-Host "Aborted. No AWS resources were created." -ForegroundColor Yellow
        exit 0
    }
}

Write-Host "`n=== 2. Detecting Existing GitHub OIDC Provider & EB Stack in AWS ===" -ForegroundColor Cyan
$createOidc = "true"
$existingOidcArn = ""
$oidcProviders = (aws iam list-open-id-connect-providers --output json | ConvertFrom-Json).OpenIDConnectProviderList
foreach ($provider in $oidcProviders) {
    if ($provider.Arn -like "*token.actions.githubusercontent.com*") {
        $oidcDetails = (aws iam get-open-id-connect-provider --open-id-connect-provider-arn $provider.Arn --output json | ConvertFrom-Json)
        $isManagedHere = $false
        if ($oidcDetails.Tags) {
            foreach ($t in $oidcDetails.Tags) {
                if ($t.Key -eq "Project" -and $t.Value -eq "BlueGreenCICD") {
                    $isManagedHere = $true
                    break
                }
            }
        }
        if ($isManagedHere) {
            $createOidc = "true"
            Write-Host "Found Terraform-managed GitHub OIDC provider: $($provider.Arn) (keeping managed)" -ForegroundColor Green
        } else {
            $createOidc = "false"
            $existingOidcArn = $provider.Arn
            Write-Host "Found pre-existing GitHub OIDC provider: $existingOidcArn (will reuse it)" -ForegroundColor Green
        }
        break
    }
}
if ($createOidc -eq "true" -and [string]::IsNullOrWhiteSpace($existingOidcArn)) {
    Write-Host "Terraform will create/manage the GitHub OIDC provider." -ForegroundColor Gray
}

$availableStacks = (aws elasticbeanstalk list-available-solution-stacks --region $AwsRegion --output json | ConvertFrom-Json).SolutionStacks
$solutionStack = ($availableStacks | Where-Object { $_ -match "^64bit Amazon Linux 2023 .* running Node\.js 20" } | Select-Object -First 1)
if ([string]::IsNullOrWhiteSpace($solutionStack)) {
    $solutionStack = ($availableStacks | Where-Object { $_ -match "^64bit Amazon Linux 2023 .* running Node\.js (22|20|18)" } | Select-Object -First 1)
}
if ([string]::IsNullOrWhiteSpace($solutionStack)) {
    $solutionStack = ($availableStacks | Where-Object { $_ -match "running Node\.js" } | Select-Object -First 1)
}
if ([string]::IsNullOrWhiteSpace($solutionStack)) {
    throw "No Elastic Beanstalk Node.js solution stack found in region $AwsRegion."
}
Write-Host "EB Solution Stack : $solutionStack" -ForegroundColor Green

Write-Host "`n=== 3. Packaging Initial Application Bundle ===" -ForegroundColor Cyan
$bootstrapZip = (Join-Path $RootDir "dist\app-1.0.0-bootstrap.zip") -replace '\\', '/'
if (-not (Test-Path $bootstrapZip)) {
    & (Join-Path $PSScriptRoot "package-app.ps1") -Version "1.0.0" -GitSha "bootstrap"
} else {
    Write-Host "Reusing existing bootstrap bundle: $bootstrapZip" -ForegroundColor Gray
}

Write-Host "`n=== 4. Bootstrapping Terraform Remote State (S3 + DynamoDB) ===" -ForegroundColor Cyan
Push-Location $BootstrapDir
try {
    terraform init -input=false
    if ($LASTEXITCODE -ne 0) { throw "Bootstrap terraform init failed." }

    terraform apply -auto-approve "-input=false" "-var=aws_region=$AwsRegion"
    if ($LASTEXITCODE -ne 0) { throw "Bootstrap terraform apply failed." }

    $bootOut = terraform output -json | ConvertFrom-Json
    $backendContent = @"
bucket         = "$($bootOut.state_bucket_name.value)"
key            = "prod/terraform.tfstate"
region         = "$AwsRegion"
dynamodb_table = "$($bootOut.lock_table_name.value)"
encrypt        = true
"@
    $backendHclPath = Join-Path $ProdDir "backend.hcl"
    Write-Utf8NoBom -Path $backendHclPath -Content ($backendContent + "`n")
    Write-Host "Wrote $backendHclPath" -ForegroundColor Green
} finally {
    Pop-Location
}

Write-Host "`n=== 5. Generating Production terraform.tfvars ===" -ForegroundColor Cyan
$tfvarsPath = Join-Path $ProdDir "terraform.tfvars"
$tfvarsContent = @"
aws_region                  = "$AwsRegion"
app_name                    = "$AppName"
solution_stack_name         = "$solutionStack"
github_org                  = "$GitHubOrg"
github_repo                 = "$GitHubRepo"
instance_type               = "t3.micro"
min_instances               = 1
max_instances               = 2
create_github_oidc_provider = $createOidc
existing_oidc_provider_arn  = "$existingOidcArn"
alert_email                 = ""
"@
Write-Utf8NoBom -Path $tfvarsPath -Content $tfvarsContent
Write-Host "Wrote $tfvarsPath" -ForegroundColor Green

Write-Host "`n=== 6. Provisioning Blue-Green Elastic Beanstalk Infrastructure ===" -ForegroundColor Cyan
Push-Location $ProdDir
try {
    terraform init -reconfigure "-input=false" "-backend-config=backend.hcl"
    if ($LASTEXITCODE -ne 0) { throw "Prod terraform init failed." }

    # Reconcile existing EB environments (e.g., if a previous run tainted or failed mid-create)
    $stateList = @(terraform state list 2>$null)
    foreach ($slot in @("blue", "green")) {
        $addrPlain = "module.elastic_beanstalk.aws_elastic_beanstalk_environment.slot[`"$slot`"]"
        $addrEscaped = "module.elastic_beanstalk.aws_elastic_beanstalk_environment.slot[\`"$slot\`"]"
        $envName = "$AppName-$slot"
        $descRaw = aws elasticbeanstalk describe-environments --application-name $AppName --environment-names $envName --region $AwsRegion --no-include-deleted --output json 2>$null
        $ebEnv = $null
        if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($descRaw)) {
            $ebEnv = ($descRaw | ConvertFrom-Json).Environments | Where-Object { $_.Status -ne "Terminated" -and $_.Status -ne "Terminating" } | Select-Object -First 1
        }

        if ($ebEnv) {
            if ($stateList -contains $addrPlain) {
                if (terraform state show $addrEscaped | Select-String -Pattern "\(tainted\)" -Quiet) {
                    Write-Host "Untainting existing EB environment '$envName' in Terraform state..." -ForegroundColor Yellow
                    terraform untaint $addrEscaped | Out-Null
                }
            } else {
                Write-Host "Importing existing EB environment '$envName' ($($ebEnv.EnvironmentId)) into Terraform state..." -ForegroundColor Yellow
                terraform import "-input=false" "-var=bootstrap_artifact_path=$bootstrapZip" $addrEscaped $ebEnv.EnvironmentId
                if ($LASTEXITCODE -ne 0) { throw "Failed to import existing EB environment $envName." }
            }
        }
    }

    # If the target bootstrap version already exists in EB and existing environments point to an older version (e.g. bootstrap-v1),
    # move environments onto the new version first so Terraform can cleanly remove any deposed version.
    $zipMd5 = (Get-FileHash -Path $bootstrapZip -Algorithm MD5).Hash.ToLower().Substring(0, 8)
    $expectedVersionLabel = "$AppName-bootstrap-$zipMd5"
    $verExists = aws elasticbeanstalk describe-application-versions --application-name $AppName --version-labels $expectedVersionLabel --region $AwsRegion --query "ApplicationVersions[0].VersionLabel" --output text 2>$null
    if ($LASTEXITCODE -eq 0 -and $verExists -eq $expectedVersionLabel) {
        $updatedAny = $false
        foreach ($slot in @("blue", "green")) {
            $envName = "$AppName-$slot"
            $descRaw = aws elasticbeanstalk describe-environments --application-name $AppName --environment-names $envName --region $AwsRegion --no-include-deleted --output json 2>$null
            if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($descRaw)) {
                $ebEnv = ($descRaw | ConvertFrom-Json).Environments | Where-Object { $_.Status -ne "Terminated" -and $_.Status -ne "Terminating" } | Select-Object -First 1
                if ($ebEnv -and ($ebEnv.VersionLabel -ne $expectedVersionLabel -or $ebEnv.Health -ne "Green")) {
                    Write-Host "Updating '$envName' to '$expectedVersionLabel' before Terraform cleanup..." -ForegroundColor Yellow
                    aws elasticbeanstalk update-environment --application-name $AppName --environment-name $envName --version-label $expectedVersionLabel --region $AwsRegion | Out-Null
                    if ($LASTEXITCODE -ne 0) { throw "Failed to update EB environment $envName." }
                    $updatedAny = $true
                }
            }
        }
        if ($updatedAny) {
            $deadline = (Get-Date).AddMinutes(8)
            while ((Get-Date) -lt $deadline) {
                $envs = (aws elasticbeanstalk describe-environments --application-name $AppName --region $AwsRegion --no-include-deleted --output json | ConvertFrom-Json).Environments | Where-Object { $_.Status -ne "Terminated" -and $_.Status -ne "Terminating" }
                $summary = ($envs | ForEach-Object { "$($_.EnvironmentName)=$($_.Status)/$($_.Health)" }) -join ", "
                Write-Host "[WAIT] $summary" -ForegroundColor Gray
                $notReady = @($envs | Where-Object { $_.Status -ne "Ready" -or $_.Health -ne "Green" })
                if ($envs.Count -ge 2 -and $notReady.Count -eq 0) {
                    Write-Host "[SUCCESS] Both Blue and Green environments are Ready & Green!" -ForegroundColor Green
                    break
                }
                Start-Sleep -Seconds 15
            }
        }
    }

    terraform apply -auto-approve "-input=false" "-var=bootstrap_artifact_path=$bootstrapZip"
    if ($LASTEXITCODE -ne 0) { throw "Prod terraform apply failed." }

    $tfOut = terraform output -json | ConvertFrom-Json
} finally {
    Pop-Location
}

# Ensure both Blue & Green slots are running the latest POSIX bootstrap bundle and reach Green health
$zipMd5 = (Get-FileHash -Path $bootstrapZip -Algorithm MD5).Hash.ToLower().Substring(0, 8)
$expectedVersionLabel = "$AppName-bootstrap-$zipMd5"
Write-Host "`n=== 6b. Verifying Both Blue & Green Environments Are Healthy ($expectedVersionLabel) ===" -ForegroundColor Cyan

foreach ($slot in @("blue", "green")) {
    $envName = "$AppName-$slot"
    $envInfo = (aws elasticbeanstalk describe-environments --application-name $AppName --environment-names $envName --region $AwsRegion --no-include-deleted --output json | ConvertFrom-Json).Environments[0]
    if ($envInfo.VersionLabel -ne $expectedVersionLabel -or $envInfo.Health -ne "Green") {
        Write-Host "Updating '$envName' (current: version=$($envInfo.VersionLabel), health=$($envInfo.Health)) to '$expectedVersionLabel'..." -ForegroundColor Yellow
        aws elasticbeanstalk update-environment --application-name $AppName --environment-name $envName --version-label $expectedVersionLabel --region $AwsRegion | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Failed to update EB environment $envName." }
    }
}

$deadline = (Get-Date).AddMinutes(8)
while ((Get-Date) -lt $deadline) {
    $envs = (aws elasticbeanstalk describe-environments --application-name $AppName --region $AwsRegion --no-include-deleted --output json | ConvertFrom-Json).Environments | Where-Object { $_.Status -ne "Terminated" -and $_.Status -ne "Terminating" }
    $summary = ($envs | ForEach-Object { "$($_.EnvironmentName)=$($_.Status)/$($_.Health)" }) -join ", "
    Write-Host "[WAIT] $summary" -ForegroundColor Gray
    $notReady = @($envs | Where-Object { $_.Status -ne "Ready" -or $_.Health -ne "Green" })
    if ($envs.Count -ge 2 -and $notReady.Count -eq 0) {
        Write-Host "[SUCCESS] Both Blue and Green environments are Ready & Green!" -ForegroundColor Green
        break
    }
    Start-Sleep -Seconds 15
}

$deployRoleArn = $tfOut.github_deploy_role_arn.value
$artifactsBucket = $tfOut.artifacts_s3_bucket.value
$ebAppName = $tfOut.application_name.value
$prodUrl = $tfOut.initial_production_url.value
$stagingUrl = $tfOut.initial_staging_url.value

# Register live AWS Elastic Beanstalk URLs for local Prometheus + Grafana scraping
$promTargetsDir = Join-Path $RootDir "monitoring\prometheus\targets"
New-Item -ItemType Directory -Force -Path $promTargetsDir | Out-Null
$prodHost = ($prodUrl -replace '^https?://', '').TrimEnd('/') + ":80"
$stagingHost = ($stagingUrl -replace '^https?://', '').TrimEnd('/') + ":80"
$awsTargets = @(
    @{
        targets = @($prodHost)
        labels  = @{ service = "bluegreen-production-app"; env_role = "aws-production" }
    },
    @{
        targets = @($stagingHost)
        labels  = @{ service = "bluegreen-production-app"; env_role = "aws-staging" }
    }
)
$awsTargetsPath = Join-Path $promTargetsDir "aws-eb.json"
Write-Utf8NoBom -Path $awsTargetsPath -Content (($awsTargets | ConvertTo-Json -Depth 4) + "`n")
Write-Host "Updated Prometheus live AWS targets at $awsTargetsPath" -ForegroundColor Green

Write-Host "`n=== 7. Configuring GitHub Repository Variables & Environments ===" -ForegroundColor Cyan
if ([string]::IsNullOrWhiteSpace($GitHubToken)) {
    Write-Host "Optional: Provide a GitHub Personal Access Token (repo + admin/actions scope) to auto-configure GitHub Variables & Environments," -ForegroundColor Yellow
    Write-Host "or press Enter to skip and paste the 4 values manually." -ForegroundColor Yellow
    $secToken = Read-Host "GitHub Token (hidden, optional)" -AsSecureString
    if ($secToken.Length -gt 0) {
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secToken)
        try {
            $GitHubToken = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
        } finally {
            [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
    }
}

$githubConfigured = $false
if (-not [string]::IsNullOrWhiteSpace($GitHubToken)) {
    try {
        $headers = @{
            Authorization          = "Bearer $GitHubToken"
            Accept                 = "application/vnd.github+json"
            "X-GitHub-Api-Version" = "2022-11-28"
        }
        Set-GitHubVariable -Owner $GitHubOrg -Repo $GitHubRepo -Name "AWS_DEPLOY_ROLE_ARN" -Value $deployRoleArn -Headers $headers
        Set-GitHubVariable -Owner $GitHubOrg -Repo $GitHubRepo -Name "ARTIFACTS_S3_BUCKET" -Value $artifactsBucket -Headers $headers
        Set-GitHubVariable -Owner $GitHubOrg -Repo $GitHubRepo -Name "EB_APP_NAME" -Value $ebAppName -Headers $headers
        Set-GitHubVariable -Owner $GitHubOrg -Repo $GitHubRepo -Name "AWS_REGION" -Value $AwsRegion -Headers $headers
        Ensure-GitHubEnvironment -Owner $GitHubOrg -Repo $GitHubRepo -EnvironmentName "production" -Headers $headers
        Ensure-GitHubEnvironment -Owner $GitHubOrg -Repo $GitHubRepo -EnvironmentName "production-infra" -Headers $headers
        $githubConfigured = $true
    } catch {
        Write-Host "[WARN] GitHub API setup failed: $($_.Exception.Message)" -ForegroundColor Yellow
    }
}

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "SETUP COMPLETE" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host "Production URL : $prodUrl"
Write-Host "Staging URL    : $stagingUrl"

if (-not $githubConfigured) {
    Write-Host "`nPaste these 4 Repository Variables at:" -ForegroundColor Yellow
    Write-Host "https://github.com/$GitHubOrg/$GitHubRepo/settings/variables/actions" -ForegroundColor Cyan
    Write-Host "  AWS_DEPLOY_ROLE_ARN  = $deployRoleArn"
    Write-Host "  ARTIFACTS_S3_BUCKET  = $artifactsBucket"
    Write-Host "  EB_APP_NAME          = $ebAppName"
    Write-Host "  AWS_REGION           = $AwsRegion"
}

Write-Host "`nWhen finished with your demo, tear down AWS resources to stop billing:" -ForegroundColor Yellow
Write-Host "  .\scripts\destroy-all.ps1" -ForegroundColor Cyan
