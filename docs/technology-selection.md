# Technology Selection & Engineering Trade-offs

This document justifies every core technology choice in the project and compares realistic alternatives.

| Layer | Selected Technology | Alternatives Considered | Why Selected | Trade-offs / Limitations |
| --- | --- | --- | --- | --- |
| **App Runtime** | Node.js 20 + Express | Python/FastAPI, Go | Preserves original repository stack; lightweight HTTP server with built-in `node:test` runner and V8 coverage. | Single-threaded event loop saturates under heavy CPU-bound tasks (suitable for I/O-bound web/API tier). |
| **Hosting Platform** | AWS Elastic Beanstalk (AL2023) | Amazon ECS/Fargate, EKS (Kubernetes), EC2 + CodeDeploy | Built-in ALB/ASG/CloudWatch integration and native `swap-environment-cnames` API without EKS control-plane cost (~\$73/mo). | CNAME swapping depends on DNS TTL; less granular traffic splitting than ALB weighted Canary rules. |
| **IaC** | Modular Terraform (`>= 1.9`) | AWS CloudFormation, AWS CDK | Declarative drift detection, state locking via DynamoDB, reusable `for_each` Blue/Green module, `ignore_changes` for CI-owned versions. | Requires one-time bootstrap stack for S3 state + DynamoDB locks. |
| **CI/CD & Auth** | GitHub Actions + AWS IAM OIDC | Jenkins + static IAM keys, AWS CodePipeline | Zero runner maintenance, PR gates, native GitHub Environments, and short-lived OIDC STS tokens (`AssumeRoleWithWebIdentity`). | Requires one-time OIDC provider + repo variable setup. |
| **Load Testing** | Grafana `k6` | Apache JMeter, Locust | Developer-friendly JS test-as-code, native p50/p90/p95/p99 thresholds, low memory footprint, NDJSON export. | Distributed multi-region load requires k6 Cloud or Kubernetes operator. |
| **Observability** | Prometheus + Grafana (local) & CloudWatch (AWS) | Full EC2 Prometheus cluster in AWS | Avoids paying for dedicated monitoring EC2 instances in a portfolio budget while demonstrating real PromQL dashboards + CloudWatch alarms. | Local Prometheus scrapes AWS endpoints only while running locally (unless hosted remotely). |
| **Data & Charts** | Python + Pandas + Matplotlib | Manual Excel / static Markdown | Reproducible statistical aggregation (mean, median, stddev, min, max), automated PNG charts, and HTML/Markdown reports. | Requires Python 3 + Pandas + Matplotlib in the evaluation environment. |
