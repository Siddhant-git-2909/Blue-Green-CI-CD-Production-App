# Project Deep-Dive, Keyword Glossary & Presentation Guide

This guide is designed to help you **deeply understand everything happening inside this repository** and **present it confidently** during an academic evaluation, viva, or DevOps interview.

---

## Part 1: What Is Happening Under the Hood? (The Big Picture)

Think of this project as **4 connected layers** working together so software updates never break live users:

### Layer 1: Infrastructure as Code (`infrastructure/terraform/`)
Instead of clicking around in the AWS Console for 2 hours and forgetting what you created, **Terraform** creates everything automatically from code:
1. **First (`bootstrap/`):** Creates a safe storage locker for Terraform's own memory (`tfstate` file) in an **S3 bucket** plus a **DynamoDB lock table** so two engineers cannot edit infrastructure at the same time.
2. **Second (`environments/prod/`):** Uses 5 clean modules:
   - `networking`: Finds your AWS VPC and automatically skips broken/unsupported Availability Zones (like `us-east-1e` for `t3.micro`). Creates two firewalls (**Security Groups**): one for the public Load Balancer (`port 80`), and one for the EC2 servers (`port 8080`, accepting traffic **only** from the Load Balancer).
   - `storage`: Creates a private, encrypted **S3 bucket** where CI/CD uploads packaged app `.zip` releases.
   - `iam`: Sets up **GitHub OIDC** trust so GitHub Actions can log into AWS temporarily without storing permanent passwords/access keys.
   - `elastic_beanstalk`: Creates **one application** with **two live environments**: `blue` and `green`. Each has its own **ALB** (Load Balancer), **Auto Scaling Group**, and **EC2** server.
   - `monitoring`: Creates a **CloudWatch Dashboard** and **CloudWatch Alarms** (watching 5xx error spikes and environment health) connected to an **SNS Alert Topic**.

### Layer 2: The Application (`application/`)
We built **CloudKart**, a Node.js + Express e-commerce web app designed specifically to make Blue-Green switches visually obvious:
- **Blue (`v1.0.0`)** serves **CloudKart Classic** (plain corporate blue theme, 4 products, simple cart).
- **Green (`v2.0.0`)** serves **CloudKart Pro** (dark emerald modern UI, 6 products, live search, category filters, sorting, discounts, slide-out cart drawer, and real `POST /api/checkout` orders).
- **DevOps Endpoints built into both:**
  - `/health` → Returns `200 OK` (`healthy`) normally, or `503` (`draining`) when shutting down (`SIGTERM`) so the Load Balancer stops sending new users before the server stops.
  - `/version` → Returns exact `version`, `gitSha`, `environment` (`blue` or `green`), and uptime — used by automated smoke tests to prove which version is live.
  - `/metrics` → Exports live Prometheus telemetry (`http_requests_total`, `http_errors_total`, latency histogram, memory, CPU, uptime).

### Layer 3: Automated CI/CD & Blue-Green Promotion (`.github/workflows/` + `scripts/`)
When you change code and run `git push`:
1. **`ci.yml` (Quality Gate):** Runs ESLint, unit tests + V8 code coverage, API integration tests, deployment & failure-injection simulations, `npm audit`, Terraform validation, a **k6 smoke test**, packages a clean `.zip`, and verifies the Docker build.
2. **`deploy.yml` + `deploy-blue-green.sh` (Zero-Interruption Release):**
   - **Step A:** Logs into AWS using **OIDC** (no static AWS keys!).
   - **Step B (`detect-active-env.sh`):** Checks AWS to see which environment currently holds `-prod` (Active) and which holds `-staging` (Inactive Target).
   - **Step C:** Uploads the new `.zip` to S3, registers it in Elastic Beanstalk, and deploys **ONLY to the Inactive slot** (e.g., `green`). Real users on `blue` feel zero impact.
   - **Step D (`wait-for-eb-health.sh` + `smoke-test.sh`):** Waits until the Inactive slot is `Ready` & `Green`, then hits `/health`, `/version`, `/`, `/api/info`, `/metrics` on the Staging URL. If anything fails, **the swap is blocked**.
   - **Step E (`swap-environment-cnames`):** AWS exchanges the DNS CNAME records of `blue` and `green`. Now the Production URL points to `green`!
   - **Step F (Post-Swap Guard + Auto-Rollback):** Smoke tests hit the Production URL 3 consecutive times. If production fails right after the swap, the script **automatically runs `swap-environment-cnames` in reverse** to restore the previous warm environment.

### Layer 4: Observability, Benchmarking & SRE Evaluation (`monitoring/` + `tests/performance/` + `testing/` + `reports/`)
- **Prometheus (`:9090`) + Grafana (`:3000`):** Prometheus scrapes metrics from both the local Docker app and live AWS Blue/Green URLs, feeding 4 provisioned Grafana dashboards (Overview, Performance Testing, Blue-Green Deployment, CloudWatch Infrastructure).
- **Grafana k6 (`tests/performance/`):** Generates controlled HTTP traffic (`smoke`, `load`, `stress`, `spike`, `soak`, `deployment-continuity`) and exports raw latency/error measurements.
- **Python Analysis & Reporting (`testing/` + `reports/`):**
  - Runs 3 alternating repetitions of Blue vs Green (to eliminate time/cache bias) and computes Mean, Median, StdDev, Min, Max.
  - Runs a continuous Before/During/After probe comparing **Blue-Green** vs a local **Rolling** restart.
  - Runs 6 **Failure Injection** scenarios (`FI-01`..`FI-06`) measuring detection & recovery times in milliseconds.
  - Runs a **Regression Detector** (`PASS` / `FAIL` / `INCONCLUSIVE`) and generates PNG charts + `reports/html/index.html` + Markdown/CSV reports.

---

## Part 2: Complete Glossary of Every Keyword Used in This Project

### A. Cloud & AWS Infrastructure Keywords

| Keyword | Plain-English Meaning & Role in This Project |
| --- | --- |
| **AWS Elastic Beanstalk (EB)** | Managed AWS PaaS that automatically creates and wires EC2, Load Balancers, Auto Scaling, and CloudWatch for your app. Hosts our `blue` and `green` environments. |
| **EC2 (`t3.micro`)** | Virtual server in AWS running Node.js 22 on Amazon Linux 2023 (`t3.micro` is low-cost/free-tier eligible). |
| **ALB (Application Load Balancer)** | HTTP/HTTPS reverse proxy sitting in front of EC2 instances. Checks `/health` every 15s and distributes user traffic to healthy instances. |
| **ASG (Auto Scaling Group)** | Automatically maintains between `min_instances` (1) and `max_instances` (2) healthy EC2 instances inside each EB slot. |
| **VPC & Subnets** | Virtual Private Cloud (isolated AWS network) divided into subnets across different data centers. We use the default VPC to avoid NAT Gateway costs. |
| **Availability Zone (AZ)** | A physically separate AWS data center inside a region (e.g., `us-east-1a`, `us-east-1e`). Terraform filters out `us-east-1e` because AWS doesn't offer `t3.micro` there. |
| **Security Group (SG)** | Virtual firewall controlling inbound/outbound traffic. Our ALB SG accepts public port `80`; our EC2 SG accepts port `8080` **only** from the ALB SG. |
| **IMDSv2** | Instance Metadata Service v2 — requires a session token header (`DisableIMDSv1 = true`) to block SSRF attacks from stealing EC2 IAM credentials. |
| **S3 Bucket & Versioning** | Object storage in AWS. Used twice: (1) storing Terraform's `.tfstate`, (2) storing versioned release `.zip` bundles (`releases/app-2.0.0-sha.zip`). |
| **SSE (AES-256)** | Server-Side Encryption at rest for S3 objects, combined with a TLS-only bucket policy denying unencrypted `http://` uploads. |
| **DynamoDB Lock Table** | NoSQL table storing a `LockID` row while Terraform runs so concurrent applies cannot corrupt remote state. |
| **CNAME Record** | A DNS alias pointing one domain name (`bluegreen-...-prod...`) to an underlying Load Balancer address. `swap-environment-cnames` exchanges these pointers between Blue and Green. |
| **DNS Propagation & TTL** | Time To Live — how long DNS resolvers and browsers cache the old IP address after a CNAME swap (why CNAME swaps are near-zero downtime rather than mathematically 0ms). |
| **Connection Draining (`DeregistrationDelay`)** | Waiting `30s` for active HTTP requests to finish on an old instance before shutting it down during deregistration. |
| **IAM Role & Instance Profile** | Identity & Access Management permissions attached to EC2 instances (`eb_ec2`), Elastic Beanstalk service (`eb_service`), and GitHub Actions (`github_deploy`). |
| **OIDC (OpenID Connect)** | Passwordless trust protocol allowing GitHub Actions to prove its identity (`repo:Siddhant-git-2909/...`) to AWS and receive temporary credentials via `sts:AssumeRoleWithWebIdentity`. |
| **CloudWatch & SNS** | AWS monitoring service collecting EC2 CPU, ALB 5xx errors, and EB health logs, triggering email/notification alerts via Simple Notification Service (`SNS`). |

### B. Terraform & IaC Keywords

| Keyword | Plain-English Meaning & Role in This Project |
| --- | --- |
| **IaC (Infrastructure as Code)** | Defining cloud servers, firewalls, and buckets in version-controlled code files (`.tf`) instead of manual console clicks. |
| **Bootstrap Stack** | One-time Terraform setup (`infrastructure/terraform/bootstrap/`) that creates the S3 state bucket and DynamoDB lock table needed by the main `prod` stack. |
| **Remote State (`.tfstate`)** | JSON map tracking every real AWS resource Terraform created. Stored in S3 instead of local laptops so CI/CD and teammates share one source of truth. |
| **Module** | Reusable folder of Terraform resources (`networking`, `storage`, `iam`, `elastic_beanstalk`, `monitoring`) keeping code modular and DRY. |
| **`for_each`** | Terraform loop used in `elastic_beanstalk/main.tf` to provision both `blue` and `green` environments identically from one map without code duplication. |
| **`lifecycle { ignore_changes }`** | Tells Terraform not to overwrite `version_label`, `cname_prefix`, or `solution_stack_name` after initial creation, because GitHub Actions updates versions and swaps CNAMEs dynamically. |
| **`prevent_destroy`** | Safety rule on the bootstrap S3 state bucket so an accidental `terraform destroy` cannot wipe out state history. |
| **`fmt` / `validate` / `plan` / `apply` / `destroy`** | Core Terraform lifecycle commands: check formatting → check syntax/logic → preview changes → create/update resources → tear down resources. |
| **Checkov** | Static security scanner that inspects `.tf` files for misconfigurations (public S3 buckets, open SGs, missing encryption). |

### C. CI/CD & GitHub Actions Keywords

| Keyword | Plain-English Meaning & Role in This Project |
| --- | --- |
| **CI (Continuous Integration)** | Automatically linting, unit testing, auditing, and packaging code on every PR/push (`ci.yml`) so bugs are caught early. |
| **CD (Continuous Deployment)** | Automatically promoting validated builds to staging (`green`), verifying health, and swapping traffic to production (`deploy.yml`). |
| **Workflow / Job / Step** | Hierarchy in GitHub Actions YAML: a *Workflow* contains parallel/sequential *Jobs* (running on `ubuntu-latest`), each containing ordered *Steps*. |
| **Concurrency Lock** | `concurrency: group: production-blue-green-deploy` ensures two production deployments run one at a time instead of corrupting CNAME swaps. |
| **Artifact** | Built output (our `app-<version>-<sha>.zip` or test reports) saved between jobs or uploaded for download. |
| **GitHub Environment** | Logical deployment target (`production`, `production-infra`) that can enforce manual reviewer approvals before running. |
| **Variables vs Secrets** | Non-sensitive config (`AWS_DEPLOY_ROLE_ARN`, `EB_APP_NAME`) stored in Repository Variables vs encrypted tokens (`METRICS_AUTH_TOKEN`) stored in Secrets. |

### D. Application, Containers & Security Keywords

| Keyword | Plain-English Meaning & Role in This Project |
| --- | --- |
| **Node.js & Express** | JavaScript server runtime and lightweight HTTP web framework powering CloudKart. |
| **Procfile** | Single-line file (`web: node src/server.js`) telling Elastic Beanstalk how to boot the app. |
| **Dockerfile & Non-root User** | Recipe building an Alpine Linux container running as unprivileged `appuser` (security best practice) with a built-in `/health` `HEALTHCHECK`. |
| **Graceful Shutdown (`SIGTERM`)** | Catching OS stop signals to return `503` on `/health` while letting in-flight HTTP responses finish cleanly. |
| **XSS Escaping (`escapeHtml`)** | Converting `<`, `>`, `&`, `"`, `'` into safe HTML entities so user/metadata strings cannot inject malicious `<script>` tags. |
| **Constant-Time Auth (`timingSafeEqual`)** | Comparing `/metrics` Bearer tokens in fixed time so attackers cannot guess secret characters by measuring response timing differences. |
| **ESLint & `npm audit`** | Static code linter enforcing clean JS rules and vulnerability scanner checking `node_modules` against known CVEs. |

### E. Observability, Performance & SRE Evaluation Keywords

| Keyword | Plain-English Meaning & Role in This Project |
| --- | --- |
| **Prometheus (Pull Model)** | Time-series database that periodically scrapes (`GET /metrics`) targets rather than requiring apps to push metrics (meaning apps keep running even if Prometheus crashes). |
| **Counter / Gauge / Histogram** | Prometheus metric types: **Counter** only goes up (`http_requests_total`), **Gauge** goes up/down (`app_health_status`, `app_uptime_seconds`), **Histogram** groups latencies into buckets (`http_request_duration_seconds`) to compute percentiles. |
| **Label Cardinality** | Number of unique label combinations in Prometheus. We normalize routes (`req.route.path` instead of raw URLs) so 404 bots cannot blow up Prometheus RAM. |
| **PromQL** | Prometheus Query Language (e.g., `rate(http_requests_total[1m])`, `histogram_quantile(0.95, ...)`). |
| **`file_sd_configs`** | Prometheus file-based service discovery allowing `setup-all.ps1` to dynamically add/remove live AWS URLs in `aws-eb.json` without editing `prometheus.yml`. |
| **Remote Write Receiver** | Prometheus endpoint (`/api/v1/write`) allowing tools like `k6` to stream real-time VU & latency metrics directly into Prometheus. |
| **Grafana Provisioning** | Defining datasources and dashboards as YAML/JSON files in Git so `docker compose up` boots ready-to-use dashboards with zero manual clicks. |
| **Grafana k6 & Virtual Users (VUs)** | Open-source load testing tool that spawns simulated concurrent users (`VUs`) executing JavaScript HTTP scenarios. |
| **Smoke / Load / Stress / Spike / Soak** | Performance test types: **Smoke** (1–5 VUs sanity), **Load** (normal expected traffic), **Stress** (find breaking point), **Spike** (sudden traffic burst), **Soak** (long duration stability). |
| **p50 / p90 / p95 / p99 Latency** | Percentile response times: `p95 = 23ms` means 95% of requests completed in <= 23ms (captures tail slowness better than averages). |
| **HTTP Error Rate vs k6 Check Rate** | HTTP errors measure 4xx/5xx/network failures; Check rate measures payload assertions (e.g., valid JSON `status == "healthy"`). Both are tracked separately. |
| **SLO (Service Level Objective)** | Explicit target reliability threshold (e.g., `error rate < 1%`, `p95 < 500ms`, `p99 < 1000ms`). |
| **Regression Detection (`PASS`/`FAIL`/`INCONCLUSIVE`)** | Comparing a new release against a baseline/previous slot across 3+ repetitions; returns `INCONCLUSIVE` if data is missing rather than faking a `PASS`. |
| **Failure Injection** | Intentionally breaking staging/local components (`503`, `500`, boot crash, Prometheus down, bad AWS creds) to prove safety gates and rollback actually work. |
| **Blue-Green vs Rolling vs Canary** | **Blue-Green**: two full environments swapped via DNS; **Rolling**: one environment updated in batches in-place; **Canary**: gradual weighted percentage shift (e.g., 5% → 100%) on a shared ALB. |

---

## Part 3: 5-Minute Live Presentation Script (Screen-by-Screen)

1. **Slide/Screen 1 — Problem & Architecture (`README.md` Mermaid Diagram, 45s):**
   *"Traditional in-place deployments risk downtime and hard rollbacks if a release breaks in production. In this project, Terraform provisions two identical AWS Elastic Beanstalk environments — Blue and Green — behind separate ALBs, automated via GitHub Actions and passwordless IAM OIDC."*
2. **Slide/Screen 2 — Live Blue vs Green Storefront (60s):**
   Open `http://bluegreen-823074-prod.us-east-1.elasticbeanstalk.com` and `...-staging...` side-by-side:
   *"Currently Production serves CloudKart Classic v1.0.0 on Blue, while our upgraded CloudKart Pro v2.0.0 with search, filters, and checkout runs in isolation on Green. Notice users on Production are completely untouched while we validate Staging."*
3. **Slide/Screen 3 — Automated CI/CD & Swap (`GitHub Actions` + `swap-environments.ps1`, 60s):**
   Show GitHub Actions `deploy.yml` run:
   *"On push, GitHub runs lint, 17 unit tests (99.9% line coverage), integration tests, and k6 smoke gates, authenticates via OIDC STS tokens, deploys to the inactive slot, verifies `/health` and `/version`, swaps CNAMEs via `swap-environment-cnames`, and retains the old slot for instant rollback."*
   *(Show live swap or instant rollback via `.\scripts\swap-environments.ps1` and explain DNS TTL + 30s ALB connection draining limitations honestly!)*
4. **Slide/Screen 4 — Observability (`Grafana :3000` + `Prometheus :9090` + `CloudWatch`, 45s):**
   Show Prometheus Targets (`app:8080`, AWS Prod, AWS Staging all `UP`) and the 4 Grafana dashboards:
   *"Prometheus pulls `/metrics` from both local and live AWS targets without coupling app availability to the scraper, while CloudWatch monitors native AWS EC2/ALB health and 5xx alarms."*
5. **Slide/Screen 5 — Experimental Results & SRE Reports (`reports/html/index.html`, 60s):**
   Open `reports/html/index.html`:
   *"To evaluate reliability scientifically rather than guessing, we built an automated Python + k6 + Pandas/Matplotlib framework. Under 7,888 k6 load requests at 245.9 RPS, we observed 0% errors and p95 = 23.18ms (passing all SLOs). Across 3 alternating repetitions, our regression detector flagged a +21.9% relative p95 delta between Green's richer v2 payload and Blue's minimal v1 payload, our Before/During/After probe recorded 0 failed requests vs 1 failed request in a local Rolling restart, and all 6 failure injection scenarios passed."*
