# Failure Scenarios & Rollback Strategy

A key benefit of Blue-Green deployment is separating **deployment risk** (building, starting, and warming a new version) from **release risk** (shifting live user traffic).

---

## Failure Matrix

| Stage | Failure Example | Impact on Production Users | System Response |
|---|---|---|---|
| **CI Stage** | Lint error, failed unit test, `npm audit` critical CVE | **None** | Pipeline fails fast; no artifact uploaded to S3. |
| **Inactive Deploy** | `npm ci` fails on EC2, missing env var, app crashes on port 8080 | **None** | `wait-for-eb-health.sh` detects timeout or `Health=Red`, prints EB error events, and exits before swap. |
| **Pre-Swap Smoke Test** | `/health` returns 503, `/version` reports wrong SHA | **None** | `smoke-test.sh` fails on staging URL; CNAME swap is **never executed**. |
| **Post-Swap Verification** | Production CNAME fails `/health` or returns unexpected version after swap | **Brief degradation during DNS window** | `deploy-blue-green.sh` automatically runs `swap-environment-cnames` back to the previous slot! |
| **Post-Release Runtime Regression** | Memory leak or elevated 5xx discovered 20 minutes after release | **Affected until rollback** | Operator triggers manual swap (`swap-environments.ps1` or AWS CLI) back to the retained previous slot. |

---

## Automatic Rollback Mechanism

In `scripts/deploy-blue-green.sh`:

1. **Before swapping**, the script queries `http://${PROD_CNAME}/version` to record `PREV_PROD_VERSION` and `PREV_PROD_SHA`.
2. After `aws elasticbeanstalk swap-environment-cnames` completes, `smoke-test.sh` probes `http://${PROD_CNAME}` up to 24 attempts (10s interval) requiring **3 consecutive passes** verifying `APP_VERSION` and `GIT_SHA`.
3. If `smoke-test.sh` exits non-zero:
   - The script immediately invokes `aws elasticbeanstalk swap-environment-cnames` in reverse (`--source-environment-name "$TARGET_ENV" --destination-environment-name "$ACTIVE_ENV"`).
   - Waits for `$ACTIVE_ENV` to stabilize.
   - Verifies `$PROD_CNAME` is serving `PREV_PROD_VERSION` / `PREV_PROD_SHA`.
   - Exits with status code `1` so GitHub Actions marks the deployment failed and alerts the team.

---

## Why We Retain the Previous Environment

We **never** terminate or overwrite the old production environment immediately after a successful promotion:
- Keeping it warm allows **sub-minute rollback** via a single CNAME swap rather than waiting 5–10 minutes to provision new EC2 instances and run `npm ci`.
- The old environment stays idle on the staging CNAME until the *next* release overwrites it.

---

## Manual Emergency Rollback

From any workstation with AWS CLI access:

```powershell
# Windows PowerShell
.\scripts\swap-environments.ps1 -Region us-east-1
```

Or directly via AWS CLI (replace environment names with your `blue`/`green` names):

```bash
aws elasticbeanstalk swap-environment-cnames \
  --source-environment-name bluegreen-prod-app-green \
  --destination-environment-name bluegreen-prod-app-blue \
  --region us-east-1
```

---

## Rollback Limitations

- **DNS TTL Delay:** Just like forward promotion, rollback relies on clients honoring DNS TTLs (~60s).
- **External Side Effects:** If the faulty release wrote corrupted data to an external database or third-party webhook, rolling back code stops further corruption but does not automatically undo already-persisted bad data.
- **Health Check Blind Spots:** Automated rollback only catches regressions detectable via `/health`, `/version`, `/api/info`, and `/metrics`. Business-logic errors returning HTTP 200 require CloudWatch Alarms + human or synthetic-canary monitoring.
