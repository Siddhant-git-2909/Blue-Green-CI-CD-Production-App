# Failure Injection & Rollback Methodology

All failure injection experiments are executed strictly in an isolated local sandbox (`testing/failure-injection/run_failure_injection.py`) and **never** target real production environments.

---

## 1. Failure Scenarios Evaluated

| Scenario ID | Failure Injected | Expected Behaviour | Detection Mechanism |
| --- | --- | --- | --- |
| **FI-01** | Green `/health` returns `503 unhealthy` | Deployment rejected before CNAME swap; Blue remains active. | Pre-swap health gate (`GET /health != 200`). |
| **FI-02** | Green `GET /` returns `HTTP 500` | Smoke test fails and blocks traffic switch. | `smoke-test.sh` root route assertion (`status != 200`). |
| **FI-03** | Green fails (`500`) immediately after CNAME swap | Post-swap validation fails; automatic CNAME swap-back restores Blue. | Post-swap production smoke test failure triggers automatic revert. |
| **FI-04** | Green deployment fails to boot / connection refused | Inactive environment readiness check aborts; Blue unaffected. | Connection error / readiness timeout on inactive slot. |
| **FI-05** | Prometheus scraper unreachable (`port 59999`) | Application continues serving `/`, `/health`, `/api/products` normally. | Decoupled pull-based `/metrics` architecture (no blocking push calls). |
| **FI-06** | Insufficient/invalid AWS deployment credentials | Deployment fails safely with non-zero exit code and zero secret leakage. | AWS STS/CLI error validation before any environment mutation. |

---

## 2. Recorded Telemetry Per Scenario

Each scenario automatically records:
- `scenario_id` & `failure_injected`
- `detection_time_ms` & `detection_mechanism`
- `deployment_state` (`REJECTED_BEFORE_SWAP`, `BLOCKED_BEFORE_SWAP`, `ROLLED_BACK_TO_BLUE`, etc.)
- `rollback_initiation_time_ms` & `recovery_time_ms`
- `final_production_version` & `status`

Measured results for the latest run are compiled automatically in [`reports/final/rollback-report.md`](../reports/final/rollback-report.md) and [`docs/test-results.md`](test-results.md).
