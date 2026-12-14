# Commands Reference Guide (English)

A complete, copy-paste-ready reference of every command required to run, test, monitor, deploy, swap, roll back, and tear down the **Blue-Green CI/CD Production Web Application** on Windows (Command Prompt / PowerShell).

> **Note for Windows Users:** Run all commands from the project root directory (`Blue-Green-CI-CD-Production-App`) unless stated otherwise. Prefix PowerShell `.ps1` scripts with `powershell -ExecutionPolicy Bypass -File` if running from Command Prompt (`cmd.exe`).

---

## 1. Local Application Development & Packaging

| Purpose | Command |
| --- | --- |
| Install Node.js dependencies | `npm --prefix application ci` |
| Run ESLint code quality check | `npm --prefix application run lint` |
| Run unit tests | `npm --prefix application test` |
| Run unit tests with V8 coverage | `node --prefix application --test --experimental-test-coverage application/tests/*.test.js` |
| Run dependency security audit | `npm --prefix application audit --omit=dev --audit-level=high` |
| Start the app locally (default port `8080`) | `npm --prefix application start` |
| Run **Blue Classic** UI locally on port `8081` (PowerShell) | `$env:PORT="8081"; $env:ENVIRONMENT_SLOT="blue"; $env:APP_VERSION="1.0.0"; npm --prefix application start` |
| Run **Green Modern** UI locally on port `8082` (PowerShell) | `$env:PORT="8082"; $env:ENVIRONMENT_SLOT="green"; $env:APP_VERSION="2.0.0"; npm --prefix application start` |
| Package release ZIP bundle (Windows) | `powershell -ExecutionPolicy Bypass -File .\scripts\package-app.ps1` |
| Package release ZIP bundle (Linux/Mac/Git Bash) | `./scripts/package-app.sh` |

---

## 2. Docker, Prometheus & Grafana Monitoring

| Purpose | Command |
| --- | --- |
| Build & start App + Prometheus + Grafana | `docker compose up -d --build` |
| Refresh Grafana/Prometheus config without rebuild | `docker compose up -d` |
| Check running container status | `docker compose ps` |
| View live container logs | `docker compose logs -f` |
| Stop & remove local monitoring containers | `docker compose down` |

**Monitoring URLs:**
- **Local App:** `http://localhost:8080` (`/health`, `/version`, `/api/products`, `/metrics`)
- **Prometheus UI & Targets:** `http://localhost:9090` (**Status → Targets**)
- **Grafana Dashboards:** `http://localhost:3000` (Login: `admin` / `changeme-local-only`)

---

## 3. Automated Testing, k6 Benchmarking & Reports

| Purpose | Command |
| --- | --- |
| **One-click full pre-demo test suite + open HTML report** | `powershell -ExecutionPolicy Bypass -File .\scripts\run-demo-tests.ps1 -OpenReport` |
| **Full suite benchmarked against live AWS Blue & Green** | `powershell -ExecutionPolicy Bypass -File .\scripts\run-demo-tests.ps1 -UseAwsComparison -OpenReport` |
| **Full suite including heavy Stress & Spike tests** | `powershell -ExecutionPolicy Bypass -File .\scripts\run-demo-tests.ps1 -IncludeHeavy -OpenReport` |
| Run master Python orchestrator directly | `python testing/run_all.py` |
| Run Unit Tests + Coverage report only | `python testing/unit/run_unit_tests.py` |
| Run API + Prometheus Integration tests only | `python testing/integration/run_integration_tests.py` |
| Run Terraform (`fmt`/`validate`) + Security audit only | `python testing/infrastructure/run_infra_checks.py` |
| Run 11 Deployment Lifecycle tests only | `python testing/deployment/run_deployment_tests.py` |
| Run 6 Failure Injection scenarios only | `python testing/failure-injection/run_failure_injection.py` |
| Run Before vs After Deployment continuity probe | `python testing/comparison/run_deployment_benchmark.py` |
| Run Blue vs Green 3-repetition k6 benchmark | `python testing/comparison/run_blue_green_benchmark.py` |
| Run individual k6 workloads (`smoke`, `load`, `stress`, `spike`, `soak`) | `python testing/performance/run_k6.py --test smoke` |
| Run Regression Detector on a specific `RUN_ID` | `python testing/comparison/regression_detector.py --run-id <RUN_ID>` |
| Regenerate HTML, Markdown, CSV & PNG charts | `python testing/comparison/generate_reports.py --run-id <RUN_ID>` |
| Open HTML evaluation dashboard in browser | `start reports\html\index.html` |

---

## 4. AWS Provisioning, Blue-Green Swap, Rollback & Cleanup

> **Cost Warning:** AWS Elastic Beanstalk creates 2 ALBs + 2 EC2 `t3.micro` instances that incur hourly AWS charges. Always run `destroy-all.ps1` after your demo.

| Purpose | Command |
| --- | --- |
| Configure AWS CLI credentials (one-time) | `aws configure` |
| Verify authenticated AWS identity | `aws sts get-caller-identity` |
| **One-command AWS + Terraform + OIDC setup** | `powershell -ExecutionPolicy Bypass -File .\scripts\setup-all.ps1` |
| Check live AWS Blue & Green EB environments | `aws elasticbeanstalk describe-environments --application-name bluegreen-823074 --region us-east-1 --no-include-deleted --query "Environments[].{Name:EnvironmentName,CNAME:CNAME,Health:Health,Version:VersionLabel}" --output table` |
| Check recent AWS EB swap/deploy events | `aws elasticbeanstalk describe-events --application-name bluegreen-823074 --region us-east-1 --max-items 10 --output table` |
| Verify live `/version` without browser cache | `curl -s http://bluegreen-823074-prod.us-east-1.elasticbeanstalk.com/version` |
| **Swap Blue ↔ Green CNAMEs (or manual Rollback)** | `powershell -ExecutionPolicy Bypass -File .\scripts\swap-environments.ps1` |
| Instant swap/rollback without confirmation prompt | `powershell -ExecutionPolicy Bypass -File .\scripts\swap-environments.ps1 -AutoApprove` |
| Direct AWS CLI CNAME swap | `aws elasticbeanstalk swap-environment-cnames --source-environment-name bluegreen-823074-blue --destination-environment-name bluegreen-823074-green --region us-east-1` |
| **Tear down all AWS prod resources & empty S3** | `powershell -ExecutionPolicy Bypass -File .\scripts\destroy-all.ps1` |

---

## 5. GitHub CI/CD Release & DNS Cache Troubleshooting

| Purpose | Command |
| --- | --- |
| Bump version & push a new release to trigger GitHub Actions CD | `npm --prefix application version 2.1.0 --no-git-tag-version` |
| Stage, commit & push bumped release | `git add application/package.json application/package-lock.json && git commit -m "release: v2.1.0" && git push` |
| Push current local commits to GitHub | `git push origin main` |
| Validate Terraform formatting locally | `terraform fmt -check -recursive infrastructure/terraform` |
| Validate Terraform prod configuration offline | `terraform -chdir=infrastructure/terraform/environments/prod validate` |
| Flush Windows DNS cache (requires Admin prompt) | `ipconfig /flushdns` |
| Flush Chrome/Brave DNS & socket cache (no Admin needed) | Open `chrome://net-internals/#dns` (`Clear host cache`) and `chrome://net-internals/#sockets` (`Flush socket pools`) |
