const crypto = require('crypto');
const express = require('express');
const os = require('os');
const { getConfig } = require('./config');
const { createMetricsRegistry } = require('./metrics');
const { getCatalog, isModernExperience, renderHomePage } = require('./views');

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
  app.use(express.json());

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
        status_code: String(res.statusCode),
        slot: config.environmentSlot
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
    const modern = isModernExperience(config);
    const features = modern
      ? [
          {
            name: 'Zero-Interruption Release Pipeline',
            description: 'Deploys to inactive EB slot and validates health before CNAME swap',
            enabled: true
          },
          {
            name: 'Interactive Live API Inspector',
            description: 'Real-time JSON response & latency probe built into the dashboard UI',
            enabled: true
          },
          {
            name: 'Prometheus Observability',
            description: 'Exposes HTTP counters, latency histograms, uptime, and health gauges',
            enabled: true
          },
          {
            name: 'Graceful ALB Connection Draining',
            description: 'Returns 503 on SIGTERM so active requests drain cleanly',
            enabled: true
          },
          {
            name: 'Passwordless GitHub OIDC Auth',
            description: 'Short-lived STS role assumption with zero static AWS keys',
            enabled: true
          },
          {
            name: 'Instant Auto-Rollback Protection',
            description: 'Retains previous environment warm and auto-reverts failed swaps',
            enabled: true
          }
        ]
      : [
          {
            name: 'Core Web Server',
            description: 'Classic baseline HTTP portal',
            enabled: true
          },
          {
            name: 'Basic Health & Version Endpoints',
            description: 'Minimal /health and /version metadata endpoints',
            enabled: true
          }
        ];

    res.status(200).json({
      version: config.appVersion,
      environment: config.environmentSlot,
      edition: modern ? 'next-gen' : 'legacy',
      features
    });
  });

  app.get('/api/products', (req, res) => {
    const modern = isModernExperience(config);
    const products = getCatalog(modern);
    res.status(200).json({
      version: config.appVersion,
      environment: config.environmentSlot,
      edition: modern ? 'next-gen' : 'legacy',
      count: products.length,
      products
    });
  });

  app.post('/api/checkout', (req, res) => {
    const modern = isModernExperience(config);
    const catalog = getCatalog(modern);
    const catalogMap = new Map(catalog.map((p) => [p.id, p]));
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    let totalAmount = 0;
    let totalItems = 0;
    for (const item of items) {
      const product = catalogMap.get(item?.id);
      const qty = Number.isInteger(item?.qty) && item.qty > 0 ? item.qty : 0;
      if (product && qty > 0) {
        totalAmount += product.price * qty;
        totalItems += qty;
      }
    }

    if (totalItems === 0) {
      res.status(400).json({ error: 'Cart must contain valid catalog items' });
      return;
    }

    res.status(201).json({
      orderId: `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      status: 'confirmed',
      totalItems,
      totalAmount,
      servedBy: config.environmentSlot,
      version: config.appVersion
    });
  });

  app.get('/', (req, res) => {
    res.status(200).send(renderHomePage(config));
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
