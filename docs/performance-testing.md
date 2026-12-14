# Performance Testing Methodology (Grafana k6)

All performance experiments use **Grafana k6** scripts located in `tests/performance/`, parameterized via environment variables (`BASE_URL`, `VIRTUAL_USERS`, `DURATION`, `RAMP_UP`, `RAMP_DOWN`, `TARGET_ENVIRONMENT`, `RUN_ID`).

---

## 1. Workload Profiles

| Script | Workload Type | Purpose | Default Profile | Acceptance Criteria (Experimental) |
| --- | --- | --- | --- | --- |
| `smoke.js` | Smoke | Sanity check under minimal concurrency | 3 VUs, 15s | `http_req_failed < 0.5%`, `p95 < 300ms`, `p99 < 600ms`, checks `>= 99.5%` |
| `load.js` | Load | Expected normal traffic | 10 → 30 → 50 VUs ramp | `http_req_failed < 1%`, `p95 < 500ms`, `p99 < 1000ms`, checks `>= 99%` |
| `stress.js` | Stress | Identify saturation & degradation ceiling | Ramp up to 150 VUs (`abortOnFail` at 25% error) | `http_req_failed < 5%`, `p95 < 1200ms`, `p99 < 2500ms` |
| `spike.js` | Spike | Sudden burst traffic & recovery | 5 → 120 → 5 VUs | `http_req_failed < 5%`, `p95 < 1500ms`, `p99 < 3000ms` |
| `soak.js` | Soak | Detect latency drift or resource leaks over time | 20 VUs, 10m default (2m configurable in CI) | `http_req_failed < 1%`, `p95 < 600ms`, `p99 < 1200ms` |
| `deployment-continuity.js` | Continuity | Observe HTTP status & version switch across deploy | 10 VUs, 30s | `http_req_failed < 1%`, `p95 < 500ms`, checks `>= 99%` |

---

## 2. Check Failures vs HTTP Request Failures

k6 distinguishes two failure signals that are reported **independently**:
- **HTTP Request Failure (`http_req_failed`):** Network errors, timeouts, or non-2xx/3xx HTTP status codes (e.g., `500`, `503`).
- **k6 Check Pass Rate (`k6_check_pass_rate`):** Functional payload assertions (e.g., `status === 'healthy'`, expected HTML title, valid JSON). An endpoint could return HTTP `200` (passing `http_req_failed`) while serving broken JSON (failing `checks`).

---

## 3. Experimental Caveats

- Local benchmarks measure Node.js Express throughput over loopback (`127.0.0.1` / Docker bridge) without network RTT, ALB hops, or EC2 `t3.micro` CPU credit limits.
- A short soak run validates immediate stability; true memory leak detection requires multi-hour sustained load.
- Heavy workloads (`stress`, `spike`, `soak`) live in `.github/workflows/performance.yml` (manual/weekly schedule) and are never sent to production by default.
