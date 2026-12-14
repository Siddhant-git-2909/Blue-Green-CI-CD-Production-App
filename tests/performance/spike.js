import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/+$/, '');
if (!BASE_URL) {
  throw new Error('BASE_URL environment variable is required');
}

const TARGET_ENV = __ENV.TARGET_ENVIRONMENT || 'unknown';
const RUN_ID = __ENV.RUN_ID || 'manual-spike';
const SPIKE_VUS = Number.parseInt(__ENV.VIRTUAL_USERS || '120', 10);
const BASELINE_VUS = Number.parseInt(__ENV.BASELINE_VUS || '5', 10);
const RAMP_UP = __ENV.RAMP_UP || '5s';
const DURATION = __ENV.DURATION || '15s';
const RAMP_DOWN = __ENV.RAMP_DOWN || '10s';

export const checkPassRate = new Rate('k6_check_pass_rate');

export const options = {
  stages: [
    { duration: '10s', target: BASELINE_VUS },
    { duration: RAMP_UP, target: SPIKE_VUS },
    { duration: DURATION, target: SPIKE_VUS },
    { duration: RAMP_DOWN, target: BASELINE_VUS },
    { duration: '5s', target: 0 }
  ],
  tags: { run_id: RUN_ID, target_env: TARGET_ENV, test_type: 'spike' },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<1500', 'p(99)<3000'],
    k6_check_pass_rate: ['rate>=0.95']
  }
};

export default function () {
  const res = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'health' } });
  checkPassRate.add(check(res, { 'health 200 during spike': (r) => r.status === 200 }));

  const resApi = http.get(`${BASE_URL}/api/info`, { tags: { endpoint: 'info' } });
  checkPassRate.add(check(resApi, { 'info 200 during spike': (r) => r.status === 200 }));
  sleep(0.1);
}

export function handleSummary(data) {
  const out = {};
  if (__ENV.SUMMARY_OUT) {
    out[__ENV.SUMMARY_OUT] = JSON.stringify(
      {
        run_id: RUN_ID,
        target_environment: TARGET_ENV,
        test_type: 'spike',
        spike_vus: SPIKE_VUS,
        baseline_vus: BASELINE_VUS,
        metrics: data.metrics
      },
      null,
      2
    );
  }
  return out;
}
