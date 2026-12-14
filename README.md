# Blue-Green CI/CD Pipeline for a Production Web Application

An industry-relevant DevOps & Site Reliability Engineering (SRE) project demonstrating **automated Blue-Green deployments** on **AWS Elastic Beanstalk**, provisioned via **modular Terraform**, automated through **GitHub Actions + AWS IAM OIDC**, instrumented with **Prometheus, Grafana, and AWS CloudWatch**, and evaluated using **Grafana k6 benchmarking, failure injection, regression detection, and automated HTML/Markdown/CSV reporting**.

---

## 1. How the System Works (Step-by-Step)

```mermaid
flowchart TB
  Dev[Developer Push / PR] --> CI[GitHub Actions CI/CD]
  CI -->|1. Lint, Unit+Cov, Integration, k6 Smoke, Zip| Bundle[Versioned ZIP Artifact]
  CI -->|2. OIDC STS AssumeRole| OIDC[AWS IAM OIDC Provider]
  OIDC -->|Temporary Creds| S3[(S3 Artifacts Bucket)]
  Bundle --> S3

  CI -->|3. Deploy to Inactive Slot| EB[Elastic Beanstalk App]
  EB --> Blue[Blue Slot\nCloudKart v1 Classic\nALB + ASG t3.micro]
  EB --> Green[Green Slot\nCloudKart Pro v2\nALB + ASG t3.micro]

  CI -->|4. Health Wait + Smoke Test| StagingURL[Staging CNAME]
  CI -->|5. Swap CNAMEs & Verify Prod| ProdURL[Production CNAME]
  ProdURL -->|Users| Green
  CI -.->|6. Revert Swap on Post-Swap Failure| Blue

  Blue -.->|Logs & Alarms| CW[AWS CloudWatch + SNS]
  Green -.->|Logs & Alarms| CW

  subgraph LocalEval["Local Observability & SRE Evaluation"]
    Prom[Prometheus :9090] -->|Scrapes /metrics| ProdURL
    Prom -->|Scrapes /metrics| LocalApp[Docker App :8080]
    Prom --> Graf[Grafana :3000\n4 Provisioned Dashboards]
    CW --> Graf
    K6[Grafana k6 + Python Suite] --> Reports[HTML, MD, CSV, PNG Charts]
  end
```

### End-to-End Lifecycle
1. **Infrastructure Provisioning (`infrastructure/terraform/` + `scripts/setup-all.ps1`):**
   - `bootstrap/` creates an encrypted, versioned S3 bucket and DynamoDB `LockID` table for safe remote Terraform state.
   - `environments/prod/` wires 5 Terraform modules (`networking`, `storage`, `iam`, `elastic_beanstalk`, `monitoring`) to create two identical Elastic Beanstalk environments (`blue` and `green`), isolated EC2 security groups behind ALBs, a GitHub OIDC IAM role, and CloudWatch alarms/dashboards.
2. **Differentiated Demo Application (`application/`):**
   - A unified Node.js + Express e-commerce app (**CloudKart**).
   - **Blue (`v1.x`)** renders the baseline **CloudKart Store (Classic Edition)** with 4 products and minimal features.
   - **Green (`v2.x`)** renders **CloudKart Pro (Next-Gen Edition)** with 6 products, live search, category filters, discount pricing, slide-out cart drawer, and `POST /api/checkout`.
   - Both expose `/health` (returning `503` during `SIGTERM` graceful draining), `/version`, `/api/info`, `/api/features`, `/api/products`, and Prometheus `/metrics`.
3. **CI Validation (`ci.yml`):**
   - On every pull request or push: runs ESLint, Node.js unit tests with V8 coverage, API & Prometheus integration tests, deployment lifecycle & failure-injection tests, `npm audit`, Terraform `fmt`/`validate` + Checkov, k6 smoke gate, ZIP packaging, and Docker build verification.
4. **Blue-Green CD & Auto-Rollback (`deploy.yml` + `scripts/deploy-blue-green.sh`):**
   - Acquires a `concurrency` lock so two production deployments never collide.
   - Authenticates to AWS passwordlessly via **GitHub OIDC** (`AssumeRoleWithWebIdentity`).
   - `detect-active-env.sh` queries Elastic Beanstalk to find which slot holds `-prod` (Active) and which holds `-staging` (Inactive Target).
   - Uploads the versioned ZIP to S3, creates an EB application version, and deploys **only to the inactive slot**.
   - Waits for `Status=Ready` & `Health=Green`, runs `smoke-test.sh` against the staging URL, and then runs `aws elasticbeanstalk swap-environment-cnames`.
   - Verifies the live production URL (3 consecutive passes). If post-swap verification fails, automatically calls `swap-environment-cnames` in reverse to roll back to the warm previous environment.
5. **Observability (`monitoring/` + `docker-compose.yml`):**
   - Prometheus scrapes both local Docker app (`app:8080`) and live AWS Elastic Beanstalk endpoints (via `file_sd_configs` in `monitoring/prometheus/targets/aws-eb.json`).
   - Grafana provisions **4 dashboards** combining Prometheus application metrics and AWS CloudWatch infrastructure metrics.
6. **Automated SRE Testing, Benchmarking & Reporting (`testing/` + `tests/performance/` + `reports/`):**
   - `testing/run_all.py` (or `scripts/run-demo-tests.ps1`) executes unit, integration, infrastructure, deployment lifecycle, k6 smoke & load, 3-repetition alternating Blue vs Green comparison, continuous Before/During/After deployment probe, and 6 failure-injection scenarios under a unique immutable `RUN_ID`.
   - Python (`pandas` + `matplotlib`) normalizes results into CSV/JSON, generates PNG comparison charts, runs the regression detector (`PASS`/`FAIL`/`INCONCLUSIVE`), and builds `reports/html/index.html` plus Markdown evaluation reports.

---

## 2. Complete Repository Structure & File-by-File Explanation

### Root Files
| File | Purpose |
| --- | --- |
| `README.md` | Complete project architecture, step-by-step lifecycle, and file-by-file documentation. |
| `docker-compose.yml` | Runs local Node.js `app` (`:8080`), `prometheus` (`:9090` with remote-write receiver), and `grafana` (`:3000` with read-only `~/.aws` mount for CloudWatch). |
| `.env.example` | Safe template of environment variables (`PORT`, `APP_VERSION`, `GF_SECURITY_ADMIN_USER`, etc.) without real secrets. |
| `.gitignore` | Prevents committing `node_modules/`, `.terraform/`, `*.tfstate`, `*.tfvars`, `backend.hcl`, `dist/`, `*.zip`, `.env`, `reports/raw/`, and `__pycache__/`. |
| `.gitattributes` | Enforces LF line endings on `*.sh` scripts (preventing CRLF errors on Linux CI runners) and CRLF on `*.ps1` scripts. |

### `.github/workflows/` — CI/CD Automation
| File | Purpose |
| --- | --- |
| `ci.yml` | Runs on PRs/pushes: ESLint, unit tests + coverage, integration tests, deployment & failure-injection tests, `npm audit`, k6 smoke test, ZIP packaging, Docker build, and Terraform + Checkov checks. |
| `deploy.yml` | Blue-Green CD pipeline on merge to `main`: validates & packages app, authenticates via AWS IAM OIDC, and runs `scripts/deploy-blue-green.sh` with concurrency locking. |
| `terraform.yml` | Runs `terraform fmt -check`, `terraform validate`, Checkov security scan, and optional gated `plan`/`apply` using `production-infra` GitHub Environment. |
| `performance.yml` | Separately scheduled (weekly) and manual workflow for heavy `load`, `stress`, `spike`, `soak`, and `blue-green-comparison` k6 benchmarks. |

### `application/` — Node.js Express Web App
| File | Purpose |
| --- | --- |
| `package.json` & `package-lock.json` | Defines app metadata, current release version, scripts (`start`, `lint`, `test`), and pinned dependencies (`express`, `prom-client`, `eslint`). |
| `Procfile` | Elastic Beanstalk AL2023 startup command (`web: node src/server.js`). |
| `Dockerfile` & `.dockerignore` | Non-root `node:20-alpine` image with container `HEALTHCHECK` against `/health`. |
| `eslint.config.mjs` | ESLint v9 flat configuration for `src/` and `tests/`. |
| `src/server.js` | Boots HTTP server and handles `SIGTERM`/`SIGINT` graceful draining (`isDraining = true` → `/health` returns `503`). |
| `src/app.js` | Express routes (`/`, `/health`, `/version`, `/metrics`, `/api/info`, `/api/features`, `/api/products`, `POST /api/checkout`, `404` JSON), structured logs, and Bearer auth on `/metrics`. |
| `src/config.js` | Loads runtime configuration from environment variables and generated `version.json` build metadata. |
| `src/metrics.js` | Configures `prom-client` metrics (`http_requests_total`, `http_errors_total`, `http_request_duration_seconds`, `app_info`, `app_uptime_seconds`, `app_health_status`, `app_nodejs_*`). |
| `src/views.js` | Renders Legacy `CloudKart Store` on v1 `blue` vs upgraded `CloudKart Pro` storefront on `green`/v2+, plus shared product catalogs. |
| `tests/app.test.js` | Core endpoint, draining, Prometheus `/metrics`, auth, and storefront tests (`node --test`). |
| `tests/unit-modules.test.js` | Unit tests covering `config.js`, `views.js`, `metrics.js`, XSS escaping, corrupt metadata handling, and input validation. |

### `infrastructure/terraform/` — Modular AWS Infrastructure
| File | Purpose |
| --- | --- |
| `bootstrap/main.tf`, `variables.tf`, `outputs.tf`, `versions.tf` | Provisions S3 state bucket (`prevent_destroy`, versioning, AES-256, TLS-only) and DynamoDB lock table; prints `backend.hcl` snippet. |
| `environments/prod/main.tf`, `variables.tf`, `outputs.tf`, `versions.tf` | Production root stack wiring all 5 modules (`networking`, `storage`, `iam`, `elastic_beanstalk`, `monitoring`) and exporting URLs & role ARNs. |
| `environments/prod/backend.tf`, `backend.hcl.example` | Partial S3 backend declaration and example configuration template. |
| `environments/prod/terraform.tfvars.example` | Example variable template for AWS region, GitHub org/repo, and instance sizing. |
| `modules/networking/*` | Looks up default VPC, filters subnets via `aws_ec2_instance_type_offerings` (avoiding unsupported AZs like `us-east-1e` for `t3.micro`), and creates ALB SG + isolated EC2 SG. |
| `modules/storage/*` | Creates versioned, AES-256 encrypted, TLS-only S3 deployment artifacts bucket with 90-day lifecycle expiration. |
| `modules/iam/*` | Creates EB EC2 instance profile, EB service role, GitHub OIDC identity provider, and `github_deploy` role (`AdministratorAccess-AWSElasticBeanstalk` + scoped S3/`PassRole`). |
| `modules/elastic_beanstalk/*` | Creates EB application, optional S3 bootstrap version, and `blue` + `green` `LoadBalanced` environments via `for_each` (`DisableIMDSv1`, `DeregistrationDelay=30`, `ignore_changes`). |
| `modules/monitoring/*` | Creates CloudWatch Overview Dashboard, SNS alerts topic, and `EnvironmentHealth` / `ApplicationRequests5xx` alarms for both slots. |

### `monitoring/` — Prometheus & Grafana
| File | Purpose |
| --- | --- |
| `prometheus/prometheus.yml` | Scrapes Prometheus itself, local Docker `app:8080`, and dynamic AWS targets in `targets/*.json` (`file_sd_configs`). |
| `prometheus/alerts.yml` | Defines `ApplicationDown`, `HighHttpErrorRate` (>5%), and `HighRequestLatencyP95` (>500ms) alert rules. |
| `prometheus/targets/.gitkeep` | Directory populated dynamically by `setup-all.ps1` with `aws-eb.json` when AWS environments are running. |
| `grafana/provisioning/datasources/prometheus.yml` | Auto-provisions Prometheus datasource (`http://prometheus:9090`). |
| `grafana/provisioning/datasources/cloudwatch.yml` | Auto-provisions AWS CloudWatch datasource (`us-east-1`, reading mounted `~/.aws` credentials). |
| `grafana/provisioning/dashboards/dashboard.yml` | Auto-loads all JSON dashboards from `/var/lib/grafana/dashboards`. |
| `grafana/dashboards/app-overview.json` | **Dashboard 1:** Request rate, error rate, average/p95/p99 latency, uptime, and active versions. |
| `grafana/dashboards/performance-testing.json` | **Dashboard 2:** k6 virtual users, RPS, successful vs failed requests, latency percentiles, and CPU/RSS memory under load. |
| `grafana/dashboards/blue-green-deployment.json` | **Dashboard 3:** Active production version, Blue & Green health states, traffic switch timeline, and deployment error/latency windows. |
| `grafana/dashboards/infrastructure-monitoring.json` | **Dashboard 4:** AWS CloudWatch EC2/EB/ALB metrics, CloudWatch Agent memory notes, and Prometheus Node.js runtime metrics. |

### `scripts/` — Automation, Deployment & Lifecycle Helpers
| File | Purpose |
| --- | --- |
| `setup-all.ps1` | One-command AWS setup: validates AWS identity, detects OIDC provider & live EB Node stack, builds bootstrap ZIP, applies `bootstrap` + `prod` Terraform, updates Prometheus AWS targets, and optionally configures GitHub Variables/Environments. |
| `destroy-all.ps1` | Empties all versioned objects in the S3 artifacts bucket, runs `terraform destroy` on `environments/prod`, and clears Prometheus `aws-eb.json`. |
| `run-demo-tests.ps1` | One-command pre-demo runner executing `testing/run_all.py` (with `-UseAwsComparison`, `-IncludeHeavy`, `-OpenReport` switches). |
| `package-app.sh` & `package-app.ps1` | Builds deterministic POSIX-slash ZIP release bundles (`dist/app-<version>-<sha>.zip`) containing `version.json`. |
| `detect-active-env.sh` | Identifies which EB slot holds `-prod` vs `-staging`, handles single-env first-time deploy, and aborts if any slot is busy. |
| `wait-for-eb-health.sh` | Polls `describe-environments` until `Status=Ready`, `Health=Green`, and `HealthStatus=Ok|Info`. |
| `smoke-test.sh` | Runs HTTP & JSON payload assertions (`/health`, `/version`, `/`, `/api/info`, `/metrics`) requiring consecutive passes. |
| `deploy-blue-green.sh` | End-to-end idempotent orchestrator: detect slot → S3 upload → EB version → update inactive slot → wait health → smoke test → `swap-environment-cnames` → verify prod → auto-rollback on failure. |
| `swap-environments.ps1` | Interactive/automated Windows helper to manually swap Blue and Green CNAMEs (or perform emergency rollback). |

### `tests/performance/` — Grafana k6 Load Scripts
| File | Purpose |
| --- | --- |
| `smoke.js` | Minimal-load sanity verification (1–5 VUs) validating `/`, `/health`, `/version`, `/metrics`. |
| `load.js` | Normal traffic simulation ramping across 10 → 30 → 50 VUs. |
| `stress.js` | Gradual ramp up to 150 VUs with safety `abortOnFail` guard to identify saturation point. |
| `spike.js` | Sudden burst from baseline (5 VUs) to spike (120 VUs) and back to measure recovery. |
| `soak.js` | Sustained duration test (10m default) to observe latency/memory trends over time. |
| `deployment-continuity.js` | Continuous probe tracking response status, latency, and `served_version` transitions across deployments. |

### `testing/` — Automated Evaluation, Failure Injection & Reporting Engine
| File | Purpose |
| --- | --- |
| `run_all.py` | Master orchestrator running all local test layers under a unique `RUN_ID` and generating final reports. |
| `config/thresholds.json` | Central config for unit coverage targets, k6 workload SLOs, regression tolerances, and repetition counts. |
| `unit/run_unit_tests.py` | Executes Node.js unit tests with V8 coverage and exports `unit-tests.json` + `unit-coverage.txt`. |
| `integration/run_integration_tests.py` | Runs HTTP API integration checks, verifies real Prometheus metric increments, and validates live Prometheus targets. |
| `infrastructure/run_infra_checks.py` | Runs `terraform fmt -check`, `terraform validate`, optional read-only `plan`, Checkov scan, and 8 HCL security checks. |
| `deployment/run_deployment_tests.py` | Simulates and verifies all 11 Blue-Green deployment and rollback lifecycle states + optional AWS read-only check. |
| `performance/run_k6.py` | Executes k6 scripts (via native `k6` or Docker `grafana/k6`), saving raw NDJSON + summary JSON. |
| `comparison/run_blue_green_benchmark.py` | Runs >= 3 alternating repetitions of k6 + Prometheus (+ CloudWatch when AWS active) against Blue vs Green, reporting mean/median/stddev/min/max. |
| `comparison/run_deployment_benchmark.py` | Runs continuous probe across `before`/`during_deploy`/`after` Blue-Green windows plus a controlled local Rolling restart experiment. |
| `failure-injection/run_failure_injection.py` | Executes 6 controlled failure scenarios (`FI-01`..`FI-06`) measuring detection time, rollback initiation, and recovery time. |
| `comparison/regression_detector.py` | Separates absolute SLO evaluation from relative Green-vs-Blue and cross-run regression checks (`PASS`/`FAIL`/`INCONCLUSIVE`). |
| `comparison/generate_reports.py` | Uses Pandas & Matplotlib to build normalized CSV/JSON summaries, 4 PNG charts, Markdown reports, and `reports/html/index.html`. |

### `reports/` — Generated Evidence & Evaluation Outputs
| File | Purpose |
| --- | --- |
| `html/index.html` | Self-contained HTML evaluation dashboard displaying KPI cards, charts, and test/comparison tables. |
| `charts/*.png` | 4 Matplotlib PNG charts: `blue_green_latency_comparison.png`, `blue_green_throughput_comparison.png`, `deployment_timeline_probe.png`, `failure_injection_summary.png`. |
| `processed/*` | Normalized `blue-green-comparison.csv`, `deployment-results.csv`, and `performance-summary.json`. |
| `final/*` | Generated Markdown reports: `testing-summary.md`, `performance-report.md`, `deployment-comparison.md`, `rollback-report.md`. |
| `raw/<RUN_ID>/` | Immutable per-run raw JSON/CSV artifacts (git-ignored to keep repository size lightweight). |

### `docs/` — Architecture, Evaluation & Viva Guides
| File | Purpose |
| --- | --- |
| `project-presentation-guide.md` | **Start here for presentation/viva:** step-by-step system explanation, A-to-Z keyword glossary, and 5-minute demo script. |
| `commands-reference.md` | Complete English commands cheat sheet for local, Docker, testing, AWS, and GitHub CI/CD operations. |
| `architecture.md` | Component-by-component architecture and design trade-offs (What/Why/Internals/Failures/Limitations). |
| `deployment-flow.md` | Detailed Blue-Green deployment sequence and CNAME swap mechanics. |
| `rollback-strategy.md` | Pre-swap blocking, post-swap automatic rollback, and manual emergency recovery. |
| `monitoring.md` | Prometheus pull instrumentation, Grafana provisioning, and AWS CloudWatch setup. |
| `security.md` | IAM OIDC federation, least-privilege policies, SG isolation, IMDSv2, and secret hygiene. |
| `cost-estimation.md` | AWS resource cost breakdown and student budget optimization tips. |
| `testing-audit.md` | Phase 1 audit of existing infrastructure and gap analysis. |
| `testing-strategy.md` | Multi-layer testing pyramid and immutability/honesty principles. |
| `performance-testing.md` | k6 workload profiles, check vs HTTP failure separation, and experimental caveats. |
| `blue-green-evaluation.md` | Alternating benchmark protocol and Blue-Green vs Rolling vs Canary comparison. |
| `metrics-explanation.md` | Mathematical formulas and Prometheus vs CloudWatch vs CloudWatch Agent distinctions. |
| `technology-selection.md` | Justification for Node.js, Elastic Beanstalk, Terraform, GitHub Actions OIDC, k6, Prometheus, and Python. |
| `failure-injection.md` | Controlled failure scenario specifications (`FI-01`..`FI-06`) and recorded telemetry fields. |
| `test-results.md` | Measured results summary from verified execution runs. |
| `viva-preparation.md` | 8 evaluation formulas + 32 technical viva questions and answers. |

---

## 3. Quick Start

For the complete list of commands, see **[`docs/commands-reference.md`](docs/commands-reference.md)**.

1. **Run Local App, Prometheus & 4 Grafana Dashboards:**
   ```bat
   docker compose up -d --build
   ```
   - App: `http://localhost:8080` | Prometheus: `http://localhost:9090` | Grafana: `http://localhost:3000` (`admin` / `changeme-local-only`)

2. **Run Complete Pre-Demo Testing, k6 Benchmarking & Report Suite:**
   ```bat
   powershell -ExecutionPolicy Bypass -File .\scripts\run-demo-tests.ps1 -OpenReport
   ```

3. **Provision Live AWS Blue-Green Environments & Destroy After Demo:**
   ```bat
   powershell -ExecutionPolicy Bypass -File .\scripts\setup-all.ps1
   powershell -ExecutionPolicy Bypass -File .\scripts\destroy-all.ps1
   ```
