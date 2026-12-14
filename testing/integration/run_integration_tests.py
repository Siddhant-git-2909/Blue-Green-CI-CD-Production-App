#!/usr/bin/env python3
"""
API & Integration Test Runner.
Tests /, /health, /version, /metrics, /api/*, error handling, response latency,
real Prometheus metric increments, and optional live Prometheus/Docker endpoints.
"""

import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
APP_DIR = ROOT_DIR / "application"


def resolve_run_id() -> str:
    env_id = os.environ.get("RUN_ID", "").strip()
    return env_id if env_id else "run-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def http_call(url: str, method: str = "GET", body: dict | None = None, headers: dict | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req_headers = dict(headers or {})
    if data is not None:
        req_headers.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    start = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, dict(resp.headers), raw, round((time.perf_counter() - start) * 1000.0, 2)
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        return exc.code, dict(exc.headers), raw, round((time.perf_counter() - start) * 1000.0, 2)


def sum_metric(metrics_text: str, metric_name: str, extra_filter: str = "") -> float:
    total = 0.0
    pattern = re.compile(rf"^{re.escape(metric_name)}(?:\{{([^}}]*)\}})?\s+([\d.eE+-]+)", re.MULTILINE)
    for match in pattern.finditer(metrics_text):
        labels = match.group(1) or ""
        if extra_filter and extra_filter not in labels:
            continue
        total += float(match.group(2))
    return total


def wait_until_ready(base_url: str, timeout_s: float = 10.0) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            code, _, _, _ = http_call(f"{base_url}/health")
            if code == 200:
                return True
        except Exception:
            pass
        time.sleep(0.2)
    return False


def run_suite_against(base_url: str, expected_slot: str, expected_version: str) -> list[dict]:
    results = []

    def record(name: str, passed: bool, latency_ms: float, detail: str):
        results.append(
            {
                "name": name,
                "status": "PASS" if passed else "FAIL",
                "latency_ms": latency_ms,
                "detail": detail,
            }
        )

    # 1. GET /
    code, _, body, ms = http_call(f"{base_url}/")
    ok = code == 200 and expected_version in body and expected_slot.upper() in body
    record("GET / returns 200 HTML with version & slot", ok, ms, f"status={code}")

    # 2. GET /health
    code, _, body, ms = http_call(f"{base_url}/health")
    health = json.loads(body)
    ok = (
        code == 200
        and health.get("status") == "healthy"
        and health.get("version") == expected_version
        and health.get("checks", {}).get("acceptingTraffic") is True
    )
    record("GET /health returns 200 healthy JSON", ok, ms, f"status={code}, body_status={health.get('status')}")

    # 3. GET /version
    code, _, body, ms = http_call(f"{base_url}/version")
    ver = json.loads(body)
    ok = code == 200 and ver.get("version") == expected_version and bool(ver.get("gitSha")) and bool(ver.get("nodeVersion"))
    record("GET /version returns metadata JSON", ok, ms, f"status={code}, version={ver.get('version')}")

    # 4. GET /metrics before traffic
    code, headers, metrics_before, ms = http_call(f"{base_url}/metrics")
    ok = (
        code == 200
        and "http_requests_total" in metrics_before
        and "http_request_duration_seconds_bucket" in metrics_before
        and "app_health_status" in metrics_before
    )
    record("GET /metrics returns Prometheus exposition output", ok, ms, f"status={code}, content_type={headers.get('Content-Type')}")

    req_before = sum_metric(metrics_before, "http_requests_total")
    err_before = sum_metric(metrics_before, "http_errors_total")
    bucket_before = sum_metric(metrics_before, "http_request_duration_seconds_count")

    # 5. GET /api/info, /api/features, /api/products
    c1, _, b1, m1 = http_call(f"{base_url}/api/info")
    c2, _, b2, m2 = http_call(f"{base_url}/api/features")
    c3, _, b3, m3 = http_call(f"{base_url}/api/products")
    ok = c1 == 200 and c2 == 200 and c3 == 200 and len(json.loads(b3).get("products", [])) >= 4
    record("GET /api/info, /api/features, /api/products", ok, round(m1 + m2 + m3, 2), f"codes=({c1},{c2},{c3})")

    # 6. POST /api/checkout valid vs invalid
    c_ok, _, b_ok, m_ok = http_call(f"{base_url}/api/checkout", method="POST", body={"items": [{"id": "ck-101", "qty": 1}]})
    c_bad, _, _, m_bad = http_call(f"{base_url}/api/checkout", method="POST", body={"items": []})
    ok = c_ok == 201 and "orderId" in json.loads(b_ok) and c_bad == 400
    record("POST /api/checkout handles valid (201) & invalid (400)", ok, round(m_ok + m_bad, 2), f"codes=({c_ok},{c_bad})")

    # 7. GET 404 handling
    c_404, _, b_404, m_404 = http_call(f"{base_url}/non-existent-endpoint-test")
    ok = c_404 == 404 and json.loads(b_404).get("error") == "Not Found"
    record("Unknown route returns 404 JSON", ok, m_404, f"status={c_404}")

    # 8. Verify Prometheus counters & histogram buckets actually incremented
    _, _, metrics_after, m_after = http_call(f"{base_url}/metrics")
    req_after = sum_metric(metrics_after, "http_requests_total")
    err_after = sum_metric(metrics_after, "http_errors_total")
    bucket_after = sum_metric(metrics_after, "http_request_duration_seconds_count")
    ok = (req_after - req_before) >= 6 and (err_after - err_before) >= 2 and (bucket_after - bucket_before) >= 6
    record(
        "Prometheus counters & histogram buckets increment on real requests/errors",
        ok,
        m_after,
        f"delta_requests={req_after - req_before}, delta_errors={err_after - err_before}, delta_hist={bucket_after - bucket_before}",
    )

    return results


def check_prometheus_scrape(prom_url: str) -> dict:
    try:
        code, _, raw, ms = http_call(f"{prom_url}/api/v1/targets")
        if code != 200:
            return {"status": "NOT RUN", "reason": f"Prometheus returned HTTP {code}"}
        targets = json.loads(raw).get("data", {}).get("activeTargets", [])
        app_targets = [t for t in targets if t.get("labels", {}).get("job") in ("bluegreen-web-app", "aws-elastic-beanstalk")]
        up_targets = [t for t in app_targets if t.get("health") == "up"]
        q_code, _, q_raw, _ = http_call(f"{prom_url}/api/v1/query?query=http_requests_total")
        series_count = len(json.loads(q_raw).get("data", {}).get("result", [])) if q_code == 200 else 0
        return {
            "status": "PASS" if len(up_targets) > 0 and series_count > 0 else "FAIL",
            "latency_ms": ms,
            "active_app_targets": len(app_targets),
            "healthy_app_targets": len(up_targets),
            "http_requests_total_series": series_count,
            "targets": [
                {
                    "job": t.get("labels", {}).get("job"),
                    "scrapeUrl": t.get("scrapeUrl"),
                    "health": t.get("health"),
                }
                for t in app_targets
            ],
        }
    except Exception as exc:
        return {"status": "NOT RUN", "reason": f"Prometheus unreachable at {prom_url}: {exc}"}


def main() -> int:
    run_id = resolve_run_id()
    out_dir = ROOT_DIR / "reports" / "raw" / run_id
    out_dir.mkdir(parents=True, exist_ok=True)

    pkg = json.loads((APP_DIR / "package.json").read_text(encoding="utf-8"))
    pkg_version = pkg.get("version", "2.0.0")
    external_url = os.environ.get("BASE_URL", "").strip().rstrip("/")
    prom_url = os.environ.get("PROMETHEUS_URL", "http://127.0.0.1:9090").strip().rstrip("/")

    server_proc = None
    target_url = external_url
    slot = os.environ.get("ENVIRONMENT_SLOT", "green")
    version = os.environ.get("APP_VERSION", pkg_version)

    if not target_url:
        port = find_free_port()
        target_url = f"http://127.0.0.1:{port}"
        env = os.environ.copy()
        env["PORT"] = str(port)
        env["NODE_ENV"] = "test"
        env["APP_VERSION"] = version
        env["GIT_SHA"] = env.get("GIT_SHA", "integration-test")
        env["ENVIRONMENT_SLOT"] = slot
        env["METRICS_AUTH_TOKEN"] = ""
        server_proc = subprocess.Popen(
            ["node", "src/server.js"],
            cwd=str(APP_DIR),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        if not wait_until_ready(target_url, 10.0):
            server_proc.terminate()
            raise RuntimeError("Local test server failed to start within 10s")

    t0 = time.perf_counter()
    try:
        checks = run_suite_against(target_url, slot, version)
    finally:
        if server_proc is not None:
            server_proc.terminate()
            try:
                server_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server_proc.kill()

    # Optionally also test live Docker container if reachable on :8080 and external_url wasn't already :8080
    docker_app_check = None
    if not external_url:
        try:
            c_code, _, c_body, c_ms = http_call("http://127.0.0.1:8080/health")
            if c_code == 200:
                c_json = json.loads(c_body)
                docker_checks = run_suite_against("http://127.0.0.1:8080", c_json.get("environment", "blue"), c_json.get("version", pkg_version))
                docker_app_check = {
                    "url": "http://127.0.0.1:8080",
                    "status": "PASS" if all(x["status"] == "PASS" for x in docker_checks) else "FAIL",
                    "checks": docker_checks,
                    "health_latency_ms": c_ms,
                }
        except Exception as exc:
            docker_app_check = {"url": "http://127.0.0.1:8080", "status": "NOT RUN", "reason": str(exc)}

    prom_check = check_prometheus_scrape(prom_url)
    passed = sum(1 for c in checks if c["status"] == "PASS")
    failed = sum(1 for c in checks if c["status"] == "FAIL")
    overall = "PASS" if failed == 0 else "FAIL"

    report = {
        "run_id": run_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "environment": "docker-or-external" if external_url else "local-ephemeral-node",
        "target_url": target_url,
        "application_version": version,
        "test_type": "integration",
        "workload": "HTTP endpoint & Prometheus increment verification",
        "duration_seconds": round(time.perf_counter() - t0, 3),
        "status": overall,
        "source": "testing/integration/run_integration_tests.py",
        "summary": {
            "total": len(checks),
            "passed": passed,
            "failed": failed,
        },
        "checks": checks,
        "docker_container_integration": docker_app_check,
        "prometheus_scrape_validation": prom_check,
    }

    (out_dir / "integration-tests.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if overall == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
