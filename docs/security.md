# Security Architecture: IAM, OIDC & Secrets Management

This document details the security controls implemented across CI/CD, AWS infrastructure, and the Node.js runtime.

---

## 1. GitHub Actions OIDC (No Static AWS Keys)

- **What did we implement?** An AWS IAM OpenID Connect provider for `token.actions.githubusercontent.com` and an IAM Role (`<app>-github-deploy-role`) in `infrastructure/terraform/modules/iam`.
- **Why?** Static `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` secrets never expire automatically and are a frequent cause of cloud breaches if leaked.
- **How it works internally:**
  1. GitHub Actions requests a short-lived signed OIDC JWT (`permissions: id-token: write`).
  2. `aws-actions/configure-aws-credentials@v4` exchanges that JWT via `sts:AssumeRoleWithWebIdentity`.
  3. AWS verifies `aud == "sts.amazonaws.com"` and `sub` matches `repo:<github_org>/<github_repo>:environment:production` (or `ref:refs/heads/main`).
  4. AWS issues temporary credentials scoped strictly to the deployment session.
- **Failure / Limitation:** If another Terraform stack in the same AWS account already created the GitHub OIDC provider, set `create_github_oidc_provider = false` and pass `existing_oidc_provider_arn`.

---

## 2. Least-Privilege IAM Policies

- **Deployment Role (`github_deploy`):** Scoped exclusively to:
  - `s3:PutObject`, `s3:GetObject`, `s3:ListBucket` on the single artifacts bucket.
  - `elasticbeanstalk:CreateApplicationVersion`, `UpdateEnvironment`, `SwapEnvironmentCNAMEs` on `<app_name>` resources only.
  - Read-only `Describe*` actions required by the EB deployment scripts.
  - Scoped `iam:PassRole` restricted to `elasticbeanstalk.amazonaws.com` and `ec2.amazonaws.com` for the EB roles only.
- **Separation of Duties:** The CI/CD deployment role **cannot** create IAM users, modify VPCs, delete S3 buckets, or read Terraform state.
- **EB EC2 Instance Profile:** Uses AWS-managed Elastic Beanstalk tier policies (`WebTier`, `WorkerTier`, `MulticontainerDocker`) rather than broad admin rights.

---

## 3. Network & Compute Hardening

- **Security Group Isolation (`modules/networking`):**
  - `alb_sg`: Accepts HTTP (80) / optional HTTPS (443) from `allowed_ingress_cidrs` and forwards **only** port `8080` to `ec2_sg`.
  - `ec2_sg`: Accepts inbound port `8080` **strictly from `alb_sg`**. Direct internet access to EC2 port `8080` or SSH port `22` is blocked.
- **IMDSv2 Enforced:** `DisableIMDSv1 = "true"` protects EC2 instance metadata credentials against SSRF attacks.
- **S3 Security (`modules/storage`):**
  - `BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets` all enabled.
  - Server-side encryption (`AES256`) + versioning enabled.
  - Bucket policy explicitly denies non-HTTPS requests (`aws:SecureTransport = false`).
- **Docker Container Security:** Runs as non-root user `appuser` in `application/Dockerfile`.

---

## 4. Secrets, Environment Configuration & State Protection

- **No Committed Secrets:** `.gitignore` excludes `.env`, `*.tfstate*`, `*.tfvars`, `*.tfplan`, `*.pem`, and `*.key`. `.env.example` and `terraform.tfvars.example` contain placeholders only.
- **Sensitive Variables:** `metrics_auth_token` in Terraform is marked `sensitive = true`, and GitHub Actions reads `METRICS_AUTH_TOKEN` from `secrets` (automatically masked in workflow logs).
- **When to add Secrets Manager / SSM Parameter Store:** Currently the application has no database password or third-party API keys, so introducing Secrets Manager (\$0.40/secret/month) is unnecessary. If you later add RDS credentials or OAuth secrets, store them in **AWS SSM Parameter Store (Standard parameters are free)** or **AWS Secrets Manager** and grant `eb_ec2` read access to that single ARN prefix.
- **Terraform State Protection:** `bootstrap` enables S3 versioning, AES256 encryption, TLS enforcement, `prevent_destroy = true`, public access blocking, and DynamoDB state locking.

---

## 5. Supply-Chain & Application Security

- `ci.yml` and `deploy.yml` run `npm audit --omit=dev --audit-level=high` on `package-lock.json` and fail the build on high/critical runtime vulnerabilities.
- `app.js` disables `X-Powered-By`, HTML-escapes dynamic values rendered in `/`, and uses `crypto.timingSafeEqual` for `/metrics` Bearer token checks.
- **HTTPS Limitation:** By default, EB ALBs listen on HTTP port 80 so the demo works out of the box without purchasing a custom Route 53 domain or ACM certificate. For real public production traffic, attach an ACM TLS certificate on port 443 and redirect HTTP to HTTPS.
