# Architecture & Design Decisions

This document explains every major component using a structured engineering framework: **What**, **Why**, **Problem Solved**, **Internal Mechanics**, **Alternatives Considered**, **Failure Modes**, and **Limitations**.

---

## System Architecture Diagram

```mermaid
flowchart LR
  subgraph GitHub["GitHub & CI/CD"]
    PR[Pull Request / Merge to main] --> CI[CI Workflow: Lint, Test, Audit, Zip]
    CI --> CD[CD Workflow: OIDC Auth + Blue-Green Script]
    CD -->|STS AssumeRoleWithWebIdentity| OIDC[AWS IAM OIDC]
  end

  subgraph AWS["AWS Account (Single Region, Default VPC)"]
    S3[(S3 Artifacts Bucket\nSSE-AES256 + Versioning)]
    EB[Elastic Beanstalk App]

    subgraph BlueSlot["Blue Slot (e.g., Active Prod)"]
      BlueALB[Application Load Balancer]
      BlueASG[Auto Scaling Group\n1-2x t3.micro EC2]
      BlueALB --> BlueASG
    end

    subgraph GreenSlot["Green Slot (e.g., Inactive Staging)"]
      GreenALB[Application Load Balancer]
      GreenASG[Auto Scaling Group\n1-2x t3.micro EC2]
      GreenALB --> GreenASG
    end

    CD -->|Upload ZIP| S3
    CD -->|Update Inactive Env| EB
    EB --> BlueSlot
    EB --> GreenSlot
    CD -->|swap-environment-cnames| BlueALB
    CD -->|swap-environment-cnames| GreenALB
    BlueSlot --> CW[CloudWatch Logs, Metrics & Alarms]
    GreenSlot --> CW
  end
```

---

## 1. Unified Node.js Application (`application/`)

- **What did we implement?** A single Express.js 4 / Node.js 20 application exposing `/`, `/health`, `/version`, `/metrics`, `/api/info`, and `/api/features`, plus graceful `SIGTERM` draining and `node --test` unit/integration tests.
- **Why did we implement it?** The original repository duplicated `app-v1/` and `app-v2/` as two separate source trees with hardcoded version strings and committed `.zip` binaries. Production engineering builds one immutable artifact from one codebase and injects version/SHA metadata at build time.
- **What problem does it solve?** Eliminates code drift between v1 and v2, enables automated testing and linting before packaging, and provides deterministic `/version` and `/health` signals for smoke tests.
- **How does it work internally?** `scripts/package-app.sh` writes `version.json` (`version`, `gitSha`, `buildTime`). At runtime `src/config.js` merges `version.json` with EB environment variables (`ENVIRONMENT_SLOT`, `METRICS_AUTH_TOKEN`). On `SIGTERM`, `src/server.js` flips `state.isDraining = true` so `/health` immediately returns HTTP `503` while existing HTTP connections finish draining.
- **Why this over alternatives?** Keeping Node.js 20 + Express preserves the existing repository's stack and avoids an unnecessary rewrite to Python/Go or microservices.
- **What happens if it fails?** Unhealthy `/health` responses cause the ALB target group to stop routing traffic and Elastic Beanstalk health to transition to `Red`/`Severe`, halting pre-swap promotion or triggering CloudWatch alarms.
- **Limitations:** No backing database is included; stateful schema migrations across Blue and Green would require expand-and-contract backward-compatible DB changes.

---

## 2. Dual Elastic Beanstalk Environments (Blue & Green)

- **What did we implement?** Two parallel `LoadBalanced` Elastic Beanstalk environments (`<app>-blue` and `<app>-green`) managed via a `for_each` map in `infrastructure/terraform/modules/elastic_beanstalk`.
- **Why did we implement it?** Updating a single EB environment in place (`Rolling` or `AllAtOnce`) modifies live production instances directly. Maintaining two environments allows deploying and smoke-testing a new release in total isolation before shifting traffic.
- **What problem does it solve?** Prevents broken builds, bad `npm ci` installs, or startup crashes from touching live production users, and provides an instant rollback target (the retained previous environment).
- **How does it work internally?** Each environment owns its own ALB, Auto Scaling Group, and EC2 instances. One environment holds `<app>-prod.<region>.elasticbeanstalk.com` and the other holds `<app>-staging.<region>.elasticbeanstalk.com`. `aws elasticbeanstalk swap-environment-cnames` exchanges the Route 53 CNAME records managed by Elastic Beanstalk.
- **Why Elastic Beanstalk over ECS/EKS or EC2+CodeDeploy?** Elastic Beanstalk is the source repository's platform, offers native `swap-environment-cnames` without writing custom ALB weighted target-group scripts or paying \$73/month for an EKS control plane.
- **What happens if it fails?** If the inactive environment fails during deployment or smoke tests, production traffic remains on the active environment completely unaffected.
- **Limitations:** CNAME swapping relies on DNS propagation (TTL) and keeps two ALBs + EC2 groups running simultaneously, doubling baseline infrastructure cost compared to a single environment.

---

## 3. Modular Terraform Infrastructure (`infrastructure/terraform/`)

- **What did we implement?** Five focused modules (`networking`, `storage`, `iam`, `elastic_beanstalk`, `monitoring`) plus a `bootstrap` stack for S3 remote state + DynamoDB locking.
- **Why did we implement it?** The original repository mixed IAM, S3, and duplicated Blue/Green environment HCL in root files with local state and hardcoded `version_label` attributes.
- **What problem does it solve?** Eliminates Blue/Green HCL duplication, prevents Terraform from fighting CI/CD over `version_label` and `cname_prefix` via `lifecycle { ignore_changes }`, secures SGs (EC2 port 8080 accepts traffic *only* from the ALB SG), and prevents concurrent Terraform corruption via DynamoDB state locking.
- **How does it work internally?** `environments/prod/main.tf` wires outputs from `networking` and `storage` into `iam` and `elastic_beanstalk`. Partial backend config (`backend.tf`) separates environment state coordinates from code.
- **Why Terraform over CloudFormation/CDK?** Matches the existing codebase, supports declarative drift checking, and keeps infrastructure readable without runtime language tooling.
- **What happens if it fails?** State locking prevents partial concurrent writes; `terraform plan` previews changes before any mutation; `prevent_destroy` on the bootstrap S3 bucket guards against accidental state deletion.
- **Limitations:** Requires running the `bootstrap` stack once before remote state can be used in `environments/prod`.

---

## 4. GitHub Actions + AWS IAM OIDC

- **What did we implement?** Three workflows (`ci.yml`, `deploy.yml`, `terraform.yml`) authenticating to AWS via OpenID Connect (`aws-actions/configure-aws-credentials@v4`).
- **Why did we implement it?** Long-lived `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` secrets create static credential leakage risk. OIDC issues short-lived STS tokens scoped to a specific GitHub repository and environment.
- **What problem does it solve?** Automates testing, security auditing, artifact promotion, environment detection, and rollback without static AWS keys or manual console clicks.
- **How does it work internally?** GitHub signs an OIDC JWT containing `sub` (`repo:<org>/<repo>:environment:production`). AWS IAM validates the signature against `token.actions.githubusercontent.com` and issues temporary credentials for the least-privilege deploy role.
- **Why GitHub Actions over Jenkins/CodePipeline?** Zero self-hosted runner maintenance cost, native PR/Environment approval gates, and first-class OIDC integration.
- **What happens if it fails?** CI fails fast before packaging; `deploy.yml` aborts before CNAME swap if pre-swap health/smoke tests fail, or automatically swaps back if post-swap checks fail.
- **Limitations:** Requires repository variables (`AWS_DEPLOY_ROLE_ARN`, `ARTIFACTS_S3_BUCKET`) and GitHub Environment reviewers to be configured once by the repo owner.
