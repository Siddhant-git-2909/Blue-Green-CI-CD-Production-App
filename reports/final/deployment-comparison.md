# Deployment & Strategy Comparison Report (`run-eval-20261214`)

## 1. Before vs After Deployment Probe (Blue-Green Local Controlled)
- **Time to Green Healthy:** 2.128s
- **Traffic Switch Duration (Router):** 0.0ms
- **Total Deployment Duration:** 9.139s

| Window | Requests | Failed / 5xx | Error Rate | Avg Latency | p95 Latency | p99 Latency | Versions Observed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Before (Blue) | 54 | 0 | 0.0 | 14.09 ms | 33.46 ms | 38.46 ms | 1.0.0 |
| During Deploy | 36 | 0 | 0.0 | 10.74 ms | 31.39 ms | 40.24 ms | 1.0.0 |
| After (Green) | 52 | 0 | 0.0 | 16.62 ms | 39.06 ms | 44.19 ms | 2.0.0 |

## 2. Deployment Strategy Comparison (Measured vs Architectural)

| Strategy | Measurement Basis | Duration | Failed Requests | Rollback Duration | Resource Cost |
| --- | --- | --- | --- | --- | --- |
| Blue-Green (Measured Local + AWS Design) | Measured locally; AWS CNAME TTL/connection draining documented | 9.139s | 0 | Seconds to ~1-2 min (reverse CNAME swap to warm Blue slot) | 2x compute & 2x ALB (Blue + Green active simultaneously) |
| Rolling Update (Measured Local Single-Slot + AWS Architectural) | Measured locally via in-place restart; AWS multi-instance rolling is architectural | 2.153s | 1 | Slow (must redeploy old v1 artifact across batches) | 1x baseline capacity (or 1x + batch surge) |
| Canary (Architectural Comparison — Not Implemented in AWS) | Theoretical / architectural comparison only (not experimentally executed) | NOT AVAILABLE | NOT AVAILABLE | Seconds (shift ALB target group weight back to 0%) | 1x + canary capacity behind shared ALB listener rules |

## 3. Measurement Limitations
- Local proxy swaps occur atomically in memory without Route 53 DNS TTL caching.
- On AWS Elastic Beanstalk, `SwapEnvironmentCNAMEs` propagation depends on client DNS caching and ALB `DeregistrationDelay` (30s).
