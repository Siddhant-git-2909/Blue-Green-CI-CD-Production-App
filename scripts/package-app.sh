#!/usr/bin/env bash
set -euo pipefail

# Packages the Node.js application into a deterministic, versioned ZIP archive
# for AWS Elastic Beanstalk (excludes node_modules, tests, and local secrets).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
APP_DIR="${ROOT_DIR}/application"
DIST_DIR="${ROOT_DIR}/dist"

APP_VERSION="${1:-$(node -p "require('${APP_DIR}/package.json').version")}"
GIT_SHA="${2:-$(git -C "${ROOT_DIR}" rev-parse --short HEAD 2>/dev/null || echo "local")}"
BUILD_TIME="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
ARCHIVE_NAME="app-${APP_VERSION}-${GIT_SHA}.zip"

mkdir -p "${DIST_DIR}"

cat > "${APP_DIR}/version.json" <<EOF
{
  "version": "${APP_VERSION}",
  "gitSha": "${GIT_SHA}",
  "buildTime": "${BUILD_TIME}"
}
EOF

rm -f "${DIST_DIR}/${ARCHIVE_NAME}"

(
  cd "${APP_DIR}"
  zip -r -q "${DIST_DIR}/${ARCHIVE_NAME}" \
    src \
    package.json \
    package-lock.json \
    Procfile \
    version.json
)

echo "${DIST_DIR}/${ARCHIVE_NAME}"
