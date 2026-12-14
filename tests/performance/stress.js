import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/+$/, '');
if (!BASE_URL) {
  throw new Error('BASE_URL environment variable is required');
}

const TARGET_ENV = __ENV.TARGET_ENVIRONMENT || 'unknown';
const RUN_ID = __ENV.RUN_ID || 'manual-stress';
const MAX_VUS = Number.parseInt(__ENV.VIRTUAL_USERS || '150', 10);
const RAMP_UP = __ENV.RAMP_UP || '15s';
const DURATION = __ENV.DURATION || '20s';
const RAMP_DOWN = __ENV.RAMP_DOWN || '10s';
const MAX_FAIL_RATE = __ENV.MAX_HTTP_FAIL_RATE || '0.05';
const MAX_P95_MS = __ENV.MAX_P95_MS || '1200';
const MAX_P99_MS = __ENV.MAX_P99_MS || '2500';
const ABORT_FAIL_RATE = __ENV.ABORT_FAIL_RATE || '0.25';

export const checkPassRate = new Rate('k6_check_pass_rate');

export const options = {
  stages: [
    { duration: RAMP_UP, target: Math.max(10, Math.round(MAX_VUS * 0.25)) },
    { duration: RAMP_UP, target: Math.max(20, Math.round(MAX_VUS * 0.6)) },
    { duration: DURATION, target: MAX_VUS },
    { duration: RAMP_DOWN, target: 0 }
  ],
  tags: { run_id: RUN_ID, target_env: TARGET_ENV, test_type: 'stress' },
  thresholds: {
    http_req_failed: [
      { threshold: `rate<${ABORT_FAIL_RATE}`, abortOnFail: true, delayAbortEval: '10s' },
      `rate<${MAX_FAIL_RATE}`
    ],
    http_req_duration: [`p(95)<${MAX_P95_MS}`, `p(99)<${MAX_P99_MS}`],
    k6_check_pass_rate: ['rate>=0.95']
  }
};

export default function () {
  const res = http.batch([
    ['GET', `${BASE_URL}/api/products`, null, { tags: { endpoint: 'products' } }],
    ['GET', `${BASE_URL}/health`, null, { tags: { endpoint: 'health' } }]
  ]);
  checkPassRate.add(check(res[0], { 'products 200': (r) => r.status === 200 }));
  checkPassRate.add(check(res[1], { 'health 200': (r) => r.status === 200 }));
  sleep(0.1);
}

export function handleSummary(data) {
  const out = {};
  if (__ENV.SUMMARY_OUT) {
    out[__ENV.SUMMARY_OUT] = JSON.stringify(
      {
        run_id: RUN_ID,
        target_environment: TARGET_ENV,
        test_type: 'stress',
        max_vus: MAX_VUS,
        duration: DURATION,
        metrics: data.metrics
      },
      null,
      2
    );
  }
  return out;
}
