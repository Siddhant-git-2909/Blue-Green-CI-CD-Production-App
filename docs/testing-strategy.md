# Testing Strategy & Architecture

This document defines the multi-layered quality assurance and verification architecture used to evaluate the **Blue-Green CI/CD Production Web Application**.

---

## 1. Testing Pyramid & Layers

| Layer | Location | Tooling | Scope & Purpose |
| --- | --- | --- | --- |
| **1. Unit Testing** | `application/tests/` & `testing/unit/` | `node:test` + V8 `--experimental-test-coverage` | Business logic (`config.js`, `views.js`, `metrics.js`), XSS escaping, input validation (`400`), auth token checks (`401`), and code coverage gates. |
| **2. API & Integration Testing** | `testing/integration/` | Python HTTP client + live Node.js / Docker server + Prometheus API | Verifies `/`, `/health`, `/version`, `/metrics`, `/api/*`, 404 JSON, response latency, and real Prometheus counter/histogram increments. |
| **3. Infrastructure Testing** | `testing/infrastructure/` | Terraform (`fmt`, `validate`, read-only `plan`) + Checkov / HCL audit | Validates syntax, provider schemas, IAM OIDC least privilege, S3 encryption/TLS/public-access blocks, SG isolation, IMDSv2, tagging, and state locking without mutating AWS. |
| **4. Deployment Lifecycle Testing** | `testing/deployment/` | Local dual-slot Blue/Green router + `aws` read-only check | Tests all 11 lifecycle transitions: initial Blue, isolated Green deploy, health & smoke gates, CNAME swap, blocked failed swaps, post-swap failure, auto-rollback, and recovery. |
| **5. Performance Benchmarking** | `tests/performance/` & `testing/performance/` | Grafana `k6` (native or Docker `grafana/k6`) | Smoke, Load, Stress, Spike, Soak, and Deployment-Continuity probes with separate HTTP failure and k6 check thresholds. |
| **6. Failure Injection** | `testing/failure-injection/` | Controlled fault servers & sandboxed CLI checks | Injects 6 failure modes (`FI-01`..`FI-06`) to measure detection time, rollback initiation, and recovery time. |
| **7. Regression Detection** | `testing/comparison/` | Python + Pandas + Matplotlib | Compares Blue vs Green (3+ alternating repetitions) and cross-run baselines, emitting `PASS`, `FAIL`, or `INCONCLUSIVE`. |

---

## 2. Design Principles

1. **Immutability of Evidence:** Every execution uses a unique `RUN_ID` (`run-YYYYMMDDTHHMMSSZ`) under `reports/raw/<RUN_ID>/` so historical runs are never overwritten.
2. **Honesty in Reporting:** Unexecuted suites (e.g., AWS tests when credentials are absent, or Checkov if not installed) are explicitly recorded as `NOT RUN`, never fabricated.
3. **Production Safety:** Heavy stress/spike/soak tests and failure injection are strictly isolated to local/ephemeral instances or dedicated non-production targets.
4. **Separation of Concerns:** Absolute SLO compliance (`p95 < 500ms`, `error_rate < 1%`) is evaluated separately from relative regression comparisons (`Green vs Blue` or `current vs baseline`).
