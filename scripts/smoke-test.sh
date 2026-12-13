#!/usr/bin/env bash
set -euo pipefail

# Executes HTTP smoke tests against an Elastic Beanstalk endpoint.
# Usage: smoke-test.sh <base-url> <expected-version> <expected-sha> [required-consecutive-passes] [max-attempts]

BASE_URL="${1:?Base URL (e.g. http://app.elasticbeanstalk.com) is required}"
EXPECTED_VERSION="${2:?Expected version is required}"
EXPECTED_SHA="${3:?Expected git SHA is required}"
REQUIRED_PASSES="${4:-2}"
MAX_ATTEMPTS="${5:-18}"
SLEEP_SECONDS=10

consecutive_passes=0
attempt=1

run_single_check() {
  local health_json version_json root_code info_code metrics_code

  health_json=$(curl -fsS --max-time 10 "${BASE_URL}/health")
  echo "${health_json}" | jq -e --arg v "${EXPECTED_VERSION}" '.status == "healthy" and .version == $v' >/dev/null

  version_json=$(curl -fsS --max-time 10 "${BASE_URL}/version")
  echo "${version_json}" | jq -e --arg v "${EXPECTED_VERSION}" --arg s "${EXPECTED_SHA}" '.version == $v and .gitSha == $s' >/dev/null

  root_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "${BASE_URL}/")
  [ "${root_code}" = "200" ]

  info_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "${BASE_URL}/api/info")
  [ "${info_code}" = "200" ]

  if [ -n "${METRICS_AUTH_TOKEN:-}" ]; then
    metrics_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 -H "Authorization: Bearer ${METRICS_AUTH_TOKEN}" "${BASE_URL}/metrics")
    [ "${metrics_code}" = "200" ]
  else
    metrics_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "${BASE_URL}/metrics")
    [ "${metrics_code}" = "200" ] || [ "${metrics_code}" = "401" ]
  fi
}

echo "[INFO] Running smoke tests against ${BASE_URL} (expecting version=${EXPECTED_VERSION}, sha=${EXPECTED_SHA})..."

while [ "${attempt}" -le "${MAX_ATTEMPTS}" ]; do
  if run_single_check; then
    consecutive_passes=$((consecutive_passes + 1))
    echo "[INFO] Attempt ${attempt}/${MAX_ATTEMPTS}: PASS (${consecutive_passes}/${REQUIRED_PASSES} consecutive)"
    if [ "${consecutive_passes}" -ge "${REQUIRED_PASSES}" ]; then
      echo "[SUCCESS] Smoke tests verified ${BASE_URL} serving version ${EXPECTED_VERSION}."
      exit 0
    fi
  else
    consecutive_passes=0
    echo "[WARN] Attempt ${attempt}/${MAX_ATTEMPTS}: check failed or DNS still propagating; retrying in ${SLEEP_SECONDS}s..."
  fi

  attempt=$((attempt + 1))
  sleep "${SLEEP_SECONDS}"
done

echo "::error::Smoke tests failed for ${BASE_URL} after ${MAX_ATTEMPTS} attempts." >&2
exit 1
