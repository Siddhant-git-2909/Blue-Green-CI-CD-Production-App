const client = require('prom-client');

function createMetricsRegistry(config) {
  const register = new client.Registry();

  client.collectDefaultMetrics({
    register,
    prefix: 'app_nodejs_'
  });

  const httpRequestsTotal = new client.Counter({
    name: 'http_requests_total',
    help: 'Total number of HTTP requests handled by the application',
    labelNames: ['method', 'route', 'status_code', 'slot'],
    registers: [register]
  });

  const httpErrorsTotal = new client.Counter({
    name: 'http_errors_total',
    help: 'Total number of HTTP 4xx and 5xx error responses',
    labelNames: ['method', 'route', 'status_code', 'slot'],
    registers: [register]
  });

  const httpRequestDurationSeconds = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duration of HTTP requests in seconds',
    labelNames: ['method', 'route', 'status_code', 'slot'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register]
  });

  const appInfo = new client.Gauge({
    name: 'app_info',
    help: 'Static build and slot metadata for the running application instance',
    labelNames: ['version', 'environment', 'git_sha'],
    registers: [register]
  });
  appInfo.set(
    {
      version: config.appVersion,
      environment: config.environmentSlot,
      git_sha: config.gitSha
    },
    1
  );

  const appUptimeSeconds = new client.Gauge({
    name: 'app_uptime_seconds',
    help: 'Application process uptime in seconds',
    registers: [register]
  });

  const appHealthStatus = new client.Gauge({
    name: 'app_health_status',
    help: 'Current health status of the application (1 = healthy, 0 = unhealthy/draining)',
    registers: [register]
  });
  appHealthStatus.set(1);

  return {
    register,
    httpRequestsTotal,
    httpErrorsTotal,
    httpRequestDurationSeconds,
    appUptimeSeconds,
    appHealthStatus
  };
}

module.exports = { createMetricsRegistry };
