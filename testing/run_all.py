#!/usr/bin/env python3
"""
Master Test & Evaluation Suite Runner.
Assigns a single immutable RUN_ID, executes all safe local testing layers
(unit + coverage, integration + Prometheus check, Terraform + security,
deployment lifecycle, k6 smoke & load, Blue vs Green comparison, Before vs After
deployment probe, failure injection, regression detection, and report generation).
"""

import argparse
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]


def run_step(label: str, script_rel: str, extra_args: list[str] | None = None, env: dict[str, str] | None = None, allow_fail: bool = False) -> int:
    print(f"\n=== [{label}] ===")
    cmd = [sys.executable, str(ROOT_DIR / script_rel), *(extra_args or [])]
    proc = subprocess.run(cmd, cwd=str(ROOT_DIR), env=env)
    if proc.returncode != 0 and not allow_fail:
        print(f"[WARN] Step '{label}' exited with code {proc.returncode}")
    return proc.returncode


def main() -> int:
    parser = argparse.ArgumentParser(description="Execute full Blue-Green evaluation suite")
    parser.add_argument("--run-id", default="run-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"))
    parser.add_argument("--include-heavy", action="store_true", help="Also execute stress & spike k6 tests locally")
    args = parser.parse_args()

    env = os.environ.copy()
    env["RUN_ID"] = args.run_id
    print(f"Starting evaluation suite RUN_ID={args.run_id}")

    exit_codes = {}
    exit_codes["unit"] = run_step("1. Unit Tests & Coverage", "testing/unit/run_unit_tests.py", env=env)
    exit_codes["integration"] = run_step("2. API & Integration Tests", "testing/integration/run_integration_tests.py", env=env)
    exit_codes["infrastructure"] = run_step("3. Terraform & Security Validation", "testing/infrastructure/run_infra_checks.py", env=env)
    exit_codes["deployment"] = run_step("4. Deployment Lifecycle Suite", "testing/deployment/run_deployment_tests.py", env=env)
    exit_codes["k6_smoke"] = run_step("5. k6 Smoke Test", "testing/performance/run_k6.py", ["--test", "smoke"], env=env, allow_fail=True)
    exit_codes["k6_load"] = run_step("6. k6 Load Test", "testing/performance/run_k6.py", ["--test", "load", "--vus", "20", "--duration", "12s"], env=env, allow_fail=True)
    if args.include_heavy:
        exit_codes["k6_stress"] = run_step("6b. k6 Stress Test", "testing/performance/run_k6.py", ["--test", "stress", "--vus", "60", "--duration", "12s"], env=env, allow_fail=True)
        exit_codes["k6_spike"] = run_step("6c. k6 Spike Test", "testing/performance/run_k6.py", ["--test", "spike", "--vus", "60", "--duration", "10s"], env=env, allow_fail=True)
    exit_codes["blue_green"] = run_step("7. Blue vs Green Comparison", "testing/comparison/run_blue_green_benchmark.py", env=env, allow_fail=True)
    exit_codes["deploy_bench"] = run_step("8. Before vs After Deployment Probe", "testing/comparison/run_deployment_benchmark.py", env=env)
    exit_codes["failure_injection"] = run_step("9. Failure Injection & Rollback", "testing/failure-injection/run_failure_injection.py", env=env)
    exit_codes["regression"] = run_step("10. Regression Detection", "testing/comparison/regression_detector.py", ["--run-id", args.run_id], env=env, allow_fail=True)
    exit_codes["reports"] = run_step("11. Generate CSV/JSON/Charts/HTML/MD Reports", "testing/comparison/generate_reports.py", ["--run-id", args.run_id], env=env)

    print("\n=== Suite Exit Summary ===")
    for k, code in exit_codes.items():
        print(f"  {k}: exit={code}")

    core_failed = any(exit_codes[k] != 0 for k in ("unit", "integration", "infrastructure", "deployment", "deploy_bench", "failure_injection", "reports"))
    return 1 if core_failed else 0


if __name__ == "__main__":
    sys.exit(main())
