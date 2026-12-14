#!/usr/bin/env python3
"""
Phase 6 — Automated Blue vs Green Performance Comparison Benchmark.
Runs identical warm-up + N>=3 alternating repetitions of k6 workloads against Blue and Green,
collects k6 latency/throughput/error metrics, Prometheus runtime metrics, and optional CloudWatch
metrics, and computes Mean, Median, StdDev, Min, and Max.
"""

import argparse
import json
import os
import re
import socket
import statistics
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
APP_DIR = ROOT_DIR / "application"
CONFIG_PATH = ROOT_DIR / "testing" / "config" / "thresholds.json"
sys.path.insert(0, str(ROOT_DIR / "testing" / "performance"))
from run_k6 import run_k6_test  # noqa: E402


def resolve_run_id() -> str:
    env_id = os.environ.get("RUN_ID", "").strip()
    return env_id if env_id else "run-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def http_get_text(url: str) -> tuple[int, str]:
    with urllib.request.urlopen(url, timeout=5) as resp:
        return resp.status, resp.read().decode("utf-8", errors="replace")


def start_local_slot(slot: str, version: str, sha: str) -> tuple[subprocess.Popen, str]:
    port = free_port()
    env = os.environ.copy()
    env.update(
        {
            "PORT": str(port),
            "NODE_ENV": "production",
            "APP_VERSION": version,
            "GIT_SHA": sha,
            "ENVIRONMENT_SLOT": slot,
            "METRICS_AUTH_TOKEN": "",
        }
    )
    proc = subprocess.Popen(["node", "src/server.js"], cwd=str(APP_DIR), env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 10
    while time.time() < deadline:
        try:
            code, _ = http_get_text(f"{url}/health")
            if code == 200:
                return proc, url
        except Exception:
            pass
        time.sleep(0.15)
    proc.terminate()
    raise RuntimeError(f"Failed to start local {slot} slot")


def parse_prom_gauge(metrics_text: str, name: str) -> float | None:
    m = re.search(rf"^{re.escape(name)}(?:\{{[^}}]*\}})?\s+([\d.eE+-]+)", metrics_text, re.MULTILINE)
    return float(m.group(1)) if m else None


def collect_prometheus_snapshot(base_url: str) -> dict:
    try:
        code, body = http_get_text(f"{base_url}/metrics")
        if code != 200:
            return {"available": False}
        rss_bytes = parse_prom_gauge(body, "app_nodejs_process_resident_memory_bytes")
        cpu_secs = parse_prom_gauge(body, "app_nodejs_process_cpu_seconds_total")
        uptime = parse_prom_gauge(body, "app_uptime_seconds")
        return {
            "available": True,
            "memory_rss_mb": round(rss_bytes / (1024 * 1024), 2) if rss_bytes is not None else None,
            "cpu_seconds_total": round(cpu_secs, 4) if cpu_secs is not None else None,
            "uptime_seconds": round(uptime, 2) if uptime is not None else None,
        }
    except Exception:
        return {"available": False}


def collect_cloudwatch_metrics(env_name: str, region: str, start_time: datetime, end_time: datetime) -> dict:
    if not env_name:
        return {"available": False, "reason": "Local environment; CloudWatch not applicable"}
    try:
        queries = [
            ("cpu_utilization_pct", "AWS/ElasticBeanstalk", "CPUUtilization", "Average"),
            ("alb_target_response_time_s", "AWS/ElasticBeanstalk", "ApplicationLatencyP95", "Average"),
        ]
        results = {}
        for key, ns, metric, stat in queries:
            proc = subprocess.run(
                [
                    "aws",
                    "cloudwatch",
                    "get-metric-statistics",
                    "--namespace",
                    ns,
                    "--metric-name",
                    metric,
                    "--dimensions",
                    f"Name=EnvironmentName,Value={env_name}",
                    "--start-time",
                    start_time.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "--end-time",
                    end_time.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "--period",
                    "60",
                    "--statistics",
                    stat,
                    "--region",
                    region,
                    "--output",
                    "json",
                ],
                capture_output=True,
                text=True,
                timeout=10,
            )
            if proc.returncode == 0:
                dps = json.loads(proc.stdout).get("Datapoints", [])
                results[key] = round(dps[-1][stat], 4) if dps else None
            else:
                results[key] = None
        return {"available": True, "metrics": results}
    except Exception as exc:
        return {"available": False, "reason": str(exc)}


def aggregate_stats(values: list[float | None]) -> dict:
    clean = [float(v) for v in values if v is not None]
    if not clean:
        return {"mean": None, "median": None, "stddev": None, "min": None, "max": None, "n": 0}
    return {
        "mean": round(statistics.mean(clean), 4),
        "median": round(statistics.median(clean), 4),
        "stddev": round(statistics.stdev(clean), 4) if len(clean) > 1 else 0.0,
        "min": round(min(clean), 4),
        "max": round(max(clean), 4),
        "n": len(clean),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Blue vs Green Performance Benchmark")
    parser.add_argument("--blue-url", default=os.environ.get("BLUE_URL", ""))
    parser.add_argument("--green-url", default=os.environ.get("GREEN_URL", ""))
    parser.add_argument("--blue-eb-env", default=os.environ.get("BLUE_EB_ENV", ""))
    parser.add_argument("--green-eb-env", default=os.environ.get("GREEN_EB_ENV", ""))
    parser.add_argument("--repetitions", type=int, default=0)
    parser.add_argument("--vus", type=int, default=0)
    parser.add_argument("--duration-s", type=int, default=0)
    args = parser.parse_args()

    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))["blue_green_comparison"]
    reps = args.repetitions or int(cfg["repetitions"])
    vus = args.vus or int(cfg["vus"])
    dur_s = args.duration_s or int(cfg["duration_seconds"])
    warmup_s = int(cfg["warmup_seconds"])

    run_id = resolve_run_id()
    out_dir = ROOT_DIR / "reports" / "raw" / run_id
    out_dir.mkdir(parents=True, exist_ok=True)

    blue_proc = None
    green_proc = None
    blue_url = args.blue_url.strip().rstrip("/")
    green_url = args.green_url.strip().rstrip("/")
    env_mode = "aws-or-external" if (blue_url and green_url) else "local-controlled"

    if not blue_url or not green_url:
        pkg_ver = json.loads((APP_DIR / "package.json").read_text(encoding="utf-8")).get("version", "2.0.0")
        blue_proc, blue_url = start_local_slot("blue", "1.0.0", "blue-v1")
        green_proc, green_url = start_local_slot("green", pkg_ver, "green-v2")

    try:
        # 1. Verify health and read versions
        _, blue_h = http_get_text(f"{blue_url}/health")
        _, green_h = http_get_text(f"{green_url}/health")
        _, blue_v = http_get_text(f"{blue_url}/version")
        _, green_v = http_get_text(f"{green_url}/version")
        blue_meta = json.loads(blue_v)
        green_meta = json.loads(green_v)
        if json.loads(blue_h).get("status") != "healthy" or json.loads(green_h).get("status") != "healthy":
            raise RuntimeError("Both Blue and Green must report healthy before benchmarking")

        # 2. Controlled Warm-up + Smoke baseline
        run_k6_test("smoke", blue_url, run_id, "blue", out_dir, prefix="warmup-blue-", extra_env={"VIRTUAL_USERS": "2", "DURATION": f"{warmup_s}s"})
        run_k6_test("smoke", green_url, run_id, "green", out_dir, prefix="warmup-green-", extra_env={"VIRTUAL_USERS": "2", "DURATION": f"{warmup_s}s"})

        # 3. Alternating repetitions to reduce temporal bias
        rep_records = {"blue": [], "green": []}
        bench_start = datetime.now(timezone.utc)
        for rep in range(1, reps + 1):
            order = [("blue", blue_url), ("green", green_url)] if rep % 2 == 1 else [("green", green_url), ("blue", blue_url)]
            for slot, url in order:
                prom_before = collect_prometheus_snapshot(url)
                t0 = time.perf_counter()
                res = run_k6_test(
                    "load",
                    url,
                    run_id,
                    slot,
                    out_dir,
                    prefix=f"rep{rep}-{slot}-",
                    extra_env={"VIRTUAL_USERS": str(vus), "RAMP_UP": "2s", "DURATION": f"{dur_s}s", "RAMP_DOWN": "2s"},
                )
                elapsed = max(0.001, time.perf_counter() - t0)
                prom_after = collect_prometheus_snapshot(url)
                cpu_delta = None
                if prom_before.get("cpu_seconds_total") is not None and prom_after.get("cpu_seconds_total") is not None:
                    cpu_delta = round(((prom_after["cpu_seconds_total"] - prom_before["cpu_seconds_total"]) / elapsed) * 100.0, 2)

                entry = {
                    "repetition": rep,
                    "order_in_rep": [o[0] for o in order],
                    "status": res.get("status"),
                    "metrics": res.get("metrics", {}),
                    "memory_rss_mb": prom_after.get("memory_rss_mb"),
                    "cpu_utilization_pct": cpu_delta,
                }
                rep_records[slot].append(entry)

        bench_end = datetime.now(timezone.utc)
        region = os.environ.get("AWS_REGION", "us-east-1")
        cw_blue = collect_cloudwatch_metrics(args.blue_eb_env, region, bench_start - timedelta(minutes=2), bench_end + timedelta(minutes=1))
        cw_green = collect_cloudwatch_metrics(args.green_eb_env, region, bench_start - timedelta(minutes=2), bench_end + timedelta(minutes=1))

        metric_keys = [
            "avg_latency_ms",
            "p50_latency_ms",
            "p90_latency_ms",
            "p95_latency_ms",
            "p99_latency_ms",
            "max_latency_ms",
            "rps",
            "total_requests",
            "successful_requests",
            "failed_requests",
            "http_error_rate",
            "check_pass_rate",
        ]

        summary_stats = {}
        for slot in ("blue", "green"):
            slot_stats = {}
            for k in metric_keys:
                slot_stats[k] = aggregate_stats([r["metrics"].get(k) for r in rep_records[slot]])
            slot_stats["memory_rss_mb"] = aggregate_stats([r.get("memory_rss_mb") for r in rep_records[slot]])
            slot_stats["cpu_utilization_pct"] = aggregate_stats([r.get("cpu_utilization_pct") for r in rep_records[slot]])
            slot_stats["network_throughput_bytes"] = {"mean": None, "median": None, "stddev": None, "min": None, "max": None, "n": 0}
            slot_stats["alb_target_response_time_s"] = {"mean": None, "median": None, "stddev": None, "min": None, "max": None, "n": 0}
            summary_stats[slot] = slot_stats

        all_statuses = [r["status"] for s in ("blue", "green") for r in rep_records[s]]
        if any(s == "NOT RUN" for s in all_statuses):
            overall = "NOT RUN"
        elif all(s == "PASS" for s in all_statuses):
            overall = "PASS"
        else:
            overall = "FAIL"

        report = {
            "run_id": run_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "environment": env_mode,
            "test_type": "blue-green-comparison",
            "workload": f"{reps} alternating repetitions x {vus} VUs x {dur_s}s (+{warmup_s}s warmup)",
            "status": overall,
            "source": "k6 + Prometheus /metrics" + (" + CloudWatch" if cw_blue.get("available") else " (CloudWatch N/A locally)"),
            "blue": {"url": blue_url, "version": blue_meta.get("version"), "gitSha": blue_meta.get("gitSha"), "repetitions": rep_records["blue"], "stats": summary_stats["blue"], "cloudwatch": cw_blue},
            "green": {"url": green_url, "version": green_meta.get("version"), "gitSha": green_meta.get("gitSha"), "repetitions": rep_records["green"], "stats": summary_stats["green"], "cloudwatch": cw_green},
        }
        (out_dir / "blue-green-benchmark.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 0 if overall in ("PASS", "NOT RUN") else 1
    finally:
        if blue_proc is not None:
            blue_proc.terminate()
            blue_proc.wait(timeout=5)
        if green_proc is not None:
            green_proc.terminate()
            green_proc.wait(timeout=5)


if __name__ == "__main__":
    sys.exit(main())
