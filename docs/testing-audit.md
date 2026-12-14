# Phase 1 — Testing, Observability & Benchmarking Audit

This document audits the existing **Blue-Green CI/CD Pipeline for a Production Web Application** repository prior to implementing the automated testing, performance benchmarking, failure injection, regression detection, and reporting framework.

---

## 1. Existing System Inventory

### 1.1 Application Stack & Endpoints (`application/`)
- **Runtime & Framework:** Node.js (`engines >= 20.0.0`) with Express `4.21.2`, packaged for AWS Elastic Beanstalk AL2023 (`Procfile`: `web: node src/server.js`) and Docker (`node:20-alpine` non-root `appuser`).
- **Source Modules:**
  - `application/src/server.js` — HTTP listener and `SIGTERM`/`SIGINT` graceful connection draining (flips `state.isDraining = true`, 10s force-exit timeout).
  - `application/src/app.js` — Express router, structured JSON access logs, timing-safe Bearer auth for `/metrics`, request duration/status instrumentation.
  - `application/src/config.js` — Merges `version.json` build metadata with environment variables (`PORT`, `ENVIRONMENT_SLOT`, `METRICS_AUTH_TOKEN`, `ENABLE_NEW_UI`).
  - `application/src/views.js` — Renders Legacy Classic `CloudKart Store` on v1 `blue` vs upgraded `CloudKart Pro` on `green`/v2+.
  - `application/src/metrics.js` — Prometheus `prom-client` `15.1.3` registry.
- **API & Web Endpoints:**
  - `GET /` (HTML storefront with version, Git SHA, and slot badge)
  - `GET /health` (`200` `{status: "healthy"}` or `503` `{status: "draining"}`)
  - `GET /version` (`version`, `gitSha`, `buildTime`, `environment`, `nodeVersion`, `startedAt`)
  - `GET /metrics` (Prometheus text exposition format; optional `Bearer` protection)
  - `GET /api/info`, `GET /api/features`, `GET /api/products`, `POST /api/checkout`
  - Fallback `404` JSON handler

### 1.2 Prometheus Instrumentation
`application/src/metrics.js` already exposes:
- `http_requests_total` (Counter; labels: `method`, `route`, `status_code` — normalized via `req.route ? req.route.path : 'unmatched'`)
- `http_errors_total` (Counter; labels: `method`, `route`, `status_code` for `>= 400`)
- `http_request_duration_seconds` (Histogram; buckets `0.005` to `5.0`, labels: `method`, `route`, `status_code`)
- `app_info` (Gauge; labels: `version`, `environment`, `git_sha`, value `1`)
- `app_uptime_seconds` (Gauge)
- `app_health_status` (Gauge; `1` = healthy, `0` = draining)
- `app_nodejs_*` default Node.js runtime metrics (`collectDefaultMetrics`)

### 1.3 Terraform Architecture & Blue-Green Environments (`infrastructure/terraform/`)
- `bootstrap/` — S3 remote state bucket (`prevent_destroy = true`, versioning, AES256, TLS-only policy, public access blocked) and DynamoDB lock table (`PAY_PER_REQUEST`).
- `environments/prod/` — Wires 5 modules:
  - `networking` — Default VPC, subnets filtered by `aws_ec2_instance_type_offerings`, ALB SG (`80`/optional `443`), private EC2 SG (accepts `8080` *only* from ALB SG).
  - `storage` — Versioned, encrypted, TLS-only S3 artifacts bucket with 90-day lifecycle.
  - `iam` — EB EC2 instance profile, EB service role, GitHub Actions OIDC provider + `github_deploy` role (`AdministratorAccess-AWSElasticBeanstalk` + scoped S3/`PassRole` inline policy).
  - `elastic_beanstalk` — Single EB application with `blue` (`<app>-prod`) and `green` (`<app>-staging`) environments via `for_each`, `HealthCheckPath = /health`, `DeregistrationDelay = 30`, `DisableIMDSv1 = true`, `lifecycle { ignore_changes = [version_label, cname_prefix, solution_stack_name] }`.
  - `monitoring` — CloudWatch Dashboard (`<app>-overview`), SNS topic, and `EnvironmentHealth` + `ApplicationRequests5xx` alarms per slot.

### 1.4 Existing CI/CD, Monitoring & Deployment Tooling
- **Workflows (`.github/workflows/`):** `ci.yml` (lint, unit tests, `npm audit`, zip package, Docker build), `deploy.yml` (OIDC Blue-Green promotion with `concurrency` lock), `terraform.yml` (`fmt`, `validate`, optional `plan`/`apply`).
- **Local Monitoring (`docker-compose.yml`, `monitoring/`):** Prometheus `v2.54.1` scraping `app:8080` + `file_sd_configs`, `alerts.yml` (3 alert rules), and 1 Grafana `11.3.0` dashboard (`app-overview.json`).
- **Deployment & Rollback Scripts (`scripts/`):** `detect-active-env.sh`, `wait-for-eb-health.sh`, `smoke-test.sh`, `deploy-blue-green.sh`, `package-app.sh`, `package-app.ps1`, `swap-environments.ps1`, `setup-all.ps1`, `destroy-all.ps1`.
- **Existing Automated Tests:** `application/tests/app.test.js` (10 tests using Node.js built-in `node --test`) and ESLint `9.17.0`.

---

## 2. Gap Analysis

| Area | What Exists | What Is Missing / Needs Improvement |
| --- | --- | --- |
| **Unit & Coverage Testing** | 10 `node --test` cases; no coverage export or threshold gate | Dedicated unit tests for `config.js`, `metrics.js`, `views.js`, edge cases, and automated line/branch/function coverage reporting |
| **API & Docker Integration Testing** | Basic HTTP assertions in `app.test.js` | Dedicated integration suite verifying response latency, Prometheus metric increments on real requests/4xx/5xx, and live Docker container verification |
| **Infrastructure Security & Policy Testing** | `terraform fmt -check` and `terraform validate` | Checkov static security scanning, structured machine-readable JSON validation report, and IAM/SG/S3/encryption/logging checks |
| **Deployment Logic Testing** | Bash scripts tested only during live AWS runs | Automated local simulation/verification of all 11 Blue-Green lifecycle & rollback state transitions without mutating AWS |
| **Performance Testing (k6)** | None | Full Grafana k6 suite (`smoke.js`, `load.js`, `stress.js`, `spike.js`, `soak.js`, `deployment-continuity.js`) with env-var parameterization & separate check/HTTP thresholds |
| **Prometheus & Grafana Dashboards** | 1 overview dashboard (`app-overview.json`); Prometheus scrapes app | 3 additional dashboards (`Performance Testing`, `Blue-Green Deployment`, `Infrastructure Monitoring` CloudWatch vs Prometheus), plus automated scrape validation |
| **Blue vs Green & Before/After Comparison** | None | Controlled multi-repetition Blue vs Green benchmark runner (mean, median, stddev, min, max) and continuous Before/During/After deployment probe |
| **Failure Injection & Strategy Comparison** | None | 6 controlled local/staging failure injection scenarios and experimental Blue-Green vs Rolling vs Canary comparison harness |
| **Data Analysis, Regression & Reporting** | None | Immutable `RUN_ID`-tagged `reports/` pipeline (raw JSON, normalized CSV, Pandas/Matplotlib charts, automated regression detector `PASS`/`FAIL`/`INCONCLUSIVE`, HTML & Markdown reports) |
| **CI/CD & Academic Documentation** | Basic `ci.yml`/`deploy.yml` and architecture docs | k6 smoke & integration gates in PR CI, scheduled/manual performance workflow, plus 8 evaluation/viva documentation guides |

---

## 3. Components to Preserve vs Implement

- **Preserve Untouched in Core Behaviour:** `application/src/{app.js,config.js,metrics.js,server.js,views.js}`, existing Terraform modules, and existing AWS deployment scripts (`deploy-blue-green.sh`, `detect-active-env.sh`, `smoke-test.sh`, `wait-for-eb-health.sh`).
- **New Engineering Layers Added:**
  - `tests/performance/` (6 parameterized k6 scripts)
  - `testing/` (`unit/`, `integration/`, `infrastructure/`, `deployment/`, `performance/`, `failure-injection/`, `comparison/`, `config/`)
  - `monitoring/grafana/dashboards/` (4 complete provisioned dashboards)
  - `reports/` (`raw/`, `processed/`, `charts/`, `html/`, `final/` generated via Python + Pandas + Matplotlib)
  - Updated `.github/workflows/` (`ci.yml`, `deploy.yml`, `terraform.yml`, `performance.yml`)
  - 8 evaluation & viva preparation docs in `docs/`
