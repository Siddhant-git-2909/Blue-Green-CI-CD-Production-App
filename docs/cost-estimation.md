# AWS Cost Estimation & Cost-Saving Guide

This project is designed to be **portfolio-friendly and cost-conscious**, avoiding NAT Gateways (\$32+/mo each), EKS clusters (\$73/mo control plane), RDS Multi-AZ instances, and dedicated Prometheus/Grafana EC2 hosts.

> **Important:** Even with cost optimizations, keeping **two** Elastic Beanstalk LoadBalanced environments running 24/7 incurs AWS charges—primarily from the two Application Load Balancers and EC2 instances outside/exceeding the AWS Free Tier.

---

## Estimated Monthly Cost (us-east-1, 24/7 Running)

*Estimates based on standard published `us-east-1` on-demand rates (verify current pricing in AWS Pricing Calculator).*

| Resource | Configuration (Blue + Green) | Free Tier Eligible? | Est. Monthly Cost (After Free Tier) |
|---|---|---|---|
| **EC2 Compute** | 2 × `t3.micro` (1 per environment) | Yes (750 hrs/mo total for 12 mo on eligible accounts; 2 instances = ~1,460 hrs/mo, so ~710 hrs billed!) | ~\$7.50 – \$15.20 / mo |
| **Application Load Balancers** | 2 × ALB (1 for Blue, 1 for Green) | Partially (750 LCU/ALB hrs in 12-mo free tier; 2 ALBs = ~1,460 hrs/mo -> ~710 hrs billed!) | ~\$16.00 – \$32.40 / mo |
| **EBS gp3 Storage** | 2 × 8–10 GB root volumes | Yes (30 GB free in 12-mo free tier) | \$0.00 – \$1.60 / mo |
| **S3 Artifacts + TF State** | < 100 MB ZIPs + state | Yes (5 GB free in 12-mo free tier) | < \$0.10 / mo |
| **DynamoDB State Lock** | `PAY_PER_REQUEST`, few writes/mo | Yes (Always Free tier covers 25 GB / 25 WCU/RCU) | < \$0.05 / mo |
| **CloudWatch Logs & Alarms** | 14-day retention, 4 alarms, 1 dashboard | Partially (5 GB logs + 10 alarms + 3 dashboards Always Free) | \$0.00 – \$1.00 / mo |
| **NAT Gateway / EKS / RDS** | **Not used** | — | **\$0.00** |
| **Estimated Total** | | | **~\$24 – \$50 / month if left running 24/7** |

---

## What Costs Money Even When Idle?

1. **Application Load Balancers (ALBs):** Charged ~\$0.0225/hour **per ALB** regardless of traffic (~1,460 ALB-hours/month across Blue + Green). This is the **#1 idle cost driver**.
2. **EC2 Instances (`t3.micro`):** Charged per running hour whether serving traffic or idle (~0.0104/hour each). Two always-on instances exceed the single-instance 750-hour Free Tier allowance.
3. **EBS Volumes:** Charged per allocated GB/month while environments exist.

---

## Practical Cost-Saving Strategies for Portfolio Demos

1. **Tear Down After Demoing:** Run `terraform destroy` inside `infrastructure/terraform/environments/prod` immediately after recording screenshots/videos or completing an interview walkthrough. Re-provisioning takes ~8–10 minutes.
   - If you only run the stack for **4 hours** during a demo/interview, total AWS cost is roughly **\$0.25 – \$0.35**.
2. **Use Local Docker Compose for Daily Development:** Run `docker compose up --build` locally to test application changes, Prometheus scraping, and Grafana dashboards at **\$0.00** AWS cost.
3. **Keep `min_instances = 1`:** Avoid setting `MinSize = 2` during demos so each environment runs only 1 `t3.micro`.
4. **S3 Lifecycle Rule:** Already configured in `modules/storage` to automatically expire `releases/*` bundles after 90 days and non-current versions after 30 days.
5. **CloudWatch Retention Cap:** Log retention is capped at 14 days instead of infinite retention.
6. **Set an AWS Billing Budget Alert:** Create a \$5 or \$10 Zero-Spend / Monthly Cost Budget in AWS Billing before running `terraform apply`.
