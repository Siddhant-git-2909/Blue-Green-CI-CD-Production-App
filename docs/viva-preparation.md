# Viva & Technical Evaluation Preparation Guide

This guide covers the mathematical formulas, architecture trade-offs, and **32 viva/interview questions** with detailed engineering answers grounded in this repository.

---

## Key Evaluation Formulas

1. **Error Rate:** $\text{Error Rate} = \frac{\text{Failed Requests}}{\text{Total Requests}}$
2. **Request Success Rate:** $\text{Success Rate} = 1 - \text{Error Rate} = \frac{\text{Successful Requests}}{\text{Total Requests}}$
3. **Throughput:** $\text{RPS} = \frac{\text{Total Completed Requests}}{\text{Duration (seconds)}}$
4. **p95 & p99 Latency:** 95th and 99th percentile values of observed HTTP request durations (`http_request_duration_seconds` / k6 `p(95)`, `p(99)`).
5. **Availability:** $\text{Availability (\%)} = \frac{\text{Successful Probes}}{\text{Total Probes}} \times 100$
6. **Deployment Duration:** $T_{\text{post-swap verified}} - T_{\text{deploy start}}$
7. **Rollback Duration:** $T_{\text{previous version healthy on prod}} - T_{\text{rollback initiated}}$
8. **Performance Regression (%):** $\frac{M_{\text{candidate}} - M_{\text{baseline}}}{M_{\text{baseline}}} \times 100$

---

## 32 Technical Viva Questions & Answers

1. **Why did you choose Blue-Green deployment over Rolling updates on Elastic Beanstalk?**
   Rolling updates mutate instances inside the live production environment in batches, temporarily mixing v1 and v2 versions and reducing capacity during updates. Blue-Green provisions a completely isolated Green environment so we can run health checks and smoke tests before exposing users to the new release, while retaining Blue warm for fast rollback.

2. **How does `aws elasticbeanstalk swap-environment-cnames` work internally?**
   Each Elastic Beanstalk environment owns an ALB and a Route 53 CNAME record (`<app>-prod.<region>.elasticbeanstalk.com` vs `<app>-staging.<region>.elasticbeanstalk.com`). `swap-environment-cnames` atomically exchanges the DNS CNAME targets between the source and destination environments without rebuilding EC2 instances or ALBs.

3. **Why shouldn't we claim "mathematically zero downtime" for CNAME-based Blue-Green swaps?**
   Because DNS resolvers and client HTTP libraries cache DNS records according to TTL (and sometimes ignore short TTLs). During propagation, some clients still resolve the old ALB while others resolve the new ALB. Additionally, active keep-alive connections must drain within the ALB's `DeregistrationDelay` (30s).

4. **How does the application handle graceful connection draining?**
   In `application/src/server.js`, receiving `SIGTERM` or `SIGINT` immediately sets `state.isDraining = true`. The `/health` endpoint returns HTTP `503` (`status: "draining"`), signaling the ALB to stop routing new requests while `server.close()` lets in-flight responses finish cleanly before exiting (with a 10s safety timeout).

5. **Why did you use `lifecycle { ignore_changes = [version_label, cname_prefix, solution_stack_name] }` in Terraform?**
   Terraform provisions the initial infrastructure, whereas GitHub Actions dynamically updates `version_label` on the inactive slot and swaps `cname_prefix` via the EB API. Without `ignore_changes`, subsequent `terraform apply` runs would revert live production versions and CNAMEs back to the bootstrap state.

6. **How does the pipeline know which slot (Blue or Green) is currently production?**
   `scripts/detect-active-env.sh` queries `aws elasticbeanstalk describe-environments`, finds which environment's `CNAME` starts with `<app_name>-prod.` (Active) and which starts with `<app_name>-staging.` (Inactive Target), and aborts if either slot's `Status != "Ready"` to prevent concurrent mutations.

7. **What happens if a deployment runs for the very first time when only one environment exists?**
   `detect-active-env.sh` detects `ENV_COUNT == 1`, sets `SWAP_REQUIRED="false"`, deploys directly to that single environment, validates health/smoke tests, and skips `swap-environment-cnames`.

8. **How do you prevent two GitHub Actions deployments from colliding in production?**
   `.github/workflows/deploy.yml` defines a `concurrency` group (`production-blue-green-deploy` with `cancel-in-progress: false`) so concurrent pushes queue sequentially, and `detect-active-env.sh` aborts if any EB environment is not in `Ready` state.

9. **Why did you use GitHub OIDC instead of storing `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` in GitHub Secrets?**
   Static IAM user keys never expire unless manually rotated and create blast-radius risk if leaked. OIDC (`sts:AssumeRoleWithWebIdentity`) issues short-lived temporary STS credentials scoped strictly to the specific GitHub repository's `sub` claim (`repo:<owner>/<repo>:*` and ID-pinned `@owner_id/@repo_id`).

10. **What was the ID-pinned OIDC `sub` issue you solved in AWS CloudTrail?**
    GitHub sent an ID-pinned subject (`repo:Siddhant-git-2909@189860998/Blue-Green-CI-CD-Production-App@1495516699:environment:production`). Adding `"repo:${var.github_org}@*/${var.github_repo}@*:*"` to the IAM role trust policy matched the exact owner and repo while supporting GitHub's ID-pinned JWT format.

11. **Why did Windows `Compress-Archive` fail on Elastic Beanstalk AL2023 and how did you fix it?**
    PowerShell 5.1's `Compress-Archive` embeds Windows backslash separators (`\`) in ZIP central directory headers, causing Linux `/usr/bin/unzip` in `eb-engine.log` to exit with code 1. Replacing it in `scripts/package-app.ps1` with .NET `ZipFile` using explicit POSIX `/` paths resolved it.

12. **Why did Terraform fail on `t3.micro` in `us-east-1` default VPC and how did you fix it?**
    AWS `us-east-1` includes subnet `us-east-1e` in the default VPC, which does not offer `t3.micro`. Adding `data "aws_ec2_instance_type_offerings"` in `modules/networking/main.tf` dynamically filters subnets to only Availability Zones supporting `var.instance_type`.

13. **How is Terraform remote state protected against corruption and leakage?**
    `infrastructure/terraform/bootstrap` creates an S3 state bucket with versioning, AES-256 encryption, `block_public_acls`/`restrict_public_buckets`, a TLS-only `DenyInsecureTransport` policy, `prevent_destroy = true`, and a DynamoDB `LockID` table for concurrent state locking.

14. **Why are EC2 instances only reachable from the ALB and not directly from the internet?**
    In `modules/networking/main.tf`, the EC2 security group (`ec2`) only permits ingress on port `8080` from `referenced_security_group_id = aws_security_group.alb.id`, ensuring all external traffic passes through the ALB health checks and security group rules.

15. **Why did you enforce `DisableIMDSv1 = true` on Elastic Beanstalk EC2 instances?**
    IMDSv2 requires session-oriented `PUT` token headers, protecting instance IAM role credentials against Server-Side Request Forgery (SSRF) vulnerabilities.

16. **What is the difference between a k6 check failure and an HTTP request failure?**
    `http_req_failed` measures transport errors and HTTP 4xx/5xx status codes. `checks` (`k6_check_pass_rate`) verifies response content assertions (e.g., JSON `status === "healthy"`). Both are tracked separately because an app can return HTTP `200` with corrupted payload.

17. **Why do you run at least 3 alternating repetitions in the Blue vs Green benchmark?**
    Single runs suffer from cold-start caches, background OS noise, or time-of-day variance. Running >= 3 repetitions in alternating order (`Blue->Green`, `Green->Blue`, `Blue->Green`) and computing mean, median, stddev, min, and max isolates real performance differences from temporal bias.

18. **Why do you keep absolute SLO thresholds separate from relative regression thresholds?**
    An endpoint can pass absolute SLOs (`p95 = 250ms < 500ms`) yet still suffer a 150% regression from its 100ms baseline. Separating them catches performance degradation early without conflating SLO compliance and version-to-version deltas.

19. **Why must missing metrics or insufficient repetitions return `INCONCLUSIVE` instead of `PASS`?**
    Treating missing telemetry as `PASS` hides blind spots (e.g., broken collectors or unconfigured CloudWatch Agent). `regression_detector.py` explicitly emits `INCONCLUSIVE` when metrics are `None` or repetitions are below `minimum_repetitions_for_formal_verdict`.

20. **How do you prevent high-cardinality label explosions in Prometheus?**
    In `application/src/app.js`, route labels use `req.route ? req.route.path : 'unmatched'` instead of `req.originalUrl`. Unbounded 404 paths, query strings, request IDs, and user IDs are never used as Prometheus label values, preventing memory exhaustion in Prometheus TSDB.

21. **Why are Prometheus and CloudWatch both used instead of hosting Prometheus on AWS EC2?**
    Hosting a dedicated Prometheus/Grafana EC2 cluster adds unnecessary idle cost for a student/portfolio project. Instead, CloudWatch handles native AWS EC2/ALB/EB metrics and alarms in production, while Docker Compose runs Prometheus + Grafana locally (scraping both local containers and live AWS `/metrics` via `file_sd_configs`).

22. **Which AWS infrastructure metrics require the CloudWatch Agent vs native CloudWatch?**
    EC2 `CPUUtilization`, `NetworkIn`/`NetworkOut`, and ALB `RequestCount`, `TargetResponseTime`, `HealthyHostCount`, and `HTTPCode_Target_5XX_Count` are emitted natively. Guest OS memory (`CWAgent` `mem_used_percent`) is **not** available from the hypervisor and requires installing the CloudWatch Agent on EC2.

23. **How do you secure `/metrics` when exposed behind a public ALB?**
    `METRICS_AUTH_TOKEN` enables constant-time (`crypto.timingSafeEqual`) Bearer token validation on `GET /metrics`, returning `401` to unauthenticated scrapers without blocking `/health`.

24. **What happens in the pipeline if Green passes `/health` (200) but returns wrong version metadata?**
    `scripts/smoke-test.sh` explicitly asserts BOTH `.status == "healthy"` on `/health` AND `.version == EXPECTED_VERSION` + `.gitSha == EXPECTED_SHA` on `/version`. A mismatch aborts promotion before `swap-environment-cnames` runs.

25. **What happens if production fails immediately *after* `swap-environment-cnames`?**
    `scripts/deploy-blue-green.sh` captures `PREV_PROD_VERSION` and `PREV_PROD_SHA` prior to swapping, runs 3 consecutive post-swap smoke checks against `PROD_CNAME`, and on failure automatically invokes `swap-environment-cnames` in reverse to restore the previous production environment.

26. **Why don't you destroy the old Blue environment immediately after a successful Green swap?**
    Retaining the old environment keeps a pre-warmed, identical-capacity rollback target available for immediate CNAME revert without waiting 5–10 minutes to provision new EC2 instances and install dependencies.

27. **How does Blue-Green compare to Canary deployment on AWS?**
    Canary shifts a small percentage (e.g., 5% → 25% → 100%) using ALB weighted target groups, minimizing blast radius but increasing ALB/routing complexity. Blue-Green routes 100% on swap via DNS CNAMEs with simpler EB native APIs, at the cost of 2x steady-state environment resources.

28. **What does `FI-05` prove about Prometheus availability?**
    Prometheus uses a pull model (`scrape /metrics`). Even when Prometheus is completely down (`port 59999` unreachable), the Node.js application continues serving `/`, `/health`, `/api/products`, and `/api/checkout` with HTTP `200` and zero degraded latency.

29. **Why does `scripts/destroy-all.ps1` empty S3 object versions before `terraform destroy`?**
    The artifacts S3 bucket has `versioning` enabled and `force_destroy = false` to guard against accidental deletion. `terraform destroy` fails with `BucketNotEmpty` unless all object versions and delete markers are explicitly purged first.

30. **Why are heavy `stress`, `spike`, and `soak` tests isolated into a separate GitHub Actions workflow (`performance.yml`)?**
    Running high-VU stress or 10-minute soak tests on every pull request slows developer feedback and risks saturating shared or live environments. Isolating them to manual/scheduled triggers against ephemeral instances protects production and keeps PR CI fast.

31. **What are the limitations of local k6 benchmarks compared to real AWS production?**
    Local loopback tests exclude internet RTT, ALB TLS/proxy hops, NAT/VPC routing, and `t3.micro` CPU credit throttling. Therefore, local benchmarks validate code-level regressions and relative Blue-vs-Green differences, not absolute AWS capacity limits.

32. **How do you ensure raw test results are reproducible and tamper-evident?**
    Every test runner writes timestamped raw JSON/CSV artifacts into a unique immutable `reports/raw/<RUN_ID>/` folder, never overwriting prior runs, and `generate_reports.py` records `"NOT RUN"` whenever a suite or metric was not actually executed.
