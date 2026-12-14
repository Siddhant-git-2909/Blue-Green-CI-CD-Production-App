import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/+$/, '');
if (!BASE_URL) {
  throw new Error('BASE_URL environment variable is required');
}

const TARGET_ENV = __ENV.TARGET_ENVIRONMENT || 'production';
const RUN_ID = __ENV.RUN_ID || 'manual-continuity';
const VUS = Number.parseInt(__ENV.VIRTUAL_USERS || '10', 10);
const DURATION = __ENV.DURATION || '30s';

export const checkPassRate = new Rate('k6_check_pass_rate');
export const versionResponses = new Counter('observed_version_responses');

export const options = {
  vus: VUS,
  duration: DURATION,
  tags: { run_id: RUN_ID, target_env: TARGET_ENV, test_type: 'deployment-continuity' },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'p(99)<1000'],
    k6_check_pass_rate: ['rate>=0.99']
  }
};

export default function () {
  const res = http.get(`${BASE_URL}/version`, { tags: { endpoint: 'version' } });
  let ver = 'unknown';
  try {
    ver = JSON.parse(res.body).version || 'unknown';
  } catch {
    ver = 'parse_error';
  }
  versionResponses.add(1, { served_version: ver });
  checkPassRate.add(check(res, { 'continuity /version 200': (r) => r.status === 200 }));

  const resHealth = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'health' } });
  checkPassRate.add(check(resHealth, { 'continuity /health 200': (r) => r.status === 200 }));

  sleep(0.15);
}

export function handleSummary(data) {
  const out = {};
  if (__ENV.SUMMARY_OUT) {
    out[__ENV.SUMMARY_OUT] = JSON.stringify(
      {
        run_id: RUN_ID,
        target_environment: TARGET_ENV,
        test_type: 'deployment-continuity',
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
