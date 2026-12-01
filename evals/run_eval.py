"""评测入口：跑 MLflow GenAI evaluate，并按阈值卡门禁。

    # 确定性套件（不需要 LLM key，可进 CI）
    python -m evals.run_eval --suite testcase

    # 加上 LLM 裁判
    POTENS_EVAL_JUDGE_API_KEY=... python -m evals.run_eval --suite testcase --llm-judge

    # 只跑前 2 条，验证链路
    python -m evals.run_eval --suite testcase --max-items 2 --no-gate

结果落在 MLflow：Experiments -> 选 experiment -> Evaluations 标签页，
能看到每条样本的 scores、rationale、以及对应 trace。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DATASETS = Path(__file__).resolve().parent / "datasets"
REPORTS = Path(__file__).resolve().parent / "reports"


def _load_rows(suite: str, dataset: str | None, max_items: int | None) -> list[dict[str, Any]]:
    path = Path(dataset) if dataset else DATASETS / f"{suite}_golden.jsonl"
    if not path.exists():
        raise SystemExit(f"数据集不存在：{path}")
    rows: list[dict[str, Any]] = []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                rows.append(json.loads(line))
    if max_items:
        rows = rows[:max_items]
    for row in rows:
        row.setdefault("inputs", {})
        row["inputs"]["suite"] = suite
        row["inputs"]["item_id"] = (row.get("tags") or {}).get("item_id") or "item"
    return rows


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def _git_commit() -> str:
    try:
        return subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=ROOT, capture_output=True, text=True, timeout=5,
        ).stdout.strip() or "unknown"
    except Exception:  # noqa: BLE001
        return "unknown"


def _pick_metric(metrics: dict[str, Any], name: str) -> float | None:
    """MLflow 的键形如 ``<scorer>/mean``，不同版本后缀可能有差异。"""
    direct = metrics.get(f"{name}/mean")
    if isinstance(direct, (int, float)):
        return float(direct)
    for key, value in metrics.items():
        if key.startswith(f"{name}/") and "mean" in key and isinstance(value, (int, float)):
            return float(value)
    return None


def _check_gates(metrics: dict[str, Any], gates: dict[str, float]) -> list[str]:
    failures: list[str] = []
    for name, threshold in gates.items():
        value = _pick_metric(metrics, name)
        if value is None:
            failures.append(f"{name}: 指标缺失（scorer 是否报错？）")
        elif value < threshold:
            failures.append(f"{name} = {value:.3f} < 阈值 {threshold}")
    return failures


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Potens MLflow GenAI 评测")
    parser.add_argument("--suite", default="testcase", choices=["testcase", "chat"])
    parser.add_argument("--dataset", default=None, help="自定义 jsonl 路径")
    parser.add_argument("--max-items", type=int, default=None)
    parser.add_argument("--llm-judge", action="store_true", help="启用 LLM 裁判（需 key）")
    parser.add_argument("--no-gate", action="store_true", help="只出分不卡阈值")
    parser.add_argument(
        "--tracking-uri",
        default=os.environ.get("MLFLOW_TRACKING_URI", "http://127.0.0.1:5001"),
    )
    parser.add_argument("--experiment", default=os.environ.get("POTENS_EVAL_EXPERIMENT", "potens-evals"))
    parser.add_argument("--run-name", default=None)
    args = parser.parse_args(argv)

    import mlflow

    from evals.predict import predict
    from evals.scorers import (
        DETERMINISTIC_CHAT,
        DETERMINISTIC_TESTCASE,
        GATES,
        LLM_TESTCASE,
    )

    rows = _load_rows(args.suite, args.dataset, args.max_items)
    if not rows:
        raise SystemExit("数据集为空")

    scorers = DETERMINISTIC_TESTCASE if args.suite == "testcase" else DETERMINISTIC_CHAT
    if args.llm_judge:
        if args.suite != "testcase":
            print("[warn] LLM 裁判当前只接了 testcase 套件，chat 已忽略", file=sys.stderr)
        else:
            scorers = [*scorers, *LLM_TESTCASE]

    mlflow.set_tracking_uri(args.tracking_uri)
    mlflow.set_experiment(args.experiment)

    dataset_path = Path(args.dataset) if args.dataset else DATASETS / f"{args.suite}_golden.jsonl"
    run_name = args.run_name or f"{args.suite}-{datetime.now(timezone.utc):%Y%m%d-%H%M%S}"

    try:
        with mlflow.start_run(run_name=run_name) as run:
            mlflow.log_params({
                "suite": args.suite,
                "dataset": dataset_path.name,
                "dataset_sha256": _sha256(dataset_path),
                "item_count": len(rows),
                "git_commit": _git_commit(),
                "llm_judge": args.llm_judge,
                "judge_model": os.environ.get("POTENS_EVAL_JUDGE_MODEL", ""),
            })
            result = mlflow.genai.evaluate(
                data=rows,
                predict_fn=predict,
                scorers=list(scorers),
            )
            metrics = dict(getattr(result, "metrics", {}) or {})
            mlflow.log_metrics({k: v for k, v in metrics.items() if isinstance(v, (int, float))})
            run_id = run.info.run_id
    except Exception as exc:  # noqa: BLE001 - 连不上 server 是最常见的失败
        print(f"[error] 评测失败：{type(exc).__name__}: {exc}", file=sys.stderr)
        print(
            f"        检查 MLflow 是否在 {args.tracking_uri} 可访问"
            "（ops/mlflow/docker-compose.mlflow.yml），"
            "以及客户端是不是完整包：pip install 'mlflow==3.18.0'",
            file=sys.stderr,
        )
        return 2

    failures = [] if args.no_gate else _check_gates(metrics, GATES[args.suite])

    REPORTS.mkdir(parents=True, exist_ok=True)
    report = {
        "suite": args.suite,
        "run_id": run_id,
        "run_name": run_name,
        "metrics": metrics,
        "gates": {} if args.no_gate else GATES[args.suite],
        "failures": failures,
        "items": len(rows),
        "tracking_uri": args.tracking_uri,
        "experiment": args.experiment,
    }
    out = REPORTS / f"report_{args.suite}_{run_name}.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"\n=== {args.suite} · {len(rows)} 条 · run_id={run_id} ===")
    for key in sorted(metrics):
        if key.endswith("/mean"):
            print(f"  {key:<40} {metrics[key]:.3f}")
    print(f"\nUI: {args.tracking_uri}/#/experiments  ->  {args.experiment}  ->  Evaluations")
    print(f"报告: {out}")

    if failures:
        print("\n[gate] 未通过：", file=sys.stderr)
        for line in failures:
            print(f"  - {line}", file=sys.stderr)
        return 1
    print("\n[gate] 通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
