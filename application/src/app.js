const crypto = require('crypto');
const express = require('express');
const os = require('os');
const { getConfig } = require('./config');
const { createMetricsRegistry } = require('./metrics');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getSlotTheme(environmentSlot) {
  const normalized = String(environmentSlot || '').toLowerCase();
  if (normalized === 'green') {
    return {
      label: 'GREEN ENVIRONMENT',
      gradient: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
      accent: '#11998e'
    };
  }
  if (normalized === 'blue') {
    return {
      label: 'BLUE ENVIRONMENT',
      gradient: 'linear-gradient(135deg, #1e3c72 0%, #2a5298 100%)',
      accent: '#1e3c72'
    };
  }
  return {
    label: `${normalized.toUpperCase() || 'LOCAL'} ENVIRONMENT`,
    gradient: 'linear-gradient(135deg, #283048 0%, #859398 100%)',
    accent: '#283048'
  };
}

function isAuthorizedForMetrics(req, expectedToken) {
  if (!expectedToken) {
    return true;
  }
  const authHeader = req.get('authorization') || '';
  const prefix = 'Bearer ';
  if (!authHeader.startsWith(prefix)) {
    return false;
  }
  const provided = authHeader.slice(prefix.length);
  const expectedBuf = Buffer.from(expectedToken, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function createApp(overrides = {}) {
  const config = { ...getConfig(), ...overrides };
  const metrics = createMetricsRegistry(config);
  const app = express();
  const state = {
    isDraining: false,
    startedAt: new Date().toISOString()
  };

  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // Structured request logging + Prometheus instrumentation
  app.use((req, res, next) => {
    const startNs = process.hrtime.bigint();

    res.on('finish', () => {
      const durationSec = Number(process.hrtime.bigint() - startNs) / 1e9;
      // Avoid unbounded Prometheus label cardinality on 404 paths
      const route = req.route ? req.route.path : 'unmatched';
      const labels = {
        method: req.method,
        route,
        status_code: String(res.statusCode)
      };

      metrics.httpRequestsTotal.inc(labels);
      metrics.httpRequestDurationSeconds.observe(labels, durationSec);
      if (res.statusCode >= 400) {
        metrics.httpErrorsTotal.inc(labels);
      }

      if (process.env.NODE_ENV !== 'test') {
        console.log(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
            durationMs: Number((durationSec * 1000).toFixed(2)),
            version: config.appVersion,
            slot: config.environmentSlot
          })
        );
      }
    });

    next();
  });

  app.get('/health', (req, res) => {
    const healthy = !state.isDraining;
    metrics.appHealthStatus.set(healthy ? 1 : 0);

    const payload = {
      status: healthy ? 'healthy' : 'draining',
      version: config.appVersion,
      gitSha: config.gitSha,
      environment: config.environmentSlot,
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      checks: {
        process: 'up',
        acceptingTraffic: healthy
      },
      timestamp: new Date().toISOString()
    };

    res.status(healthy ? 200 : 503).json(payload);
  });

  app.get('/version', (req, res) => {
    res.status(200).json({
      version: config.appVersion,
      gitSha: config.gitSha,
      buildTime: config.buildTime,
      environment: config.environmentSlot,
      nodeVersion: process.version,
      startedAt: state.startedAt
    });
  });

  app.get('/metrics', async (req, res) => {
    if (!isAuthorizedForMetrics(req, config.metricsAuthToken)) {
      res.status(401).json({ error: 'Unauthorized metrics access' });
      return;
    }

    metrics.appUptimeSeconds.set(process.uptime());
    metrics.appHealthStatus.set(state.isDraining ? 0 : 1);

    res.set('Content-Type', metrics.register.contentType);
    res.status(200).send(await metrics.register.metrics());
  });

  app.get('/api/info', (req, res) => {
    res.status(200).json({
      version: config.appVersion,
      gitSha: config.gitSha,
      buildTime: config.buildTime,
      environment: config.environmentSlot,
      role: config.deploymentRole,
      status: state.isDraining ? 'draining' : 'running',
      timestamp: new Date().toISOString(),
      hostname: os.hostname(),
      platform: process.platform,
      nodeVersion: process.version,
      features: [
        'Automated Blue-Green CNAME Swap',
        'Prometheus /metrics Instrumentation',
        'Graceful ALB Connection Draining',
        'Health & Version Verification Endpoints'
      ]
    });
  });

  app.get('/api/features', (req, res) => {
    res.status(200).json({
      version: config.appVersion,
      environment: config.environmentSlot,
      features: [
        {
          name: 'Zero-Interruption Release Pipeline',
          description: 'Deploys to inactive EB slot and validates health before CNAME swap',
          enabled: true
        },
        {
          name: 'Prometheus Observability',
          description: 'Exposes HTTP counters, latency histograms, uptime, and health gauges',
          enabled: true
        },
        {
          name: 'Refreshed Status UI',
          description: 'Displays active slot, release version, build SHA, and endpoint links',
          enabled: config.enableNewUi
        }
      ]
    });
  });

  app.get('/', (req, res) => {
    const theme = getSlotTheme(config.environmentSlot);
    const safeVersion = escapeHtml(config.appVersion);
    const safeSha = escapeHtml(config.gitSha);
    const safeBuildTime = escapeHtml(config.buildTime);
    const safeHost = escapeHtml(os.hostname());
    const safeSlotLabel = escapeHtml(theme.label);

    res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Version ${safeVersion} - ${safeSlotLabel}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      margin: 0;
      padding: 24px;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      background: ${theme.gradient};
    }
    .container {
      text-align: center;
      background: #ffffff;
      padding: 48px 56px;
      border-radius: 20px;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.25);
      max-width: 640px;
      width: 100%;
    }
    h1 { color: ${theme.accent}; font-size: 2rem; margin: 0 0 12px; }
    .version { color: ${theme.accent}; font-size: 2.5rem; font-weight: 700; margin: 12px 0; }
    .environment {
      background: ${theme.accent};
      color: #ffffff;
      padding: 10px 24px;
      border-radius: 999px;
      display: inline-block;
      font-weight: 600;
      letter-spacing: 0.04em;
      margin: 12px 0 20px;
    }
    .meta {
      text-align: left;
      background: #f7f9fc;
      border-radius: 12px;
      padding: 18px 22px;
      color: #334155;
      line-height: 1.7;
      font-size: 0.95rem;
    }
    .links {
      margin-top: 22px;
      display: flex;
      justify-content: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .links a {
      text-decoration: none;
      color: ${theme.accent};
      border: 1px solid ${theme.accent};
      padding: 6px 14px;
      border-radius: 8px;
      font-size: 0.9rem;
      font-weight: 500;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>Blue-Green Production Web App</h1>
    <div class="version">v${safeVersion}</div>
    <div class="environment">${safeSlotLabel}</div>
    <div class="meta">
      <div><strong>Build SHA:</strong> <code>${safeSha}</code></div>
      <div><strong>Build Time:</strong> ${safeBuildTime}</div>
      <div><strong>Instance Hostname:</strong> <code>${safeHost}</code></div>
      <div><strong>Server Time:</strong> ${new Date().toISOString()}</div>
      <div><strong>Uptime:</strong> ${Number(process.uptime().toFixed(1))}s</div>
    </div>
    <div class="links">
      <a href="/health">/health</a>
      <a href="/version">/version</a>
      <a href="/api/info">/api/info</a>
      <a href="/api/features">/api/features</a>
    </div>
  </div>
</body>
</html>`);
  });

  app.use((req, res) => {
    res.status(404).json({
      error: 'Not Found',
      path: req.originalUrl,
      version: config.appVersion
    });
  });

  return { app, config, state, metrics };
}

module.exports = { createApp };
