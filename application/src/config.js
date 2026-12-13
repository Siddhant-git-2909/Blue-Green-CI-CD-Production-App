const fs = require('fs');
const path = require('path');

function loadBuildMetadata() {
  const versionFile = path.join(__dirname, '..', 'version.json');
  if (fs.existsSync(versionFile)) {
    try {
      return JSON.parse(fs.readFileSync(versionFile, 'utf8'));
    } catch {
      return {};
    }
  }
  return {};
}

function getConfig() {
  const buildMeta = loadBuildMetadata();
  const pkg = require('../package.json');

  return {
    port: Number.parseInt(process.env.PORT || '8080', 10),
    nodeEnv: process.env.NODE_ENV || 'production',
    appVersion: process.env.APP_VERSION || buildMeta.version || pkg.version || '1.0.0',
    gitSha: process.env.GIT_SHA || buildMeta.gitSha || 'local',
    buildTime: process.env.BUILD_TIME || buildMeta.buildTime || 'unknown',
    environmentSlot: process.env.ENVIRONMENT_SLOT || process.env.ENVIRONMENT || 'local',
    deploymentRole: process.env.DEPLOYMENT_ROLE || 'standalone',
    metricsAuthToken: process.env.METRICS_AUTH_TOKEN || '',
    enableNewUi: (process.env.ENABLE_NEW_UI || 'true').toLowerCase() === 'true'
  };
}

module.exports = { getConfig };
