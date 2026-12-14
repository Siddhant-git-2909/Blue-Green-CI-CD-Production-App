# Measured Test & Evaluation Results (`run-eval-20261214`)

This document records the **actual measured results** from execution run `run-eval-20261214` (captured in `reports/raw/run-eval-20261214/`, `reports/processed/`, `reports/charts/`, `reports/final/`, and `reports/html/index.html`).

---

## 1. Automated Verification Matrix

| Suite | Status | Measured Outcome | Notes / Scope |
| --- | --- | --- | --- |
| **Unit Tests & Coverage** | `PASS` | **17 / 17 passed** (`99.91%` lines, `82.76%` branches, `100.0%` functions) | Exceeded initial targets (`85%` lines, `65%` branches, `90%` funcs). |
| **API & Integration Tests** | `PASS` | **8 / 8 passed** (`delta_requests=7.0`, `delta_errors=2.0`, `delta_hist=7.0`) | Verified `/`, `/health`, `/version`, `/metrics`, `/api/*`, `400`, `404`. |
| **Prometheus Live Scrape** | `PASS` | **3 / 3 targets `up`** (`13` `http_requests_total` series) | Scraped local Docker `app:8080`, AWS Prod, and AWS Staging. |
| **Terraform & Security Audit** | `PASS` | `fmt=PASS`, `validate(bootstrap & prod)=PASS`, **8 / 8** HCL controls passed | `Checkov` CLI & `terraform plan` marked `NOT RUN` locally. |
| **Deployment Lifecycle** | `PASS` | **11 / 11 scenarios passed** | Local Blue/Green router; AWS live read-only check `NOT RUN` in sandbox. |
| **k6 Smoke (`grafana/k6`)** | `PASS` | **28 requests**, `0.0%` HTTP error, `100.0%` checks, `p95=6.73ms`, `p99=7.7ms` | Docker `grafana/k6:latest` against local app. |
| **k6 Load (`grafana/k6`)** | `PASS` | **7,888 requests** (`245.9 RPS`), `0.0%` error, `100.0%` checks, `p95=23.18ms`, `p99=190.71ms` | Passed all absolute SLO thresholds (`p95 < 500ms`, `p99 < 1000ms`, `err < 1%`). |
| **k6 Stress / Spike / Soak** | `NOT RUN` | - | Reserved for manual/scheduled `.github/workflows/performance.yml`. |
| **Failure Injection** | `PASS` | **6 / 6 scenarios passed** (`FI-01`..`FI-06`) | `FI-03` post-swap failure detected in `20.02ms`, recovered to `1.0.0` in `21.76ms`. |

---

## 2. Blue vs Green Benchmark (3 Alternating Repetitions × 15 VUs × 10s)

- **Blue `v1.0.0` (CloudKart Classic):** Mean `avg=1.44ms`, `p95=3.3633ms` (`sd=0.371`), `p99=22.2767ms`, `RPS=251.6333`, `0.0%` error, `RSS=60.82 MB`, `CPU=7.64%`.
- **Green `v2.0.0` (CloudKart Pro):** Mean `avg=1.5933ms`, `p95=4.1ms` (`sd=0.6655`), `p99=34.84ms`, `RPS=249.24`, `0.0%` error, `RSS=57.19 MB`, `CPU=7.98%`.
- **CloudWatch Metrics (EC2 Network / ALB TargetResponseTime):** `NOT AVAILABLE` in local benchmark (reported explicitly as null/not available).

---

## 3. Before vs After Deployment Continuity & Strategy Comparison

- **Blue-Green Local Probe:** `54` requests before (`1.0.0`, `0` failed, `p95=33.46ms`), `36` during Green boot (`1.0.0`, `0` failed, `p95=31.39ms`), `52` after swap (`2.0.0`, `0` failed, `p95=39.06ms`). Total deploy duration: `9.139s`.
- **Rolling Local Experiment:** Single-instance in-place restart caused **1 failed request** out of `1` probe during the `2.153s` restart window (`observed_interruption: true`).
- **Canary:** Documented architecturally only (`NOT AVAILABLE` experimentally).

---

## 4. Regression Detector Analysis

- **Absolute SLO Evaluation:** **`PASS`** (error rate `0.0% <= 1%`, `p95=23.18ms <= 500ms`, `p99=190.71ms <= 1000ms`, check pass rate `100% >= 99%`).
- **Relative Green vs Blue Comparison:** **`FAIL`** — Green's relative `p95` (`4.1ms` vs `3.3633ms`, `+21.9% > 20%` threshold) and `p99` (`34.84ms` vs `22.2767ms`, `+56.4% > 25%` threshold) exceeded percentage limits due to sub-5ms loopback scale sensitivity and the richer v2 payload + one Rep 1 tail sample (`76.93ms`). Throughput (`-0.95%`), error rate (`0.0`), and CPU (`+4.54%`) passed.
- **Cross-Run Baseline Comparison:** **`INCONCLUSIVE`** (no prior baseline run existed prior to `run-eval-20261214`).
