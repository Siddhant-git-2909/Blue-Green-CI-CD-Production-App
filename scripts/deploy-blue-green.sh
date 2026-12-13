#!/usr/bin/env bash
set -euo pipefail

# End-to-end idempotent Blue-Green deployment orchestrator for AWS Elastic Beanstalk.
# Supports first-time deploy, inactive-slot deployment, pre-swap smoke tests,
# CNAME swap, post-swap verification, and automatic rollback on failure.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

: "${APP_NAME:?APP_NAME is required}"
: "${AWS_REGION:?AWS_REGION is required}"
: "${ARTIFACTS_BUCKET:?ARTIFACTS_BUCKET is required}"
: "${ARTIFACT_PATH:?ARTIFACT_PATH is required}"
: "${APP_VERSION:?APP_VERSION is required}"
: "${GIT_SHA:?GIT_SHA is required}"

if [ ! -f "${ARTIFACT_PATH}" ]; then
  echo "::error::Artifact file not found at ${ARTIFACT_PATH}" >&2
  exit 1
fi

ARTIFACT_FILENAME="$(basename "${ARTIFACT_PATH}")"
S3_KEY="releases/${ARTIFACT_FILENAME}"
VERSION_LABEL="${APP_NAME}-${APP_VERSION}-${GIT_SHA}"
# EB VersionLabel max length is 100 chars
VERSION_LABEL="${VERSION_LABEL:0:100}"

echo "=== 1. Detecting Active vs Inactive Environment ==="
eval "$("${SCRIPT_DIR}/detect-active-env.sh")"

echo "=== 2. Uploading Versioned Artifact to S3 (Idempotent) ==="
if aws s3api head-object --bucket "${ARTIFACTS_BUCKET}" --key "${S3_KEY}" --region "${AWS_REGION}" >/dev/null 2>&1; then
  echo "[INFO] Artifact s3://${ARTIFACTS_BUCKET}/${S3_KEY} already exists; reusing existing object."
else
  aws s3 cp "${ARTIFACT_PATH}" "s3://${ARTIFACTS_BUCKET}/${S3_KEY}" \
    --region "${AWS_REGION}" \
    --sse AES256 \
    --metadata "version=${APP_VERSION},git_sha=${GIT_SHA}"
fi

echo "=== 3. Registering Elastic Beanstalk Application Version (Idempotent) ==="
EXISTING_VER=$(aws elasticbeanstalk describe-application-versions \
  --application-name "${APP_NAME}" \
  --version-labels "${VERSION_LABEL}" \
  --region "${AWS_REGION}" \
  --query 'ApplicationVersions[0].VersionLabel' \
  --output text 2>/dev/null || echo "None")

if [ "${EXISTING_VER}" = "${VERSION_LABEL}" ]; then
  echo "[INFO] Application version '${VERSION_LABEL}' already exists; skipping creation."
else
  aws elasticbeanstalk create-application-version \
    --application-name "${APP_NAME}" \
    --version-label "${VERSION_LABEL}" \
    --description "Release ${APP_VERSION} (${GIT_SHA})" \
    --source-bundle "S3Bucket=${ARTIFACTS_BUCKET},S3Key=${S3_KEY}" \
    --region "${AWS_REGION}" >/dev/null
fi

echo "=== 4. Deploying '${VERSION_LABEL}' to Inactive Environment '${TARGET_ENV}' ==="
aws elasticbeanstalk update-environment \
  --application-name "${APP_NAME}" \
  --environment-name "${TARGET_ENV}" \
  --version-label "${VERSION_LABEL}" \
  --region "${AWS_REGION}" >/dev/null

echo "=== 5. Waiting for '${TARGET_ENV}' Health ==="
"${SCRIPT_DIR}/wait-for-eb-health.sh" "${TARGET_ENV}" "${AWS_REGION}" 600

echo "=== 6. Running Pre-Swap Smoke Tests on Staging URL (http://${TARGET_CNAME}) ==="
"${SCRIPT_DIR}/smoke-test.sh" "http://${TARGET_CNAME}" "${APP_VERSION}" "${GIT_SHA}" 2 12

if [ "${SWAP_REQUIRED}" != "true" ]; then
  echo "[SUCCESS] First-time deployment to '${TARGET_ENV}' validated. No CNAME swap needed."
  exit 0
fi

# Capture previous production version so rollback verification can confirm restoration
PREV_PROD_VERSION=$(curl -fsS --max-time 10 "http://${PROD_CNAME}/version" | jq -r '.version // ""' || echo "")
PREV_PROD_SHA=$(curl -fsS --max-time 10 "http://${PROD_CNAME}/version" | jq -r '.gitSha // ""' || echo "")

echo "=== 7. Swapping CNAMEs (${ACTIVE_ENV} <-> ${TARGET_ENV}) ==="
aws elasticbeanstalk swap-environment-cnames \
  --source-environment-name "${ACTIVE_ENV}" \
  --destination-environment-name "${TARGET_ENV}" \
  --region "${AWS_REGION}"

"${SCRIPT_DIR}/wait-for-eb-health.sh" "${TARGET_ENV}" "${AWS_REGION}" 300
"${SCRIPT_DIR}/wait-for-eb-health.sh" "${ACTIVE_ENV}" "${AWS_REGION}" 300

echo "=== 8. Verifying Live Production URL (http://${PROD_CNAME}) ==="
# Allow up to 24 x 10s = 240s for DNS propagation & require 3 consecutive passes
if ! "${SCRIPT_DIR}/smoke-test.sh" "http://${PROD_CNAME}" "${APP_VERSION}" "${GIT_SHA}" 3 24; then
  echo "::error::Post-swap verification failed! Initiating AUTOMATIC ROLLBACK..." >&2
  aws elasticbeanstalk swap-environment-cnames \
    --source-environment-name "${TARGET_ENV}" \
    --destination-environment-name "${ACTIVE_ENV}" \
    --region "${AWS_REGION}"

  "${SCRIPT_DIR}/wait-for-eb-health.sh" "${ACTIVE_ENV}" "${AWS_REGION}" 300 || true
  if [ -n "${PREV_PROD_VERSION}" ] && [ -n "${PREV_PROD_SHA}" ]; then
    "${SCRIPT_DIR}/smoke-test.sh" "http://${PROD_CNAME}" "${PREV_PROD_VERSION}" "${PREV_PROD_SHA}" 2 18 || true
  fi
  echo "::error::Deployment rolled back to previous production environment '${ACTIVE_ENV}'." >&2
  exit 1
fi

echo "[SUCCESS] Blue-Green promotion complete! Production (${PROD_CNAME}) now runs ${APP_VERSION} (${GIT_SHA}) on ${TARGET_ENV}."
echo "[INFO] Previous production environment '${ACTIVE_ENV}' is retained on ${TARGET_CNAME} for instant rollback."
