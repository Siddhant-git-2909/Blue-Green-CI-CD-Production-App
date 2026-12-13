#!/usr/bin/env bash
set -euo pipefail

# Detects which Elastic Beanstalk environment currently holds the production CNAME
# vs the inactive/staging CNAME, and validates no concurrent deployment is running.
#
# Required env vars:
#   APP_NAME   - Elastic Beanstalk application name (e.g., bluegreen-prod-app)
#   AWS_REGION - AWS region (e.g., us-east-1)

: "${APP_NAME:?APP_NAME is required}"
: "${AWS_REGION:?AWS_REGION is required}"

PROD_PREFIX="${APP_NAME}-prod."
STAGING_PREFIX="${APP_NAME}-staging."

ENV_JSON=$(aws elasticbeanstalk describe-environments \
  --application-name "${APP_NAME}" \
  --region "${AWS_REGION}" \
  --include-deleted false \
  --query 'Environments[?Status!=`Terminated` && Status!=`Terminating`]' \
  --output json)

ENV_COUNT=$(echo "${ENV_JSON}" | jq 'length')

if [ "${ENV_COUNT}" -eq 0 ]; then
  echo "::error::No active Elastic Beanstalk environments found for application '${APP_NAME}'. Run Terraform first." >&2
  exit 1
fi

ACTIVE_ENV=$(echo "${ENV_JSON}" | jq -r --arg p "${PROD_PREFIX}" '.[] | select((.CNAME // "") | startswith($p)) | .EnvironmentName' | head -n 1)
PROD_CNAME=$(echo "${ENV_JSON}" | jq -r --arg p "${PROD_PREFIX}" '.[] | select((.CNAME // "") | startswith($p)) | .CNAME' | head -n 1)
INACTIVE_ENV=$(echo "${ENV_JSON}" | jq -r --arg s "${STAGING_PREFIX}" '.[] | select((.CNAME // "") | startswith($s)) | .EnvironmentName' | head -n 1)
STAGING_CNAME=$(echo "${ENV_JSON}" | jq -r --arg s "${STAGING_PREFIX}" '.[] | select((.CNAME // "") | startswith($s)) | .CNAME' | head -n 1)

if [ "${ENV_COUNT}" -eq 1 ]; then
  # First-time deployment scenario: only one environment provisioned so far
  ONLY_ENV=$(echo "${ENV_JSON}" | jq -r '.[0].EnvironmentName')
  ONLY_CNAME=$(echo "${ENV_JSON}" | jq -r '.[0].CNAME')
  TARGET_ENV="${ONLY_ENV}"
  TARGET_CNAME="${ONLY_CNAME}"
  PROD_CNAME="${ONLY_CNAME}"
  ACTIVE_ENV=""
  SWAP_REQUIRED="false"
  echo "[INFO] Single environment detected (${ONLY_ENV}); treating as first-time direct deployment." >&2
else
  if [ -z "${ACTIVE_ENV}" ] || [ -z "${INACTIVE_ENV}" ]; then
    echo "::error::Expected one '${PROD_PREFIX}*' and one '${STAGING_PREFIX}*' environment, found:" >&2
    echo "${ENV_JSON}" | jq -r '.[] | "  - \(.EnvironmentName): CNAME=\(.CNAME) Status=\(.Status)"' >&2
    exit 1
  fi
  TARGET_ENV="${INACTIVE_ENV}"
  TARGET_CNAME="${STAGING_CNAME}"
  SWAP_REQUIRED="true"
fi

# Prevent deploying if target (or active) environment is currently mid-operation
BUSY_ENVS=$(echo "${ENV_JSON}" | jq -r '.[] | select(.Status != "Ready") | "\(.EnvironmentName) (\(.Status))"')
if [ -n "${BUSY_ENVS}" ]; then
  echo "::error::Environment operation already in progress: ${BUSY_ENVS}. Aborting to avoid concurrent mutation." >&2
  exit 1
fi

echo "ACTIVE_ENV='${ACTIVE_ENV}'"
echo "TARGET_ENV='${TARGET_ENV}'"
echo "PROD_CNAME='${PROD_CNAME}'"
echo "TARGET_CNAME='${TARGET_CNAME}'"
echo "SWAP_REQUIRED='${SWAP_REQUIRED}'"

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  {
    echo "active_env=${ACTIVE_ENV}"
    echo "target_env=${TARGET_ENV}"
    echo "prod_cname=${PROD_CNAME}"
    echo "target_cname=${TARGET_CNAME}"
    echo "swap_required=${SWAP_REQUIRED}"
  } >> "${GITHUB_OUTPUT}"
fi
