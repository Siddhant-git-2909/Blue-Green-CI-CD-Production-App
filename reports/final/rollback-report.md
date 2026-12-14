# Failure Injection & Rollback Evaluation Report (`run-eval-20261214`)

| ID | Failure Injected | Detection Time | Mechanism | Deployment State | Rollback Init | Recovery Time | Final Prod Version | Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `FI-01` | Green /health returns HTTP 503 unhealthy | 40.65 ms | Pre-swap health gate (/health != 200) | `REJECTED_BEFORE_SWAP` | 0.0 ms | 0.0 ms | `1.0.0` | `PASS` |
| `FI-02` | Green GET / responds with HTTP 500 | 3.24 ms | smoke-test.sh root endpoint assertion (status != 200) | `BLOCKED_BEFORE_SWAP` | 0.0 ms | 0.0 ms | `1.0.0` | `PASS` |
| `FI-03` | New production slot becomes unhealthy (HTTP 500) right after swap | 20.02 ms | Post-swap production smoke test failure | `ROLLED_BACK_TO_BLUE` | 0.0 ms | 21.76 ms | `1.0.0` | `PASS` |
| `FI-04` | Green slot fails to start / connection refused | 2009.28 ms | Inactive environment readiness & health poll timeout | `ABORTED_BLUE_UNAFFECTED` | 0.0 ms | 0.0 ms | `1.0.0` | `PASS` |
| `FI-05` | Prometheus server unreachable (port 59999 closed) | 2692.43 ms | Application health & storefront probe independent of Prometheus scraper | `APP_FULLY_OPERATIONAL` | 0.0 ms | 0.0 ms | `2.0.0` | `PASS` |
| `FI-06` | Invalid/insufficient AWS deployment credentials | 3508.34 ms | AWS CLI non-zero exit code before environment mutation | `FAILED_SAFELY_NO_CRED_LEAK` | 0.0 ms | 0.0 ms | `1.0.0` | `PASS` |
