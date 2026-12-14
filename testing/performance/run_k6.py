#!/usr/bin/env python3
"""
Grafana k6 Performance Test Runner.
Executes k6 tests via native `k6` CLI or `docker run grafana/k6`,
saves immutable raw NDJSON & summary JSON under reports/raw/<RUN_ID>/,
and returns normalized metrics separating HTTP failures from k6 check failures.
"""

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
APP_DIR = ROOT_DIR / "application"
PERF_DIR = ROOT_DIR / "tests" / "performance"


def resolve_run_id() -> str:
    env_id = os.environ.get("RUN_ID", "").strip()
    return env_id if env_id else "run-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def detect_k6_runner() -> str | None:
    if shutil.which("k6"):
        return "native"
    if shutil.which("docker"):
        probe = subprocess.run(["docker", "info"], capture_output=True, text=True)
        if probe.returncode == 0:
            return "docker"
    return None


def start_ephemeral_app(slot: str, version: str) -> tuple[subprocess.Popen, str]:
    port = free_port()
    env = os.environ.copy()
    env.update(
        {
            "PORT": str(port),
            "NODE_ENV": "production",
            "APP_VERSION": version,
            "GIT_SHA": os.environ.get("GIT_SHA", "perf-local"),
            "ENVIRONMENT_SLOT": slot,
            "METRICS_AUTH_TOKEN": "",
        }
    )
    proc = subprocess.Popen(["node", "src/server.js"], cwd=str(APP_DIR), env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 10
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/health", timeout=2) as r:
                if r.status == 200:
                    return proc, url
        except Exception:
            pass
        time.sleep(0.15)
    proc.terminate()
    raise RuntimeError("Failed to start local app server for k6")


def extract_summary_metrics(summary_data: dict) -> dict:
    metrics = summary_data.get("metrics", {})
    dur = metrics.get("http_req_duration", {}).get("values", {})
    reqs = metrics.get("http_reqs", {}).get("values", {})
    fails = metrics.get("http_req_failed", {}).get("values", {})
    checks = metrics.get("k6_check_pass_rate", {}).get("values", {}) or metrics.get("checks", {}).get("values", {})

    total_reqs = int(reqs.get("count", 0))
    fail_rate = float(fails.get("rate", 0.0))
    failed_reqs = int(fails.get("passes", 0))
    passed_reqs = max(0, total_reqs - failed_reqs)

    return {
        "total_requests": total_reqs,
        "successful_requests": passed_reqs,
        "failed_requests": failed_reqs,
        "rps": round(float(reqs.get("rate", 0.0)), 2),
        "http_error_rate": round(fail_rate, 6),
        "check_pass_rate": round(float(checks.get("rate", 1.0)), 6),
        "avg_latency_ms": round(float(dur.get("avg", 0.0)), 2),
        "min_latency_ms": round(float(dur.get("min", 0.0)), 2),
        "p50_latency_ms": round(float(dur.get("med", 0.0)), 2),
        "p90_latency_ms": round(float(dur.get("p(90)", 0.0)), 2),
        "p95_latency_ms": round(float(dur.get("p(95)", 0.0)), 2),
        "p99_latency_ms": round(float(dur.get("p(99)", dur.get("max", 0.0))), 2),
        "max_latency_ms": round(float(dur.get("max", 0.0)), 2),
    }


def run_k6_test(
    script_name: str,
    base_url: str,
    run_id: str,
    target_env: str,
    out_dir: Path,
    prefix: str = "",
    extra_env: dict[str, str] | None = None,
) -> dict:
    script_path = PERF_DIR / f"{script_name}.js"
    if not script_path.exists():
        raise FileNotFoundError(f"k6 script not found: {script_path}")

    tag = f"{prefix}{script_name}" if prefix else script_name
    raw_json_path = out_dir / f"k6-{tag}-raw.json"
    summary_json_path = out_dir / f"k6-{tag}-summary.json"

    runner = detect_k6_runner()
    if runner is None:
        return {
            "run_id": run_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "environment": target_env,
            "test_type": script_name,
            "status": "NOT RUN",
            "reason": "Neither native k6 CLI nor running Docker daemon is available.",
        }

    env_vars = {
        "BASE_URL": base_url,
        "TARGET_ENVIRONMENT": target_env,
        "RUN_ID": run_id,
        **(extra_env or {}),
    }

    if runner == "native":
        env = os.environ.copy()
        env.update(env_vars)
        env["SUMMARY_OUT"] = str(summary_json_path)
        cmd = ["k6", "run", "--out", f"json={raw_json_path}", str(script_path)]
        proc = subprocess.run(cmd, cwd=str(ROOT_DIR), env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    else:
        docker_url = base_url.replace("127.0.0.1", "host.docker.internal").replace("localhost", "host.docker.internal")
        env_vars["BASE_URL"] = docker_url
        env_vars["SUMMARY_OUT"] = f"/reports/{summary_json_path.name}"
        cmd = [
            "docker",
            "run",
            "--rm",
            "--add-host=host.docker.internal:host-gateway",
            "-v",
            f"{PERF_DIR}:/scripts:ro",
            "-v",
            f"{out_dir}:/reports",
        ]
        for k, v in env_vars.items():
            cmd.extend(["-e", f"{k}={v}"])
        cmd.extend(["grafana/k6:latest", "run", "--out", f"json=/reports/{raw_json_path.name}", f"/scripts/{script_name}.js"])
        proc = subprocess.run(cmd, cwd=str(ROOT_DIR), capture_output=True, text=True, encoding="utf-8", errors="replace")

    if not summary_json_path.exists():
        return {
            "run_id": run_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "environment": target_env,
            "test_type": script_name,
            "status": "FAIL" if proc.returncode != 0 else "INCONCLUSIVE",
            "exit_code": proc.returncode,
            "stderr": proc.stderr[-1500:],
            "stdout": proc.stdout[-1500:],
        }

    summary_data = json.loads(summary_json_path.read_text(encoding="utf-8"))
    normalized = extract_summary_metrics(summary_data)

    return {
        "run_id": run_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "environment": target_env,
        "target_url": base_url,
        "test_type": script_name,
        "runner": runner,
        "status": "PASS" if proc.returncode == 0 else "FAIL",
        "exit_code": proc.returncode,
        "raw_json": str(raw_json_path.relative_to(ROOT_DIR)),
        "summary_json": str(summary_json_path.relative_to(ROOT_DIR)),
        "metrics": normalized,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Execute Grafana k6 performance test")
    parser.add_argument("--test", required=True, choices=["smoke", "load", "stress", "spike", "soak", "deployment-continuity"])
    parser.add_argument("--base-url", default=os.environ.get("BASE_URL", ""))
    parser.add_argument("--target-env", default=os.environ.get("TARGET_ENVIRONMENT", "local-ephemeral"))
    parser.add_argument("--vus", default=os.environ.get("VIRTUAL_USERS", ""))
    parser.add_argument("--duration", default=os.environ.get("DURATION", ""))
    args = parser.parse_args()

    run_id = resolve_run_id()
    out_dir = ROOT_DIR / "reports" / "raw" / run_id
    out_dir.mkdir(parents=True, exist_ok=True)

    proc = None
    base_url = args.base_url.strip().rstrip("/")
    if not base_url:
        pkg = json.loads((APP_DIR / "package.json").read_text(encoding="utf-8"))
        proc, base_url = start_ephemeral_app("green", pkg.get("version", "2.0.0"))

    extra = {}
    if args.vus:
        extra["VIRTUAL_USERS"] = args.vus
    if args.duration:
        extra["DURATION"] = args.duration

    try:
        result = run_k6_test(args.test, base_url, run_id, args.target_env, out_dir, extra_env=extra)
    finally:
        if proc is not None:
            proc.terminate()
            proc.wait(timeout=5)

    (out_dir / f"perf-{args.test}-result.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))
    return 0 if result["status"] in ("PASS", "NOT RUN") else 1


if __name__ == "__main__":
    sys.exit(main())
