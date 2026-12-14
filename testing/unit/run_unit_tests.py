#!/usr/bin/env python3
"""
Executes Node.js unit tests with built-in V8 coverage, parses exact pass/fail counts
and coverage percentages, and persists an immutable JSON report under reports/raw/<RUN_ID>/.
"""

import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
APP_DIR = ROOT_DIR / "application"
CONFIG_PATH = ROOT_DIR / "testing" / "config" / "thresholds.json"


def resolve_run_id() -> str:
    env_id = os.environ.get("RUN_ID", "").strip()
    if env_id:
        return env_id
    return "run-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def parse_node_test_output(output: str) -> dict:
    def extract_int(pattern: str, default: int = 0) -> int:
        m = re.search(pattern, output, re.MULTILINE)
        return int(m.group(1)) if m else default

    total = extract_int(r"ℹ tests (\d+)")
    passed = extract_int(r"ℹ pass (\d+)")
    failed = extract_int(r"ℹ fail (\d+)")
    skipped = extract_int(r"ℹ skipped (\d+)")
    duration_ms = 0.0
    m_dur = re.search(r"ℹ duration_ms ([\d.]+)", output)
    if m_dur:
        duration_ms = float(m_dur.group(1))

    coverage_files = []
    all_files_cov = {"lines_pct": None, "branches_pct": None, "functions_pct": None}
    for line in output.splitlines():
        if "|" in line and "all files" in line:
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 4:
                all_files_cov = {
                    "lines_pct": float(parts[1]),
                    "branches_pct": float(parts[2]),
                    "functions_pct": float(parts[3]),
                }
        elif "|" in line and ".js" in line:
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 5:
                coverage_files.append(
                    {
                        "file": parts[0].lstrip("ℹ").strip(),
                        "lines_pct": float(parts[1]),
                        "branches_pct": float(parts[2]),
                        "functions_pct": float(parts[3]),
                        "uncovered_lines": parts[4],
                    }
                )

    return {
        "total_tests": total,
        "passed": passed,
        "failed": failed,
        "skipped": skipped,
        "duration_ms": duration_ms,
        "coverage_summary": all_files_cov,
        "coverage_by_file": coverage_files,
    }


def main() -> int:
    run_id = resolve_run_id()
    out_dir = ROOT_DIR / "reports" / "raw" / run_id
    out_dir.mkdir(parents=True, exist_ok=True)

    thresholds = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))["unit_coverage_target"]
    pkg = json.loads((APP_DIR / "package.json").read_text(encoding="utf-8"))

    cmd = [
        "node",
        "--test",
        "--experimental-test-coverage",
        "--test-reporter=spec",
        "tests/app.test.js",
        "tests/unit-modules.test.js",
    ]
    proc = subprocess.run(
        cmd,
        cwd=str(APP_DIR),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    combined = proc.stdout + "\n" + proc.stderr
    parsed = parse_node_test_output(combined)
    cov = parsed["coverage_summary"]
    target_met = (
        cov["lines_pct"] is not None
        and cov["lines_pct"] >= thresholds["lines_pct"]
        and cov["branches_pct"] >= thresholds["branches_pct"]
        and cov["functions_pct"] >= thresholds["functions_pct"]
    )
    status = "PASS" if proc.returncode == 0 and parsed["failed"] == 0 and target_met else "FAIL"

    report = {
        "run_id": run_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "environment": "local-unit",
        "application_version": pkg.get("version", "unknown"),
        "test_type": "unit",
        "workload": "node --test --experimental-test-coverage",
        "duration_seconds": round(parsed["duration_ms"] / 1000.0, 3),
        "status": status,
        "source": "node:test + V8 coverage",
        "coverage_target": thresholds,
        "coverage_target_met": target_met,
        "summary": parsed,
        "exit_code": proc.returncode,
    }

    report_path = out_dir / "unit-tests.json"
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    cov_txt_path = out_dir / "unit-coverage.txt"
    cov_txt_path.write_text(combined, encoding="utf-8")

    print(json.dumps(report, indent=2))
    return 0 if status == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
