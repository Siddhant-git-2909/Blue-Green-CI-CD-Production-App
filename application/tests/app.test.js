const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

async function startTestServer(overrides = {}) {
  const instance = createApp({
    appVersion: '2.4.0-test',
    gitSha: 'abc1234',
    buildTime: '2026-12-14T00:00:00Z',
    environmentSlot: 'green',
    ...overrides
  });

  await new Promise((resolve) => {
    instance.server = instance.app.listen(0, '127.0.0.1', resolve);
  });

  const address = instance.server.address();
  instance.baseUrl = `http://127.0.0.1:${address.port}`;
  return instance;
}

describe('Blue-Green Production Web App', () => {
  let ctx;

  beforeEach(async () => {
    ctx = await startTestServer();
  });

  afterEach(async () => {
    if (ctx && ctx.server) {
      await new Promise((resolve) => ctx.server.close(resolve));
    }
  });

  it('serves home page with version and environment badge', async () => {
    const res = await fetch(`${ctx.baseUrl}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /v2\.4\.0-test/);
    assert.match(html, /GREEN ENVIRONMENT/);
    assert.match(html, /abc1234/);
    assert.match(html, /CloudKart Pro/);
  });

  it('serves legacy classic edition UI on v1 blue slot with fewer features', async () => {
    await new Promise((resolve) => ctx.server.close(resolve));
    ctx = await startTestServer({ appVersion: '1.0.0', environmentSlot: 'blue' });

    const homeRes = await fetch(`${ctx.baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const html = await homeRes.text();
    assert.match(html, /CloudKart Store \(Classic v1\.0\.0\)/);
    assert.match(html, /BLUE ENVIRONMENT/);

    const featuresRes = await fetch(`${ctx.baseUrl}/api/features`);
    const featuresBody = await featuresRes.json();
    assert.equal(featuresBody.edition, 'legacy');
    assert.equal(featuresBody.features.length, 2);

    const prodRes = await fetch(`${ctx.baseUrl}/api/products`);
    const prodBody = await prodRes.json();
    assert.equal(prodBody.count, 4);
  });

  it('exposes expanded catalog and checkout on modern green edition', async () => {
    const prodRes = await fetch(`${ctx.baseUrl}/api/products`);
    assert.equal(prodRes.status, 200);
    const prodBody = await prodRes.json();
    assert.equal(prodBody.edition, 'next-gen');
    assert.equal(prodBody.count, 6);

    const checkoutRes = await fetch(`${ctx.baseUrl}/api/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ id: 'ck-102', qty: 2 }] })
    });
    assert.equal(checkoutRes.status, 201);
    const order = await checkoutRes.json();
    assert.equal(order.status, 'confirmed');
    assert.equal(order.totalItems, 2);
    assert.equal(order.totalAmount, 9998);
  });

  it('returns healthy status from /health', async () => {
    const res = await fetch(`${ctx.baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'healthy');
    assert.equal(body.version, '2.4.0-test');
    assert.equal(body.environment, 'green');
    assert.equal(body.checks.acceptingTraffic, true);
  });

  it('returns 503 draining when server enters graceful shutdown', async () => {
    ctx.state.isDraining = true;
    const res = await fetch(`${ctx.baseUrl}/health`);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.status, 'draining');
    assert.equal(body.checks.acceptingTraffic, false);
  });

  it('exposes release metadata at /version', async () => {
    const res = await fetch(`${ctx.baseUrl}/version`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.version, '2.4.0-test');
    assert.equal(body.gitSha, 'abc1234');
    assert.equal(body.environment, 'green');
  });

  it('exposes /api/info and /api/features endpoints', async () => {
    const infoRes = await fetch(`${ctx.baseUrl}/api/info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.version, '2.4.0-test');

    const featuresRes = await fetch(`${ctx.baseUrl}/api/features`);
    assert.equal(featuresRes.status, 200);
    const features = await featuresRes.json();
    assert.equal(Array.isArray(features.features), true);
    assert.ok(features.features.length > 0);
  });

  it('exposes Prometheus metrics at /metrics', async () => {
    await fetch(`${ctx.baseUrl}/health`);
    const res = await fetch(`${ctx.baseUrl}/metrics`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /http_requests_total/);
    assert.match(text, /http_request_duration_seconds/);
    assert.match(text, /app_health_status 1/);
    assert.match(text, /app_uptime_seconds/);
    assert.match(text, /app_info\{version="2\.4\.0-test",environment="green",git_sha="abc1234"\} 1/);
  });

  it('protects /metrics when METRICS_AUTH_TOKEN is configured', async () => {
    await new Promise((resolve) => ctx.server.close(resolve));
    ctx = await startTestServer({ metricsAuthToken: 'super-secret-token' });

    const unauthorized = await fetch(`${ctx.baseUrl}/metrics`);
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${ctx.baseUrl}/metrics`, {
      headers: { Authorization: 'Bearer super-secret-token' }
    });
    assert.equal(authorized.status, 200);
  });

  it('returns 404 JSON for unknown routes', async () => {
    const res = await fetch(`${ctx.baseUrl}/does-not-exist`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, 'Not Found');
  });
});
