import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/+$/, '');
if (!BASE_URL) {
  throw new Error('BASE_URL environment variable is required');
}

const TARGET_ENV = __ENV.TARGET_ENVIRONMENT || 'unknown';
const RUN_ID = __ENV.RUN_ID || 'manual-soak';
const VUS = Number.parseInt(__ENV.VIRTUAL_USERS || '20', 10);
const RAMP_UP = __ENV.RAMP_UP || '30s';
const DURATION = __ENV.DURATION || '10m';
const RAMP_DOWN = __ENV.RAMP_DOWN || '30s';

export const checkPassRate = new Rate('k6_check_pass_rate');

export const options = {
  stages: [
    { duration: RAMP_UP, target: VUS },
    { duration: DURATION, target: VUS },
    { duration: RAMP_DOWN, target: 0 }
  ],
  tags: { run_id: RUN_ID, target_env: TARGET_ENV, test_type: 'soak' },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<600', 'p(99)<1200'],
    k6_check_pass_rate: ['rate>=0.99']
  }
};

export default function () {
  const res = http.get(`${BASE_URL}/api/products`, { tags: { endpoint: 'products' } });
  checkPassRate.add(check(res, { 'products 200': (r) => r.status === 200 }));

  const resHealth = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'health' } });
  checkPassRate.add(check(resHealth, { 'health 200': (r) => r.status === 200 }));
  sleep(0.5);
}

export function handleSummary(data) {
  const out = {};
  if (__ENV.SUMMARY_OUT) {
    out[__ENV.SUMMARY_OUT] = JSON.stringify(
      {
        run_id: RUN_ID,
        target_environment: TARGET_ENV,
        test_type: 'soak',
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
