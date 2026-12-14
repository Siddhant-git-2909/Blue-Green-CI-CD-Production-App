# Metrics Reference, Formulas & Collection Architecture

Every metric used in our dashboards, SLO gates, and regression engine has a precise mathematical definition and verified collection source.

---

## 1. Core Mathematical Formulas

1. **Error Rate:**
   $$\text{Error Rate} = \frac{\text{Failed Requests (4xx/5xx or network error)}}{\text{Total Requests}}$$

2. **Request Success Rate:**
   $$\text{Success Rate} = 1 - \text{Error Rate} = \frac{\text{Successful Requests}}{\text{Total Requests}}$$

3. **Throughput (RPS):**
   $$\text{Throughput (RPS)} = \frac{\text{Total Completed Requests}}{\text{Measurement Duration (seconds)}}$$

4. **p95 and p99 Latency:**
   - **p95 Latency:** The 95th percentile of observed request durations (`histogram_quantile(0.95, ...)` in PromQL or `p(95)` in k6) — 95% of requests completed faster than this value.
   - **p99 Latency:** The 99th percentile (`histogram_quantile(0.99, ...)` / `p(99)`) — captures tail latency experienced by the slowest 1% of requests.

5. **Availability:**
   $$\text{Availability (\%)} = \frac{\text{Successful Health/Request Probes}}{\text{Total Probes}} \times 100$$

6. **Deployment Duration:**
   $$\text{Deployment Duration} = T_{\text{post-swap verified}} - T_{\text{deploy initiated}}$$

7. **Rollback Duration:**
   $$\text{Rollback Duration} = T_{\text{previous version healthy on prod}} - T_{\text{rollback initiated}}$$

8. **Performance Regression Percentage:**
   $$\text{Regression (\%)} = \frac{M_{\text{candidate}} - M_{\text{baseline}}}{M_{\text{baseline}}} \times 100$$
   *(For latency/CPU, positive `%` above threshold indicates regression; for throughput RPS, negative `%` drop below threshold indicates regression.)*

---

## 2. Metric Sources: Prometheus vs CloudWatch vs CloudWatch Agent

| Metric Category | Collection Mechanism | Exact Metric Names | Notes / Requirements |
| --- | --- | --- | --- |
| **Application HTTP & Health** | Prometheus scraping `/metrics` (`prom-client`) | `http_requests_total`, `http_errors_total`, `http_request_duration_seconds`, `app_uptime_seconds`, `app_health_status`, `app_info` | Low-cardinality labels only (`method`, `route`, `status_code`, `slot`). |
| **Node.js Process Runtime** | Prometheus `collectDefaultMetrics` | `app_nodejs_process_resident_memory_bytes`, `app_nodejs_process_cpu_seconds_total` | Always available without an OS agent. |
| **k6 Load Generator** | k6 `--out json` & summary JSON | `http_reqs`, `http_req_failed`, `http_req_duration`, `k6_check_pass_rate` | Separates HTTP transport/status errors from functional check failures. |
| **AWS EC2 & ALB Native** | AWS CloudWatch (`AWS/EC2`, `AWS/ApplicationELB`, `AWS/ElasticBeanstalk`) | `CPUUtilization`, `NetworkIn`, `NetworkOut`, `RequestCount`, `TargetResponseTime`, `HealthyHostCount`, `UnHealthyHostCount`, `HTTPCode_Target_5XX_Count` | Available only when AWS environments are provisioned and active. |
| **AWS EC2 OS Memory** | AWS CloudWatch Agent (`CWAgent`) | `mem_used_percent` | **Requires CloudWatch Agent** on EC2; hypervisor metrics alone do not expose guest RAM usage. |
