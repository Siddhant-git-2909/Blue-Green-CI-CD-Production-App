# Performance & Blue vs Green Benchmarking Report (`run-eval-20261214`)

## 1. k6 Workload Execution Summary

| Workload | Status | Total Requests | Throughput (RPS) | p95 Latency | p99 Latency | HTTP Error Rate | k6 Check Pass Rate |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Smoke | `PASS` | 28 | 0.62 | 6.73 ms | 7.7 ms | 0.0% | 100.0% |
| Load | `PASS` | 7888 | 245.9 | 23.18 ms | 190.71 ms | 0.0% | 100.0% |
| Stress | `NOT RUN` | - | - | - | - | - | - |
| Spike | `NOT RUN` | - | - | - | - | - | - |
| Soak | `NOT RUN` | - | - | - | - | - | - |

## 2. Blue vs Green Controlled Comparison (3 alternating repetitions x 15 VUs x 10s (+3s warmup))

- **Execution Environment:** `local-controlled`
- **Source:** `k6 + Prometheus /metrics (CloudWatch N/A locally)`

| Metric | Blue v1.0.0 | Green v2.0.0 |
| --- | --- | --- |
| `avg_latency_ms` | 1.44 (med 1.5, sd 0.14) | 1.5933 (med 1.59, sd 0.225) |
| `p50_latency_ms` | 1.02 (med 1.07, sd 0.1044) | 0.96 (med 0.93, sd 0.1277) |
| `p90_latency_ms` | 2.5567 (med 2.5, sd 0.2011) | 3.1167 (med 3.06, sd 0.3485) |
| `p95_latency_ms` | 3.3633 (med 3.44, sd 0.371) | 4.1 (med 4.07, sd 0.6655) |
| `p99_latency_ms` | 22.2767 (med 14.09, sd 15.2573) | 34.84 (med 15.96, sd 36.5152) |
| `max_latency_ms` | 22.2767 (med 14.09, sd 15.2573) | 34.84 (med 15.96, sd 36.5152) |
| `rps` | 251.6333 (med 251.01, sd 1.4586) | 249.24 (med 248.86, sd 0.7735) |
| `http_error_rate` | 0.0 (med 0.0, sd 0.0) | 0.0 (med 0.0, sd 0.0) |
| `memory_rss_mb` | 60.82 (med 60.64, sd 1.0615) | 57.1867 (med 57.12, sd 0.6227) |
| `cpu_utilization_pct` | 7.6367 (med 8.33, sd 1.2009) | 7.9833 (med 8.33, sd 1.6771) |

## 3. Regression Verdict
- **Overall Status:** `FAIL`
- **Note:** Missing CloudWatch metrics in local runs are explicitly recorded as `NOT AVAILABLE` rather than fabricated.
