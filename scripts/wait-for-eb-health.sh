#!/usr/bin/env bash
set -euo pipefail

# Waits for an Elastic Beanstalk environment to reach Status=Ready and Health=Green.
# Usage: wait-for-eb-health.sh <environment-name> <aws-region> [timeout-seconds]

ENV_NAME="${1:?Environment name is required}"
AWS_REGION="${2:?AWS region is required}"
TIMEOUT_SECONDS="${3:-600}"
POLL_INTERVAL=15

ELAPSED=0
echo "[INFO] Waiting up to ${TIMEOUT_SECONDS}s for '${ENV_NAME}' to become Ready & Green..."

while [ "${ELAPSED}" -lt "${TIMEOUT_SECONDS}" ]; do
  ENV_INFO=$(aws elasticbeanstalk describe-environments \
    --environment-names "${ENV_NAME}" \
    --region "${AWS_REGION}" \
    --query 'Environments[0].{Status:Status,Health:Health,HealthStatus:HealthStatus,VersionLabel:VersionLabel}' \
    --output json)

  STATUS=$(echo "${ENV_INFO}" | jq -r '.Status // "Unknown"')
  HEALTH=$(echo "${ENV_INFO}" | jq -r '.Health // "Unknown"')
  HEALTH_STATUS=$(echo "${ENV_INFO}" | jq -r '.HealthStatus // "Unknown"')
  VERSION_LABEL=$(echo "${ENV_INFO}" | jq -r '.VersionLabel // "Unknown"')

  echo "[INFO] [${ELAPSED}s] env=${ENV_NAME} status=${STATUS} health=${HEALTH} healthStatus=${HEALTH_STATUS} version=${VERSION_LABEL}"

  if [ "${STATUS}" = "Ready" ] && [ "${HEALTH}" = "Green" ] && { [ "${HEALTH_STATUS}" = "Ok" ] || [ "${HEALTH_STATUS}" = "Info" ]; }; then
    echo "[SUCCESS] Environment '${ENV_NAME}' is Ready and Healthy."
    exit 0
  fi

  if [ "${STATUS}" = "Ready" ] && [ "${HEALTH}" = "Red" ]; then
    echo "::error::Environment '${ENV_NAME}' reached Ready state with Red health (${HEALTH_STATUS})." >&2
    aws elasticbeanstalk describe-events \
      --environment-name "${ENV_NAME}" \
      --region "${AWS_REGION}" \
      --max-items 10 \
      --query 'Events[].{Time:EventDate,Severity:Severity,Message:Message}' \
      --output table >&2 || true
    exit 1
  fi

  sleep "${POLL_INTERVAL}"
  ELAPSED=$((ELAPSED + POLL_INTERVAL))
done

echo "::error::Timed out after ${TIMEOUT_SECONDS}s waiting for '${ENV_NAME}' to become healthy." >&2
exit 1
