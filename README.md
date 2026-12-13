# Blue-Green CI/CD Pipeline for a Production Web Application

A production-style DevOps portfolio project demonstrating automated **Blue-Green deployments** on **AWS Elastic Beanstalk**, provisioned with modular **Terraform**, automated with **GitHub Actions** + **AWS IAM OIDC**, and instrumented with **Prometheus**, **Grafana**, and **AWS CloudWatch**.

> This project evolves an existing two-folder Elastic Beanstalk Terraform demo (`app-v1` / `app-v2` with manual CNAME swaps) into a unified, tested, CI/CD-driven release pipeline with remote state locking, least-privilege OIDC authentication, automated pre-swap smoke validation, and automatic post-swap rollback.

---

## Architecture Overview

```mermaid
flowchart TB
  Dev[Developer Push / PR] --> GHA[GitHub Actions CI/CD]
  GHA -->|1. Lint, Test, npm audit, Zip| Artifact[Versioned Release Bundle]
  GHA -->|2. OIDC STS AssumeRole| OIDC[AWS IAM OIDC Provider]
  OIDC -->|Least-Privilege Temp Creds| S3[(S3 Artifacts Bucket)]
  Artifact --> S3

  GHA -->|3. Deploy to Inactive Slot| EBApp[Elastic Beanstalk App]
  EBApp --> Blue[Blue Environment\nALB + ASG EC2 t3.micro]
  EBApp --> Green[Green Environment\nALB + ASG EC2 t3.micro]

  GHA -->|4. Health Wait + Smoke Test| InactiveALB[Inactive Staging CNAME]
  GHA -->|5. Swap CNAMEs & Verify Prod| ProdCNAME[Production CNAME]
  ProdCNAME -->|Users| Blue
  Blue -.->|Logs & Alarms| CW[AWS CloudWatch + SNS]
  Green -.->|Logs & Alarms| CW

  subgraph LocalObservability["Local Monitoring Stack (Docker Compose)"]
    LocalApp[Node.js App :8080/metrics] --> Prom[Prometheus :9090]
    Prom --> Graf[Grafana :3000]
  end
```

---

## Repository Structure

```text
Blue-Green-CI-CD-Production-App/
├── application/                        # Unified Node.js 20 + Express web app
│   ├── src/
│   │   ├── app.js                      # Express routes (/, /health, /version, /metrics, /api/*)
│   │   ├── config.js                   # Env & build metadata (version.json) loader
│   │   ├── metrics.js                  # Prometheus prom-client metrics registry
│   │   └── server.js                   # HTTP server & SIGTERM/SIGINT graceful draining
│   ├── tests/app.test.js               # Node.js built-in test suite
│   ├── Dockerfile                      # Non-root Alpine container for local/CI verification
│   ├── Procfile                        # Elastic Beanstalk AL2023 startup command
│   ├── eslint.config.mjs               # ESLint flat config
│   └── package.json
├── infrastructure/terraform/
│   ├── bootstrap/                      # S3 state bucket + DynamoDB lock table
│   ├── modules/
│   │   ├── networking/                 # Default VPC lookup, ALB SG, private EC2 SG
│   │   ├── storage/                    # Versioned, encrypted, TLS-only S3 artifacts bucket
│   │   ├── iam/                        # EB roles + GitHub OIDC least-privilege deploy role
│   │   ├── elastic_beanstalk/          # EB app + Blue/Green environments (for_each)
│   │   └── monitoring/                 # CloudWatch Alarms, SNS topic, Overview Dashboard
│   └── environments/prod/              # Production root stack + tfvars/backend examples
├── .github/workflows/
│   ├── ci.yml                          # PR/Push CI: lint, test, npm audit, package, docker build
│   ├── deploy.yml                      # Blue-Green CD with concurrency lock & auto-rollback
│   └── terraform.yml                   # Terraform fmt/validate, plan, and gated apply
├── monitoring/
│   ├── prometheus/                     # prometheus.yml & alerts.yml
│   └── grafana/                        # Provisioned datasource & app-overview dashboard
├── scripts/
│   ├── package-app.sh / .ps1           # Deterministic release bundler
│   ├── detect-active-env.sh            # Resolves active prod vs inactive staging EB slot
│   ├── wait-for-eb-health.sh           # Polls EB Status=Ready & Health=Green
│   ├── smoke-test.sh                   # Pre-swap & post-swap HTTP/JSON assertions
│   ├── deploy-blue-green.sh            # Full idempotent orchestrator + auto-rollback
│   └── swap-environments.ps1           # Manual emergency CNAME swap helper
├── docs/                               # Deep-dive interview-ready documentation
├── docker-compose.yml                  # Local app + Prometheus + Grafana stack
├── .env.example                        # Safe environment variable template
└── .gitignore
```

---

## Local Quick Start

### 1. Run Application & Tests Locally

```bash
cd application
npm ci
npm run lint
npm test
npm start
```

Verify endpoints in another terminal:

```bash
curl http://localhost:8080/health
curl http://localhost:8080/version
curl http://localhost:8080/api/info
curl http://localhost:8080/metrics
```

### 2. Run Local Prometheus + Grafana Stack

```bash
docker compose up --build
```

- Application: `http://localhost:8080`
- Prometheus UI: `http://localhost:9090`
- Grafana UI: `http://localhost:3000` (default local credentials in `.env.example`: `admin` / `changeme-local-only`)

### 3. Validate Terraform Locally (No AWS Account Required)

```bash
cd infrastructure/terraform
terraform fmt -check -recursive

cd bootstrap
terraform init -backend=false
terraform validate

cd ../environments/prod
terraform init -backend=false
terraform validate
```

---

## AWS Provisioning & GitHub Actions Setup

> **Cost & Safety Warning:** Provisioning AWS Elastic Beanstalk creates EC2 instances and Application Load Balancers that incur hourly AWS charges even when idle. Never run `terraform apply` unless you intend to provision billable AWS resources, and always run `terraform destroy` (or `.\scripts\destroy-all.ps1`) when finished testing.

### Automated One-Command Setup (Windows PowerShell)

Once `aws configure` is authenticated and your GitHub remote is added:

```powershell
.\scripts\setup-all.ps1
```

This automates remote-state bootstrap, `backend.hcl` + `terraform.tfvars` generation, existing OIDC provider detection, app ZIP packaging, Blue-Green Elastic Beanstalk provisioning, and (if a `GITHUB_TOKEN` is supplied) GitHub Repository Variables + Environments creation. Tear down with `.\scripts\destroy-all.ps1`.

### Manual Step-by-Step Alternative

1. **Bootstrap Terraform Remote State** (`infrastructure/terraform/bootstrap`):
   - `terraform init && terraform apply` (with your AWS CLI credentials configured).
   - Copy the printed `backend_config_snippet` output into `infrastructure/terraform/environments/prod/backend.hcl` (git-ignored).
2. **Provision Production Infrastructure** (`infrastructure/terraform/environments/prod`):
   - Copy `terraform.tfvars.example` to `terraform.tfvars` and set `github_org`, `github_repo`, and a unique `app_name`.
   - Optionally package an initial bootstrap bundle via `./scripts/package-app.sh` and pass `-var="bootstrap_artifact_path=../../../dist/app-1.0.0-local.zip"`.
   - Run `terraform init -backend-config=backend.hcl`, review `terraform plan`, and `terraform apply`.
3. **Configure GitHub Repository Settings**:
   - Create GitHub Environments `production` and `production-infra` with required reviewers.
   - Set Repository Variables:
     - `AWS_DEPLOY_ROLE_ARN` = Terraform output `github_deploy_role_arn`
     - `ARTIFACTS_S3_BUCKET` = Terraform output `artifacts_s3_bucket`
     - `EB_APP_NAME` = `bluegreen-prod-app`
     - `AWS_REGION` = `us-east-1`
   - Optionally set Repository Secret `METRICS_AUTH_TOKEN` (matching Terraform `metrics_auth_token`) so `/metrics` requires Bearer auth in AWS.

---

## Detailed Documentation

- [Architecture & Component Decisions](docs/architecture.md)
- [Blue-Green Deployment Lifecycle](docs/deployment-flow.md)
- [Failure Scenarios & Rollback Strategy](docs/rollback-strategy.md)
- [Monitoring: Prometheus, Grafana & CloudWatch](docs/monitoring.md)
- [Security, IAM OIDC & Secrets](docs/security.md)
- [AWS Cost Estimation & Savings](docs/cost-estimation.md)
