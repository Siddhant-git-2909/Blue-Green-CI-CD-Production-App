# Blue-Green Deployment Evaluation & Strategy Comparison

This document evaluates Blue-Green deployment against Rolling and Canary alternatives using controlled local measurements alongside architectural AWS analysis.

---

## 1. Blue vs Green Controlled Benchmarking Protocol

To avoid biased single-run comparisons, `testing/comparison/run_blue_green_benchmark.py` controls for:
1. **Identical Warm-up:** Pre-warms JIT/HTTP pools on both slots before measurement.
2. **Alternating Execution Order:** Repetition 1 runs `Blue → Green`, Repetition 2 runs `Green → Blue`, Repetition 3 runs `Blue → Green` to eliminate temporal drift.
3. **Uniform Workload:** Identical k6 VU count, duration, and endpoint mix.
4. **Statistical Aggregation:** Reports **Mean**, **Median**, **Standard Deviation**, **Min**, and **Max** across >= 3 repetitions.

---

## 2. Before vs After Deployment Probe

`testing/comparison/run_deployment_benchmark.py` runs a continuous HTTP probe recording `(timestamp, phase, status_code, latency_ms, version)` across:
1. **Before (`before`):** Baseline production traffic served by Blue `v1.0.0`.
2. **During Deploy (`during_deploy`):** Parallel provisioning and health/smoke verification of Green `v2.0.0` while Blue handles 100% of production requests.
3. **Traffic Switch (`swap`):** Router switches target pointer to Green `v2.0.0`.
4. **After (`after`):** Post-promotion production traffic served by Green `v2.0.0`.

---

## 3. Strategy Comparison: Blue-Green vs Rolling vs Canary

| Dimension | Blue-Green (Implemented) | Rolling Update (Local Measured + AWS Architectural) | Canary (Architectural Comparison Only) |
| --- | --- | --- | --- |
| **How Traffic Routes** | Two parallel EB environments (`blue`, `green`); `SwapEnvironmentCNAMEs` exchanges DNS CNAMEs. | Single environment updates batches of instances in-place behind one ALB. | Weighted ALB listener rules (e.g., 5% → 25% → 100% target group weights). |
| **Traffic Interruption** | Minimal locally (0 failed probe requests); on AWS bounded by DNS TTL and 30s ALB draining. | On single-instance in-place updates, causes measurable downtime/503s during restart; multi-instance batches serve mixed versions simultaneously. | Lowest blast radius; only small % of traffic hits new release initially. |
| **Rollback Mechanism** | Reverse CNAME swap to warm Blue slot (~1–2 min DNS propagation). | Redeploy previous artifact across batches (slow, minutes to tens of minutes). | Shift target group weight back to 0% (seconds). |
| **Compute Cost** | 2x baseline during steady state (2 ALBs + 2 ASGs). | 1x baseline (+ optional surge batch). | 1x + small canary capacity. |
| **Evidence Status** | **Measured locally** (+ AWS EB workflow implemented). | **Measured locally** (single-slot restart experiment); AWS multi-AZ batching is architectural. | **Architectural comparison only** (not experimentally executed). |

---

## 4. Honest Limitations of CNAME-Based Blue-Green on AWS

We explicitly do **not** claim mathematical zero downtime on AWS Elastic Beanstalk:
- **DNS Propagation & Client Caching:** Resolvers and JVM/browser caches may honor or exceed Route 53 TTLs, causing traffic to reach the previous slot briefly after `SwapEnvironmentCNAMEs`.
- **Connection Draining:** Existing HTTP keep-alive connections finish on the previous ALB target group within `DeregistrationDelay` (`30s` in Terraform).
