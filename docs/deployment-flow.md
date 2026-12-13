# Blue-Green Deployment Lifecycle

This document traces every stage of a release from `git push` to production verification and explains the edge cases handled by `scripts/deploy-blue-green.sh`.

---

## End-to-End Flow

```mermaid
sequenceDiagram
  autonumber
  participant Dev as Developer
  participant GHA as GitHub Actions
  participant S3 as S3 Artifacts Bucket
  participant Inactive as Inactive EB Slot
  participant Active as Active Prod EB Slot
  participant DNS as EB Route 53 CNAMEs

  Dev->>GHA: Merge to main (or manual dispatch)
  GHA->>GHA: npm ci, lint, test, npm audit
  GHA->>GHA: Package app-<ver>-<sha>.zip + version.json
  GHA->>S3: Upload ZIP (idempotent head-object check)
  GHA->>Inactive: detect-active-env.sh (ensure Status=Ready)
  GHA->>Inactive: Create EB version + update-environment
  GHA->>Inactive: wait-for-eb-health.sh (Ready + Green)
  GHA->>Inactive: Pre-swap smoke tests (/health, /version, /api/info)
  alt Pre-swap checks fail
    GHA-->>Dev: Abort pipeline (Active Prod untouched!)
  else Pre-swap checks pass
    GHA->>DNS: swap-environment-cnames (Active <-> Inactive)
    GHA->>Active: Post-swap smoke tests on Prod CNAME
    alt Post-swap checks fail
      GHA->>DNS: Automatic rollback swap back to previous slot
      GHA-->>Dev: Pipeline failed & rolled back
    else Post-swap checks pass
      GHA-->>Dev: Promotion complete (old slot retained warm)
    end
  end
```

---

## Step-by-Step Breakdown

1. **Build, Test & Security Gate (`ci.yml` / `deploy.yml`)**:
   - Runs `npm ci`, `npm run lint`, `npm test`, and `npm audit --omit=dev --audit-level=high`.
   - Any failure aborts the workflow immediately before touching AWS.
2. **Versioned Artifact Packaging (`scripts/package-app.sh`)**:
   - Generates `application/version.json` embedding `version`, short `gitSha`, and UTC `buildTime`.
   - Zips runtime files (`src/`, `package.json`, `package-lock.json`, `Procfile`, `version.json`) into `dist/app-<version>-<sha>.zip`.
3. **Concurrency & Environment Guard (`deploy.yml` + `scripts/detect-active-env.sh`)**:
   - GitHub Actions `concurrency: { group: production-blue-green-deploy, cancel-in-progress: false }` queues overlapping runs so two deployments never race.
   - `detect-active-env.sh` queries `aws elasticbeanstalk describe-environments` to identify which environment currently owns `<app>-prod.*` (`ACTIVE_ENV`) and which owns `<app>-staging.*` (`TARGET_ENV`).
   - Aborts if any environment has `Status != Ready`, preventing simultaneous mutations on the same environment.
4. **First-Time Deployment Handling**:
   - If only one non-terminated environment exists (`ENV_COUNT == 1`), `detect-active-env.sh` sets `SWAP_REQUIRED=false` and deploys directly to that environment, running health waits and smoke tests without attempting a meaningless CNAME swap.
5. **Idempotent S3 Upload & EB Version Registration**:
   - Checks `aws s3api head-object` before `aws s3 cp` so re-running a failed step does not fail or overwrite immutable bundles.
   - Checks `describe-application-versions` before `create-application-version` so re-runs with the same `<app>-<version>-<sha>` label succeed cleanly.
6. **Deploy to Inactive Environment & Health Wait**:
   - Calls `aws elasticbeanstalk update-environment` on `TARGET_ENV` only.
   - `scripts/wait-for-eb-health.sh` polls every 15 seconds until `Status == Ready` and `Health == Green` (`Ok` or `Info`), printing EB error events immediately if `Health == Red`.
7. **Pre-Swap Smoke Tests (`scripts/smoke-test.sh`)**:
   - Hits the inactive staging URL (`http://<app>-staging.<region>.elasticbeanstalk.com`) and asserts:
     - `GET /health` -> HTTP 200 and `status == "healthy"` with matching `version`.
     - `GET /version` -> HTTP 200 matching both `version` and `gitSha`.
     - `GET /` and `GET /api/info` -> HTTP 200.
     - `GET /metrics` -> HTTP 200 (or 401 when protected without token).
8. **CNAME Swap & Post-Swap Production Verification**:
   - Executes `aws elasticbeanstalk swap-environment-cnames`.
   - Waits for both environments to return to `Ready` and runs `smoke-test.sh` against the production CNAME requiring **3 consecutive passes** (tolerating transient DNS propagation across resolvers).
   - Retains the previous production environment (now holding the staging CNAME) untouched for rapid rollback.

---

## Limitations of CNAME-Based Swapping

This architecture **does not guarantee mathematically zero downtime**:

- **DNS Propagation & Caching:** Elastic Beanstalk swaps Route 53 CNAME records (typically ~60s TTL). Clients, corporate proxies, or JVM/OS DNS caches that ignore short TTLs may continue sending requests to the old environment's ALB for seconds to minutes after the swap.
- **In-Flight Requests & Keep-Alive Connections:** Existing TCP/HTTP keep-alive connections pinned to the old ALB continue hitting the old environment until closed or drained.
- **Stateful Sessions / DB Migrations:** If v2 makes breaking database schema changes, requests hitting v1 during the DNS propagation window will fail. Always use backward-compatible schema changes.
- **True Near-Zero-Downtime Alternative:** Using a single shared ALB with weighted Target Group listener rules (e.g., AWS CodeDeploy ECS/EC2 Blue-Green or Route 53 weighted routing + CloudFront) shifts traffic at the load balancer layer without waiting for client DNS expiration, at the expense of additional custom orchestration or services.
