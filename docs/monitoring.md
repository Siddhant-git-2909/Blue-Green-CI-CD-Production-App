# Monitoring Architecture: Prometheus, Grafana & CloudWatch

This project uses **two complementary monitoring layers** tailored for local demonstration vs cost-conscious AWS production operations.

---

## 1. Application Metrics (`GET /metrics`)

- **What did we implement?** Prometheus instrumentation using `prom-client` in `application/src/metrics.js`.
- **Metrics exposed:**
  - `http_requests_total` (Counter: `method`, `route`, `status_code`)
  - `http_errors_total` (Counter: `method`, `route`, `status_code` for HTTP `>= 400`)
  - `http_request_duration_seconds` (Histogram: `method`, `route`, `status_code`)
  - `app_info` (Gauge: `version`, `environment`, `git_sha`)
  - `app_uptime_seconds` (Gauge)
  - `app_health_status` (Gauge: `1` healthy, `0` draining/unhealthy)
  - `app_nodejs_*` default Node.js event loop, heap, and GC metrics.
- **Cardinality protection:** Unmatched 404 URLs are normalized to `route="unmatched"` instead of raw `req.originalUrl` so automated vulnerability scanners cannot trigger unbounded Prometheus time-series growth.
- **Endpoint security:** When `METRICS_AUTH_TOKEN` is set in production, `/metrics` requires `Authorization: Bearer <token>` verified via `crypto.timingSafeEqual`.

---

## 2. Local Monitoring Stack (Docker Compose + Prometheus + Grafana)

- **What did we implement?** `docker-compose.yml` launches the Node.js app alongside Prometheus (`prom/prometheus:v2.54.1`) and Grafana (`grafana/grafana:11.3.0`) with pre-provisioned datasources, alert rules (`monitoring/prometheus/alerts.yml`), and an **App Overview** dashboard (`monitoring/grafana/dashboards/app-overview.json`).
- **Dashboard panels:**
  - Application Health (`app_health_status`)
  - Uptime (`app_uptime_seconds`)
  - Total HTTP Requests & Error Rate %
  - HTTP Request Rate by Route (`rate(http_requests_total[1m])`)
  - HTTP Response Status Codes breakdown
  - Request Latency p50 / p95 / p99 (`histogram_quantile`)

---

## 3. AWS Production Monitoring (`modules/monitoring`)

- **What did we implement?**
  - **Elastic Beanstalk Enhanced Health** (`SystemType = "enhanced"`) reporting instance-level and application-level metrics to CloudWatch every 10–60s.
  - **CloudWatch Logs Streaming** (`StreamLogs = true`, `RetentionInDays = 14`, `DeleteOnTerminate = false`) so logs survive instance replacement or environment termination.
  - **CloudWatch Alarms + SNS Topic**:
    - `EnvironmentHealth >= 15` (Warning/Degraded/Severe)
    - `ApplicationRequests5xx > 5` over 2 minutes
  - **CloudWatch Dashboard (`<app_name>-overview`)** comparing Blue and Green health, 2xx/5xx counts, P95 latency, and EC2 CPU utilization side by side.

---

## Why Local Prometheus/Grafana vs CloudWatch in Production?

| Concern | Local Docker Compose (Prometheus + Grafana) | AWS Production (CloudWatch) |
|---|---|---|
| **Purpose** | Demonstrate PromQL queries, scrape configs, alert rules, and Grafana dashboards locally | Native AWS infrastructure observability with zero extra EC2 maintenance |
| **Cost** | \$0 (runs locally on developer laptop) | Included free tier + minimal alarm/log ingestion cost |
| **Why not host Prometheus/Grafana on extra EC2 in AWS?** | Running dedicated monitoring EC2 instances adds unnecessary compute cost, patching burden, and security-group exposure for a portfolio project. If production PromQL is needed later, **Amazon Managed Service for Prometheus (AMP)** + **Amazon Managed Grafana** or an internal Prometheus scraper with `METRICS_AUTH_TOKEN` is preferred. |

---

## Failure Modes & Limitations

- If `METRICS_AUTH_TOKEN` is left empty on a public EB environment, `/metrics` is publicly readable and can reveal Node.js version, uptime, and route patterns—always configure `METRICS_AUTH_TOKEN` in production.
- Local Prometheus uses ephemeral container storage (`--storage.tsdb.retention.time=24h`) by design; restarting containers clears historical local metrics.
- CloudWatch email alerts require confirming the SNS subscription email sent after `terraform apply`.
