#!/usr/bin/env python3
"""
Phases 10 & 11 — Automated Data Normalization, Matplotlib Charting, and
HTML/Markdown/CSV/JSON Report Generation.
Uses only actual recorded run artifacts; marks unexecuted tests as NOT RUN.
"""

import argparse
import html
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

ROOT_DIR = Path(__file__).resolve().parents[2]
RAW_ROOT = ROOT_DIR / "reports" / "raw"
PROCESSED_DIR = ROOT_DIR / "reports" / "processed"
CHARTS_DIR = ROOT_DIR / "reports" / "charts"
HTML_DIR = ROOT_DIR / "reports" / "html"
FINAL_DIR = ROOT_DIR / "reports" / "final"


def load_json(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def resolve_run_dir(run_id: str) -> Path:
    if run_id:
        return RAW_ROOT / run_id
    dirs = sorted([d for d in RAW_ROOT.iterdir() if d.is_dir() and d.name.startswith("run-")], key=lambda p: p.name)
    if not dirs:
        raise FileNotFoundError("No run directories found under reports/raw")
    return dirs[-1]


def val_or_na(v, suffix: str = "") -> str:
    if v is None:
        return "NOT AVAILABLE"
    return f"{v}{suffix}"


def build_blue_green_csv(bg: dict | None, run_id: str) -> pd.DataFrame:
    metrics_list = [
        ("avg_latency_ms", "ms"),
        ("p50_latency_ms", "ms"),
        ("p90_latency_ms", "ms"),
        ("p95_latency_ms", "ms"),
        ("p99_latency_ms", "ms"),
        ("max_latency_ms", "ms"),
        ("rps", "req/s"),
        ("total_requests", "count"),
        ("successful_requests", "count"),
        ("failed_requests", "count"),
        ("http_error_rate", "ratio"),
        ("check_pass_rate", "ratio"),
        ("cpu_utilization_pct", "%"),
        ("memory_rss_mb", "MB"),
        ("network_throughput_bytes", "bytes"),
        ("alb_target_response_time_s", "s"),
    ]
    rows = []
    for metric, unit in metrics_list:
        for slot in ("blue", "green"):
            stat = (bg or {}).get(slot, {}).get("stats", {}).get(metric, {})
            rows.append(
                {
                    "run_id": run_id,
                    "environment": slot,
                    "version": (bg or {}).get(slot, {}).get("version", "NOT RUN"),
                    "metric": metric,
                    "unit": unit,
                    "mean": stat.get("mean"),
                    "median": stat.get("median"),
                    "stddev": stat.get("stddev"),
                    "min": stat.get("min"),
                    "max": stat.get("max"),
                    "samples": stat.get("n", 0),
                }
            )
    df = pd.DataFrame(rows)
    df.to_csv(PROCESSED_DIR / "blue-green-comparison.csv", index=False)
    return df


def build_deployment_csv(dep_bench: dict | None, dep_tests: dict | None, fi: dict | None, run_id: str) -> pd.DataFrame:
    rows = []
    if dep_bench:
        bg_ba = dep_bench.get("blue_green_before_after", {})
        for window in ("before", "during_deploy", "after"):
            w = bg_ba.get(window, {})
            rows.append(
                {
                    "run_id": run_id,
                    "category": "before_after_probe",
                    "name": window,
                    "status": "PASS" if w.get("failed_requests", 0) == 0 else "FAIL",
                    "total_requests": w.get("total_requests"),
                    "failed_requests": w.get("failed_requests"),
                    "avg_latency_ms": w.get("avg_latency_ms"),
                    "p95_latency_ms": w.get("p95_latency_ms"),
                    "p99_latency_ms": w.get("p99_latency_ms"),
                    "rps": w.get("rps"),
                }
            )
    if dep_tests:
        for sc in dep_tests.get("scenarios", []):
            rows.append(
                {
                    "run_id": run_id,
                    "category": "deployment_lifecycle",
                    "name": f"{sc['id']}: {sc['scenario']}",
                    "status": sc["status"],
                    "total_requests": None,
                    "failed_requests": None,
                    "avg_latency_ms": None,
                    "p95_latency_ms": None,
                    "p99_latency_ms": None,
                    "rps": None,
                }
            )
    if fi:
        for sc in fi.get("scenarios", []):
            rows.append(
                {
                    "run_id": run_id,
                    "category": "failure_injection",
                    "name": f"{sc['scenario_id']}: {sc['failure_injected']}",
                    "status": sc["status"],
                    "total_requests": None,
                    "failed_requests": None,
                    "avg_latency_ms": sc.get("detection_time_ms"),
                    "p95_latency_ms": sc.get("recovery_time_ms"),
                    "p99_latency_ms": None,
                    "rps": None,
                }
            )
    df = pd.DataFrame(rows)
    df.to_csv(PROCESSED_DIR / "deployment-results.csv", index=False)
    return df


def generate_charts(bg: dict | None, dep_bench: dict | None, fi: dict | None, probe_csv_path: Path):
    plt.style.use("seaborn-v0_8-whitegrid")

    # 1. Blue vs Green Latency Comparison
    if bg and bg.get("status") in ("PASS", "FAIL"):
        labels = ["avg", "p50", "p90", "p95", "p99"]
        keys = ["avg_latency_ms", "p50_latency_ms", "p90_latency_ms", "p95_latency_ms", "p99_latency_ms"]
        blue_vals = [bg["blue"]["stats"][k]["mean"] or 0 for k in keys]
        green_vals = [bg["green"]["stats"][k]["mean"] or 0 for k in keys]
        blue_err = [bg["blue"]["stats"][k]["stddev"] or 0 for k in keys]
        green_err = [bg["green"]["stats"][k]["stddev"] or 0 for k in keys]

        x = range(len(labels))
        width = 0.36
        fig, ax = plt.subplots(figsize=(8.5, 4.8))
        ax.bar([i - width / 2 for i in x], blue_vals, width, yerr=blue_err, label=f"Blue v{bg['blue'].get('version')}", color="#2563eb", capsize=4)
        ax.bar([i + width / 2 for i in x], green_vals, width, yerr=green_err, label=f"Green v{bg['green'].get('version')}", color="#10b981", capsize=4)
        ax.set_xticks(list(x))
        ax.set_xticklabels(labels)
        ax.set_ylabel("Latency (ms)")
        ax.set_title("Blue vs Green Latency Comparison (Mean +/- StdDev)")
        ax.legend()
        fig.tight_layout()
        fig.savefig(CHARTS_DIR / "blue_green_latency_comparison.png", dpi=150)
        plt.close(fig)

        # 2. Blue vs Green Throughput
        fig, ax = plt.subplots(figsize=(6.5, 4.2))
        rps_vals = [bg["blue"]["stats"]["rps"]["mean"] or 0, bg["green"]["stats"]["rps"]["mean"] or 0]
        rps_err = [bg["blue"]["stats"]["rps"]["stddev"] or 0, bg["green"]["stats"]["rps"]["stddev"] or 0]
        ax.bar(["Blue", "Green"], rps_vals, yerr=rps_err, color=["#2563eb", "#10b981"], width=0.5, capsize=5)
        ax.set_ylabel("Requests / sec (RPS)")
        ax.set_title("Blue vs Green Mean Throughput")
        fig.tight_layout()
        fig.savefig(CHARTS_DIR / "blue_green_throughput_comparison.png", dpi=150)
        plt.close(fig)

    # 3. Deployment Probe Latency Timeline
    if probe_csv_path.exists():
        dfp = pd.read_csv(probe_csv_path)
        if not dfp.empty:
            fig, ax = plt.subplots(figsize=(9, 4.2))
            colors = {"before": "#2563eb", "during_deploy": "#f59e0b", "after": "#10b981"}
            for phase, grp in dfp.groupby("phase"):
                ax.scatter(grp.index, grp["latency_ms"], label=phase, color=colors.get(phase, "#64748b"), s=18, alpha=0.85)
            ax.set_xlabel("Probe Request Sequence #")
            ax.set_ylabel("Response Latency (ms)")
            ax.set_title("Continuous Probe Latency Across Before / During Deploy / After Windows")
            ax.legend()
            fig.tight_layout()
            fig.savefig(CHARTS_DIR / "deployment_timeline_probe.png", dpi=150)
            plt.close(fig)

    # 4. Failure Injection Detection & Recovery
    if fi and fi.get("scenarios"):
        sc_list = fi["scenarios"]
        ids = [s["scenario_id"] for s in sc_list]
        det = [s.get("detection_time_ms") or 0 for s in sc_list]
        rec = [s.get("recovery_time_ms") or 0 for s in sc_list]
        x = range(len(ids))
        fig, ax = plt.subplots(figsize=(8, 4.2))
        ax.bar([i - 0.18 for i in x], det, 0.36, label="Detection Time (ms)", color="#f59e0b")
        ax.bar([i + 0.18 for i in x], rec, 0.36, label="Recovery Time (ms)", color="#10b981")
        ax.set_xticks(list(x))
        ax.set_xticklabels(ids)
        ax.set_ylabel("Duration (ms)")
        ax.set_title("Failure Injection Scenarios: Detection & Recovery Time")
        ax.legend()
        fig.tight_layout()
        fig.savefig(CHARTS_DIR / "failure_injection_summary.png", dpi=150)
        plt.close(fig)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate evaluation reports and charts")
    parser.add_argument("--run-id", default=os.environ.get("RUN_ID", ""))
    args = parser.parse_args()

    for d in (PROCESSED_DIR, CHARTS_DIR, HTML_DIR, FINAL_DIR):
        d.mkdir(parents=True, exist_ok=True)

    run_dir = resolve_run_dir(args.run_id)
    run_id = run_dir.name

    unit = load_json(run_dir / "unit-tests.json")
    integ = load_json(run_dir / "integration-tests.json")
    infra = load_json(run_dir / "infrastructure-validation.json")
    dep_tests = load_json(run_dir / "deployment-tests.json")
    smoke_perf = load_json(run_dir / "perf-smoke-result.json")
    load_perf = load_json(run_dir / "perf-load-result.json")
    stress_perf = load_json(run_dir / "perf-stress-result.json")
    spike_perf = load_json(run_dir / "perf-spike-result.json")
    soak_perf = load_json(run_dir / "perf-soak-result.json")
    bg = load_json(run_dir / "blue-green-benchmark.json")
    dep_bench = load_json(run_dir / "deployment-benchmark.json")
    fi = load_json(run_dir / "failure-injection.json")
    reg = load_json(run_dir / "regression-report.json")

    build_blue_green_csv(bg, run_id)
    build_deployment_csv(dep_bench, dep_tests, fi, run_id)
    generate_charts(bg, dep_bench, fi, run_dir / "deployment-probe-requests.csv")

    perf_summary = {
        "run_id": run_id,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "workloads": {
            "smoke": smoke_perf or {"status": "NOT RUN"},
            "load": load_perf or {"status": "NOT RUN"},
            "stress": stress_perf or {"status": "NOT RUN"},
            "spike": spike_perf or {"status": "NOT RUN"},
            "soak": soak_perf or {"status": "NOT RUN"},
        },
        "blue_vs_green": bg or {"status": "NOT RUN"},
        "regression": reg or {"overall_status": "NOT RUN"},
    }
    (PROCESSED_DIR / "performance-summary.json").write_text(json.dumps(perf_summary, indent=2) + "\n", encoding="utf-8")

    # 1. reports/final/testing-summary.md
    u_sum = (unit or {}).get("summary", {})
    u_cov = u_sum.get("coverage_summary", {})
    i_sum = (integ or {}).get("summary", {})
    d_sum = (dep_tests or {}).get("summary", {})
    testing_md = f"""# Automated Testing Summary (`{run_id}`)

Generated at `{datetime.now(timezone.utc).isoformat()}`.

| Layer | Status | Passed / Failed / Total | Coverage / Notes |
| --- | --- | --- | --- |
| Unit Tests | `{(unit or {}).get('status', 'NOT RUN')}` | {u_sum.get('passed', 'NOT RUN')} / {u_sum.get('failed', 'NOT RUN')} / {u_sum.get('total_tests', 'NOT RUN')} | Lines: {val_or_na(u_cov.get('lines_pct'), '%')}, Branches: {val_or_na(u_cov.get('branches_pct'), '%')}, Funcs: {val_or_na(u_cov.get('functions_pct'), '%')} |
| API & Integration Tests | `{(integ or {}).get('status', 'NOT RUN')}` | {i_sum.get('passed', 'NOT RUN')} / {i_sum.get('failed', 'NOT RUN')} / {i_sum.get('total', 'NOT RUN')} | Prometheus scrape: `{((integ or {}).get('prometheus_scrape_validation') or {}).get('status', 'NOT RUN')}` |
| Terraform & Security Audit | `{(infra or {}).get('status', 'NOT RUN')}` | fmt=`{((infra or {}).get('terraform_fmt') or {}).get('status', 'NOT RUN')}`, validate=`{((infra or {}).get('terraform_validate', {}).get('prod') or {}).get('status', 'NOT RUN')}` | Checkov: `{((infra or {}).get('checkov') or {}).get('status', 'NOT RUN')}`, Plan: `{((infra or {}).get('terraform_plan') or {}).get('status', 'NOT RUN')}` |
| Deployment Lifecycle Suite | `{(dep_tests or {}).get('status', 'NOT RUN')}` | {d_sum.get('passed', 'NOT RUN')} / {d_sum.get('failed', 'NOT RUN')} / {d_sum.get('total', 'NOT RUN')} | AWS Live Read-Only: `{((dep_tests or {}).get('aws_live_readonly_check') or {}).get('status', 'NOT RUN')}` |
| Failure Injection Suite | `{(fi or {}).get('status', 'NOT RUN')}` | {((fi or {}).get('summary') or {}).get('passed', 'NOT RUN')} / {((fi or {}).get('summary') or {}).get('failed', 'NOT RUN')} / {((fi or {}).get('summary') or {}).get('total', 'NOT RUN')} | 6 controlled local failure scenarios |
| Regression Detection | `{(reg or {}).get('overall_status', 'NOT RUN')}` | SLO=`{((reg or {}).get('absolute_slo_evaluation') or {}).get('status', 'NOT RUN')}` | Blue vs Green=`{((reg or {}).get('green_vs_blue_regression') or {}).get('status', 'NOT RUN')}` |
"""
    (FINAL_DIR / "testing-summary.md").write_text(testing_md, encoding="utf-8")

    # 2. reports/final/performance-report.md
    def fmt_workload(name: str, data: dict | None) -> str:
        if not data or data.get("status") == "NOT RUN":
            return f"| {name} | `NOT RUN` | - | - | - | - | - | - |"
        m = data.get("metrics", {})
        return f"| {name} | `{data.get('status')}` | {m.get('total_requests')} | {m.get('rps')} | {m.get('p95_latency_ms')} ms | {m.get('p99_latency_ms')} ms | {round(m.get('http_error_rate', 0) * 100, 3)}% | {round(m.get('check_pass_rate', 0) * 100, 2)}% |"

    bg_rows = []
    if bg and bg.get("status") in ("PASS", "FAIL"):
        for metric in ("avg_latency_ms", "p50_latency_ms", "p90_latency_ms", "p95_latency_ms", "p99_latency_ms", "max_latency_ms", "rps", "http_error_rate", "memory_rss_mb", "cpu_utilization_pct"):
            bs = bg["blue"]["stats"][metric]
            gs = bg["green"]["stats"][metric]
            bg_rows.append(f"| `{metric}` | {val_or_na(bs.get('mean'))} (med {val_or_na(bs.get('median'))}, sd {val_or_na(bs.get('stddev'))}) | {val_or_na(gs.get('mean'))} (med {val_or_na(gs.get('median'))}, sd {val_or_na(gs.get('stddev'))}) |")
    else:
        bg_rows.append("| All metrics | NOT RUN | NOT RUN |")

    perf_md = f"""# Performance & Blue vs Green Benchmarking Report (`{run_id}`)

## 1. k6 Workload Execution Summary

| Workload | Status | Total Requests | Throughput (RPS) | p95 Latency | p99 Latency | HTTP Error Rate | k6 Check Pass Rate |
| --- | --- | --- | --- | --- | --- | --- | --- |
{fmt_workload('Smoke', smoke_perf)}
{fmt_workload('Load', load_perf)}
{fmt_workload('Stress', stress_perf)}
{fmt_workload('Spike', spike_perf)}
{fmt_workload('Soak', soak_perf)}

## 2. Blue vs Green Controlled Comparison ({(bg or {}).get('workload', 'NOT RUN')})

- **Execution Environment:** `{(bg or {}).get('environment', 'NOT RUN')}`
- **Source:** `{(bg or {}).get('source', 'NOT RUN')}`

| Metric | Blue v{((bg or {}).get('blue') or {}).get('version', 'N/A')} | Green v{((bg or {}).get('green') or {}).get('version', 'N/A')} |
| --- | --- | --- |
{chr(10).join(bg_rows)}

## 3. Regression Verdict
- **Overall Status:** `{(reg or {}).get('overall_status', 'NOT RUN')}`
- **Note:** Missing CloudWatch metrics in local runs are explicitly recorded as `NOT AVAILABLE` rather than fabricated.
"""
    (FINAL_DIR / "performance-report.md").write_text(perf_md, encoding="utf-8")

    # 3. reports/final/deployment-comparison.md
    ba = (dep_bench or {}).get("blue_green_before_after", {})
    strat_rows = []
    for s in (dep_bench or {}).get("strategy_comparison", []):
        strat_rows.append(f"| {s['strategy']} | {s['measurement_basis']} | {val_or_na(s.get('deployment_duration_s'), 's')} | {val_or_na(s.get('failed_requests_during_switch'))} | {s['rollback_duration']} | {s['resource_requirement']} |")

    dep_md = f"""# Deployment & Strategy Comparison Report (`{run_id}`)

## 1. Before vs After Deployment Probe (Blue-Green Local Controlled)
- **Time to Green Healthy:** {val_or_na((ba.get('timings') or {}).get('time_to_healthy_seconds'), 's')}
- **Traffic Switch Duration (Router):** {val_or_na((ba.get('timings') or {}).get('traffic_switch_duration_ms'), 'ms')}
- **Total Deployment Duration:** {val_or_na((ba.get('timings') or {}).get('total_deployment_duration_seconds'), 's')}

| Window | Requests | Failed / 5xx | Error Rate | Avg Latency | p95 Latency | p99 Latency | Versions Observed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Before (Blue) | {(ba.get('before') or {}).get('total_requests', 'NOT RUN')} | {(ba.get('before') or {}).get('failed_requests', '-')} | {(ba.get('before') or {}).get('error_rate', '-')} | {(ba.get('before') or {}).get('avg_latency_ms', '-')} ms | {(ba.get('before') or {}).get('p95_latency_ms', '-')} ms | {(ba.get('before') or {}).get('p99_latency_ms', '-')} ms | {', '.join((ba.get('before') or {}).get('observed_versions', []))} |
| During Deploy | {(ba.get('during_deploy') or {}).get('total_requests', 'NOT RUN')} | {(ba.get('during_deploy') or {}).get('failed_requests', '-')} | {(ba.get('during_deploy') or {}).get('error_rate', '-')} | {(ba.get('during_deploy') or {}).get('avg_latency_ms', '-')} ms | {(ba.get('during_deploy') or {}).get('p95_latency_ms', '-')} ms | {(ba.get('during_deploy') or {}).get('p99_latency_ms', '-')} ms | {', '.join((ba.get('during_deploy') or {}).get('observed_versions', []))} |
| After (Green) | {(ba.get('after') or {}).get('total_requests', 'NOT RUN')} | {(ba.get('after') or {}).get('failed_requests', '-')} | {(ba.get('after') or {}).get('error_rate', '-')} | {(ba.get('after') or {}).get('avg_latency_ms', '-')} ms | {(ba.get('after') or {}).get('p95_latency_ms', '-')} ms | {(ba.get('after') or {}).get('p99_latency_ms', '-')} ms | {', '.join((ba.get('after') or {}).get('observed_versions', []))} |

## 2. Deployment Strategy Comparison (Measured vs Architectural)

| Strategy | Measurement Basis | Duration | Failed Requests | Rollback Duration | Resource Cost |
| --- | --- | --- | --- | --- | --- |
{chr(10).join(strat_rows) if strat_rows else '| NOT RUN | - | - | - | - | - |'}

## 3. Measurement Limitations
- Local proxy swaps occur atomically in memory without Route 53 DNS TTL caching.
- On AWS Elastic Beanstalk, `SwapEnvironmentCNAMEs` propagation depends on client DNS caching and ALB `DeregistrationDelay` (30s).
"""
    (FINAL_DIR / "deployment-comparison.md").write_text(dep_md, encoding="utf-8")

    # 4. reports/final/rollback-report.md
    fi_rows = []
    for s in (fi or {}).get("scenarios", []):
        fi_rows.append(f"| `{s['scenario_id']}` | {s['failure_injected']} | {s['detection_time_ms']} ms | {s['detection_mechanism']} | `{s['deployment_state']}` | {s['rollback_initiation_time_ms']} ms | {s['recovery_time_ms']} ms | `{s['final_production_version']}` | `{s['status']}` |")

    rb_md = f"""# Failure Injection & Rollback Evaluation Report (`{run_id}`)

| ID | Failure Injected | Detection Time | Mechanism | Deployment State | Rollback Init | Recovery Time | Final Prod Version | Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
{chr(10).join(fi_rows) if fi_rows else '| NOT RUN | - | - | - | - | - | - | - | NOT RUN |'}
"""
    (FINAL_DIR / "rollback-report.md").write_text(rb_md, encoding="utf-8")

    # 5. reports/html/index.html
    charts_html = ""
    for img_name, title in [
        ("blue_green_latency_comparison.png", "Blue vs Green Latency"),
        ("blue_green_throughput_comparison.png", "Blue vs Green Throughput"),
        ("deployment_timeline_probe.png", "Before / During / After Deployment Probe"),
        ("failure_injection_summary.png", "Failure Injection Detection & Recovery"),
    ]:
        if (CHARTS_DIR / img_name).exists():
            charts_html += f'<div class="chart-card"><h3>{html.escape(title)}</h3><img src="../charts/{img_name}" alt="{html.escape(title)}"/></div>'

    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Blue-Green Evaluation Report - {html.escape(run_id)}</title>
  <style>
    body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 32px; background: #0f172a; color: #f8fafc; }}
    .wrap {{ max-width: 1120px; margin: 0 auto; }}
    h1, h2 {{ color: #34d399; }}
    .cards {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 20px 0; }}
    .card {{ background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 16px; }}
    .card strong {{ font-size: 1.4rem; display: block; margin-top: 6px; }}
    table {{ width: 100%; border-collapse: collapse; margin: 16px 0 28px; background: #1e293b; }}
    th, td {{ border: 1px solid #334155; padding: 10px 12px; text-align: left; font-size: 0.9rem; }}
    th {{ background: #0f172a; color: #94a3b8; }}
    .charts {{ display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; }}
    .chart-card {{ background: #ffffff; color: #0f172a; border-radius: 12px; padding: 14px; }}
    .chart-card img {{ width: 100%; height: auto; }}
    pre {{ background: #020617; padding: 14px; border-radius: 8px; overflow-x: auto; font-size: 0.85rem; }}
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Blue-Green CI/CD Evaluation Report</h1>
    <p><strong>Run ID:</strong> <code>{html.escape(run_id)}</code> | <strong>Generated:</strong> {html.escape(datetime.now(timezone.utc).isoformat())}</p>

    <div class="cards">
      <div class="card"><span>Unit Tests</span><strong>{html.escape((unit or {}).get('status', 'NOT RUN'))} ({u_sum.get('passed', '-')}/{u_sum.get('total_tests', '-')})</strong></div>
      <div class="card"><span>Line Coverage</span><strong>{html.escape(val_or_na(u_cov.get('lines_pct'), '%'))}</strong></div>
      <div class="card"><span>Failure Injection</span><strong>{html.escape((fi or {}).get('status', 'NOT RUN'))} ({((fi or {}).get('summary') or {}).get('passed', '-')}/{((fi or {}).get('summary') or {}).get('total', '-')})</strong></div>
      <div class="card"><span>Regression Verdict</span><strong>{html.escape((reg or {}).get('overall_status', 'NOT RUN'))}</strong></div>
    </div>

    <h2>Charts & Experimental Evidence</h2>
    <div class="charts">{charts_html if charts_html else '<p>No charts generated.</p>'}</div>

    <h2>Blue vs Green Summary</h2>
    <pre>{html.escape(perf_md)}</pre>

    <h2>Deployment & Rollback Summary</h2>
    <pre>{html.escape(dep_md + "\n" + rb_md)}</pre>
  </div>
</body>
</html>"""
    (HTML_DIR / "index.html").write_text(html_doc, encoding="utf-8")
    print(f"[SUCCESS] Generated reports for {run_id} under reports/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
