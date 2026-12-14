import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/+$/, '');
if (!BASE_URL) {
  throw new Error('BASE_URL environment variable is required (e.g. -e BASE_URL=http://127.0.0.1:8080)');
}

const TARGET_ENV = __ENV.TARGET_ENVIRONMENT || 'unknown';
const RUN_ID = __ENV.RUN_ID || 'manual-smoke';
const VUS = Number.parseInt(__ENV.VIRTUAL_USERS || '3', 10);
const DURATION = __ENV.DURATION || '15s';
const MAX_FAIL_RATE = __ENV.MAX_HTTP_FAIL_RATE || '0.005';
const MAX_P95_MS = __ENV.MAX_P95_MS || '300';
const MAX_P99_MS = __ENV.MAX_P99_MS || '600';
const MIN_CHECK_RATE = __ENV.MIN_CHECK_RATE || '0.995';

export const checkPassRate = new Rate('k6_check_pass_rate');
export const healthLatency = new Trend('endpoint_health_duration_ms', true);

export const options = {
  vus: VUS,
  duration: DURATION,
  tags: { run_id: RUN_ID, target_env: TARGET_ENV, test_type: 'smoke' },
  thresholds: {
    http_req_failed: [`rate<${MAX_FAIL_RATE}`],
    http_req_duration: [`p(95)<${MAX_P95_MS}`, `p(99)<${MAX_P99_MS}`],
    k6_check_pass_rate: [`rate>=${MIN_CHECK_RATE}`]
  }
};

export default function () {
  const resHome = http.get(`${BASE_URL}/`, { tags: { endpoint: 'home' } });
  checkPassRate.add(
    check(resHome, {
      'GET / status is 200': (r) => r.status === 200,
      'GET / renders CloudKart HTML': (r) => r.body && r.body.includes('CloudKart')
    })
  );

  const resHealth = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'health' } });
  healthLatency.add(resHealth.timings.duration);
  checkPassRate.add(
    check(resHealth, {
      'GET /health status is 200': (r) => r.status === 200,
      'GET /health reports healthy': (r) => {
        try {
          return JSON.parse(r.body).status === 'healthy';
        } catch {
          return false;
        }
      }
    })
  );

  const resVersion = http.get(`${BASE_URL}/version`, { tags: { endpoint: 'version' } });
  checkPassRate.add(
    check(resVersion, {
      'GET /version status is 200': (r) => r.status === 200,
      'GET /version returns version': (r) => {
        try {
          return Boolean(JSON.parse(r.body).version);
        } catch {
          return false;
        }
      }
    })
  );

  const headers = __ENV.METRICS_AUTH_TOKEN ? { Authorization: `Bearer ${__ENV.METRICS_AUTH_TOKEN}` } : {};
  const resMetrics = http.get(`${BASE_URL}/metrics`, { headers, tags: { endpoint: 'metrics' } });
  checkPassRate.add(
    check(resMetrics, {
      'GET /metrics status is 200': (r) => r.status === 200,
      'GET /metrics exposes http_requests_total': (r) => r.body && r.body.includes('http_requests_total')
    })
  );

  sleep(0.5);
}

export function handleSummary(data) {
  const out = {};
  if (__ENV.SUMMARY_OUT) {
    out[__ENV.SUMMARY_OUT] = JSON.stringify(
      {
        run_id: RUN_ID,
        target_environment: TARGET_ENV,
        test_type: 'smoke',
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
