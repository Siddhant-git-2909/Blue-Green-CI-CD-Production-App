const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { getConfig } = require('../src/config');
const { createMetricsRegistry } = require('../src/metrics');
const { getCatalog, isModernExperience, renderHomePage } = require('../src/views');
const { createApp } = require('../src/app');

describe('Unit Tests — Config, Metrics, Views & Validation', () => {
  it('loads default config and respects environment variable overrides', () => {
    const prevPort = process.env.PORT;
    const prevSlot = process.env.ENVIRONMENT_SLOT;
    const prevUi = process.env.ENABLE_NEW_UI;
    try {
      process.env.PORT = '9099';
      process.env.ENVIRONMENT_SLOT = 'green';
      process.env.ENABLE_NEW_UI = 'false';

      const cfg = getConfig();
      assert.equal(cfg.port, 9099);
      assert.equal(cfg.environmentSlot, 'green');
      assert.equal(cfg.enableNewUi, false);
    } finally {
      if (prevPort === undefined) delete process.env.PORT;
      else process.env.PORT = prevPort;
      if (prevSlot === undefined) delete process.env.ENVIRONMENT_SLOT;
      else process.env.ENVIRONMENT_SLOT = prevSlot;
      if (prevUi === undefined) delete process.env.ENABLE_NEW_UI;
      else process.env.ENABLE_NEW_UI = prevUi;
    }
  });

  it('handles corrupt version.json gracefully without crashing', () => {
    const versionFile = path.join(__dirname, '..', 'version.json');
    const hadOriginal = fs.existsSync(versionFile);
    const originalContent = hadOriginal ? fs.readFileSync(versionFile, 'utf8') : null;
    try {
      fs.writeFileSync(versionFile, '{not-valid-json', 'utf8');
      const cfg = getConfig();
      assert.ok(cfg.appVersion);
    } finally {
      if (hadOriginal) {
        fs.writeFileSync(versionFile, originalContent, 'utf8');
      } else if (fs.existsSync(versionFile)) {
        fs.unlinkSync(versionFile);
      }
    }
  });

  it('determines modern vs legacy UI accurately from slot and semantic version', () => {
    assert.equal(isModernExperience({ appVersion: '1.0.0', environmentSlot: 'blue', enableNewUi: true }), false);
    assert.equal(isModernExperience({ appVersion: '1.0.0', environmentSlot: 'green', enableNewUi: true }), true);
    assert.equal(isModernExperience({ appVersion: '2.0.0', environmentSlot: 'blue', enableNewUi: true }), true);
    assert.equal(isModernExperience({ appVersion: '2.0.0', environmentSlot: 'blue', enableNewUi: false }), false);
  });

  it('escapes HTML special characters in rendered home pages to prevent XSS', () => {
    const html = renderHomePage({
      appVersion: '1.0.0<script>alert(1)</script>',
      gitSha: 'abc"123',
      buildTime: '2026-12-14',
      environmentSlot: 'blue'
    });
    assert.equal(html.includes('<script>alert(1)</script>'), false);
    assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
    assert.equal(html.includes('abc&quot;123'), true);
  });

  it('returns differentiated catalogs for legacy vs modern editions', () => {
    const legacy = getCatalog(false);
    const modern = getCatalog(true);
    assert.equal(legacy.length, 4);
    assert.equal(modern.length, 6);
    assert.equal('description' in legacy[0], false);
    assert.equal('description' in modern[0], true);
  });

  it('initializes Prometheus registry with all required metric families', async () => {
    const registry = createMetricsRegistry({
      appVersion: '2.1.0',
      environmentSlot: 'green',
      gitSha: 'deadbeef'
    });
    const output = await registry.register.metrics();
    assert.match(output, /http_requests_total/);
    assert.match(output, /http_errors_total/);
    assert.match(output, /http_request_duration_seconds/);
    assert.match(output, /app_uptime_seconds/);
    assert.match(output, /app_health_status 1/);
    assert.match(output, /app_info\{version="2\.1\.0",environment="green",git_sha="deadbeef"\} 1/);
  });

  it('rejects invalid checkout requests with 400 and handles invalid auth token lengths safely', async () => {
    const { app } = createApp({
      appVersion: '2.0.0',
      environmentSlot: 'green',
      metricsAuthToken: 'long-secret-token'
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const badCheckout = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ id: 'invalid-id', qty: -1 }] })
      });
      assert.equal(badCheckout.status, 400);

      const badAuthPrefix = await fetch(`${baseUrl}/metrics`, {
        headers: { Authorization: 'Basic abc' }
      });
      assert.equal(badAuthPrefix.status, 401);

      const badAuthLen = await fetch(`${baseUrl}/metrics`, {
        headers: { Authorization: 'Bearer short' }
      });
      assert.equal(badAuthLen.status, 401);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
