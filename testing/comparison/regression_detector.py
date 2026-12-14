#!/usr/bin/env python3
"""
Phase 12 — Automated Performance & Reliability Regression Detection Engine.
Keeps absolute SLO checks separate from relative baseline comparisons.
Never classifies a missing metric or insufficient sample size as PASS.
"""

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
CONFIG_PATH = ROOT_DIR / "testing" / "config" / "thresholds.json"
RAW_ROOT = ROOT_DIR / "reports" / "raw"


def find_runs() -> list[Path]:
    if not RAW_ROOT.exists():
        return []
    dirs = [d for d in RAW_ROOT.iterdir() if d.is_dir() and d.name.startswith("run-")]
    return sorted(dirs, key=lambda p: p.name)


def load_json(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def pct_change(new_val: float | None, base_val: float | None) -> float | None:
    if new_val is None or base_val is None or base_val == 0:
        return None
    return round(((new_val - base_val) / base_val) * 100.0, 2)


def evaluate_slo(perf_metrics: dict | None, slo: dict) -> dict:
    if not perf_metrics:
        return {"status": "INCONCLUSIVE", "reason": "Performance metrics missing", "checks": []}

    checks = []
    checks_config = [
        ("http_error_rate", perf_metrics.get("http_error_rate"), "<=", slo["http_req_failed_rate_max"]),
        ("p95_latency_ms", perf_metrics.get("p95_latency_ms"), "<=", slo["http_req_duration_p95_ms_max"]),
        ("p99_latency_ms", perf_metrics.get("p99_latency_ms"), "<=", slo["http_req_duration_p99_ms_max"]),
        ("check_pass_rate", perf_metrics.get("check_pass_rate"), ">=", slo["check_pass_rate_min"]),
    ]
    statuses = []
    for name, val, op, limit in checks_config:
        if val is None:
            st = "INCONCLUSIVE"
        elif op == "<=":
            st = "PASS" if val <= limit else "FAIL"
        else:
            st = "PASS" if val >= limit else "FAIL"
        statuses.append(st)
        checks.append({"metric": name, "observed": val, "operator": op, "threshold": limit, "status": st})

    overall = "FAIL" if "FAIL" in statuses else ("INCONCLUSIVE" if "INCONCLUSIVE" in statuses else "PASS")
    return {"status": overall, "checks": checks}


def compare_two_profiles(candidate: dict, baseline: dict, reg_cfg: dict, min_reps: int) -> dict:
    cand_stats = candidate.get("stats", {})
    base_stats = baseline.get("stats", {})
    cand_n = cand_stats.get("p95_latency_ms", {}).get("n", 0)
    base_n = base_stats.get("p95_latency_ms", {}).get("n", 0)

    comparisons = []

    def check_metric(name: str, new_v: float | None, old_v: float | None, mode: str, limit: float):
        if new_v is None or old_v is None:
            comparisons.append({"metric": name, "candidate": new_v, "baseline": old_v, "delta": None, "limit": limit, "status": "INCONCLUSIVE", "reason": "Missing metric"})
            return
        if mode == "pct_increase_max":
            delta = pct_change(new_v, old_v)
            st = "INCONCLUSIVE" if delta is None else ("PASS" if delta <= limit else "FAIL")
        elif mode == "pct_drop_max":
            drop = pct_change(old_v, new_v) if new_v else None
            delta = pct_change(new_v, old_v)
            st = "INCONCLUSIVE" if delta is None else ("PASS" if (-delta) <= limit else "FAIL")
        else:  # abs_increase_max
            delta = round(new_v - old_v, 6)
            st = "PASS" if delta <= limit else "FAIL"

        if cand_n < min_reps or base_n < min_reps:
            if st == "PASS":
                st = "INCONCLUSIVE"
        comparisons.append({"metric": name, "candidate": new_v, "baseline": old_v, "delta": delta, "limit": limit, "status": st})

    check_metric("p95_latency_ms", cand_stats.get("p95_latency_ms", {}).get("mean"), base_stats.get("p95_latency_ms", {}).get("mean"), "pct_increase_max", reg_cfg["p95_latency_increase_pct_max"])
    check_metric("p99_latency_ms", cand_stats.get("p99_latency_ms", {}).get("mean"), base_stats.get("p99_latency_ms", {}).get("mean"), "pct_increase_max", reg_cfg["p99_latency_increase_pct_max"])
    check_metric("http_error_rate", cand_stats.get("http_error_rate", {}).get("mean"), base_stats.get("http_error_rate", {}).get("mean"), "abs_increase_max", reg_cfg["error_rate_increase_abs_max"])
    check_metric("rps", cand_stats.get("rps", {}).get("mean"), base_stats.get("rps", {}).get("mean"), "pct_drop_max", reg_cfg["throughput_drop_pct_max"])
    check_metric("cpu_utilization_pct", cand_stats.get("cpu_utilization_pct", {}).get("mean"), base_stats.get("cpu_utilization_pct", {}).get("mean"), "pct_increase_max", reg_cfg["cpu_utilization_increase_pct_max"])

    statuses = [c["status"] for c in comparisons]
    if "FAIL" in statuses:
        overall = "FAIL"
    elif "INCONCLUSIVE" in statuses or cand_n < min_reps or base_n < min_reps:
        overall = "INCONCLUSIVE"
    else:
        overall = "PASS"

    return {
        "status": overall,
        "sample_sizes": {"candidate_reps": cand_n, "baseline_reps": base_n, "required_min_reps": min_reps},
        "comparisons": comparisons,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Automated Regression Detection Engine")
    parser.add_argument("--run-id", default=os.environ.get("RUN_ID", ""))
    parser.add_argument("--baseline-run-id", default=os.environ.get("BASELINE_RUN_ID", ""))
    args = parser.parse_args()

    runs = find_runs()
    if not args.run_id:
        if not runs:
            print("No runs found in reports/raw")
            return 1
        run_dir = runs[-1]
        run_id = run_dir.name
    else:
        run_id = args.run_id
        run_dir = RAW_ROOT / run_id

    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    slo_cfg = cfg["slo_thresholds"]
    reg_cfg = cfg["regression_thresholds"]
    min_reps = int(reg_cfg["minimum_repetitions_for_formal_verdict"])

    bg = load_json(run_dir / "blue-green-benchmark.json")
    load_res = load_json(run_dir / "perf-load-result.json")
    int_res = load_json(run_dir / "integration-tests.json")

    slo_eval = evaluate_slo(load_res.get("metrics") if load_res else None, slo_cfg)
    health_ok = bool(int_res and int_res.get("status") == "PASS")

    # 1. Intra-run Green vs Blue comparison
    blue_vs_green_regression = {"status": "INCONCLUSIVE", "reason": "blue-green-benchmark.json not found or NOT RUN"}
    if bg and bg.get("status") in ("PASS", "FAIL"):
        blue_vs_green_regression = compare_two_profiles(bg["green"], bg["blue"], reg_cfg, min_reps)

    # 2. Cross-run comparison against previous baseline run if available
    baseline_dir = None
    if args.baseline_run_id:
        baseline_dir = RAW_ROOT / args.baseline_run_id
    else:
        prior = [d for d in runs if d.name < run_id and (d / "blue-green-benchmark.json").exists()]
        if prior:
            baseline_dir = prior[-1]

    cross_run_regression = {"status": "INCONCLUSIVE", "reason": "No prior baseline run available for cross-run regression comparison"}
    if baseline_dir and baseline_dir.exists():
        base_bg = load_json(baseline_dir / "blue-green-benchmark.json")
        if bg and base_bg and bg.get("status") in ("PASS", "FAIL") and base_bg.get("status") in ("PASS", "FAIL"):
            cross_run_regression = compare_two_profiles(bg["green"], base_bg["green"], reg_cfg, min_reps)
            cross_run_regression["baseline_run_id"] = baseline_dir.name

    verdicts = [slo_eval["status"], blue_vs_green_regression["status"], "PASS" if health_ok else "FAIL"]
    if "FAIL" in verdicts:
        overall = "FAIL"
    elif "INCONCLUSIVE" in verdicts:
        overall = "INCONCLUSIVE"
    else:
        overall = "PASS"

    report = {
        "run_id": run_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "test_type": "regression-detection",
        "overall_status": overall,
        "health_checks_passed": health_ok,
        "absolute_slo_evaluation": slo_eval,
        "green_vs_blue_regression": blue_vs_green_regression,
        "cross_run_regression": cross_run_regression,
    }

    (run_dir / "regression-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 1 if overall == "FAIL" else 0


if __name__ == "__main__":
    sys.exit(main())
