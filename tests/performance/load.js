import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/+$/, '');
if (!BASE_URL) {
  throw new Error('BASE_URL environment variable is required');
}

const TARGET_ENV = __ENV.TARGET_ENVIRONMENT || 'unknown';
const RUN_ID = __ENV.RUN_ID || 'manual-load';
const VUS = Number.parseInt(__ENV.VIRTUAL_USERS || '30', 10);
const RAMP_UP = __ENV.RAMP_UP || '10s';
const DURATION = __ENV.DURATION || '20s';
const RAMP_DOWN = __ENV.RAMP_DOWN || '10s';
const MAX_FAIL_RATE = __ENV.MAX_HTTP_FAIL_RATE || '0.01';
const MAX_P95_MS = __ENV.MAX_P95_MS || '500';
const MAX_P99_MS = __ENV.MAX_P99_MS || '1000';
const MIN_CHECK_RATE = __ENV.MIN_CHECK_RATE || '0.99';

export const checkPassRate = new Rate('k6_check_pass_rate');

export const options = {
  stages: __ENV.VIRTUAL_USERS
    ? [
        { duration: RAMP_UP, target: VUS },
        { duration: DURATION, target: VUS },
        { duration: RAMP_DOWN, target: 0 }
      ]
    : [
        { duration: '10s', target: 10 },
        { duration: '15s', target: 30 },
        { duration: '15s', target: 50 },
        { duration: '10s', target: 0 }
      ],
  tags: { run_id: RUN_ID, target_env: TARGET_ENV, test_type: 'load' },
  thresholds: {
    http_req_failed: [`rate<${MAX_FAIL_RATE}`],
    http_req_duration: [`p(95)<${MAX_P95_MS}`, `p(99)<${MAX_P99_MS}`],
    k6_check_pass_rate: [`rate>=${MIN_CHECK_RATE}`]
  }
};

export default function () {
  const r1 = http.get(`${BASE_URL}/`, { tags: { endpoint: 'home' } });
  checkPassRate.add(check(r1, { 'GET / 200': (r) => r.status === 200 }));

  const r2 = http.get(`${BASE_URL}/api/products`, { tags: { endpoint: 'products' } });
  checkPassRate.add(check(r2, { 'GET /api/products 200': (r) => r.status === 200 }));

  const r3 = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'health' } });
  checkPassRate.add(check(r3, { 'GET /health 200': (r) => r.status === 200 }));

  const r4 = http.get(`${BASE_URL}/version`, { tags: { endpoint: 'version' } });
  checkPassRate.add(check(r4, { 'GET /version 200': (r) => r.status === 200 }));

  sleep(0.2);
}

export function handleSummary(data) {
  const out = {};
  if (__ENV.SUMMARY_OUT) {
    out[__ENV.SUMMARY_OUT] = JSON.stringify(
      {
        run_id: RUN_ID,
        target_environment: TARGET_ENV,
        test_type: 'load',
        vus: VUS,
        duration: DURATION,
        metrics: data.metrics
      },
      null,
      2
    );
  }
  return out;
}
