"""Quality metrics for test-point extraction and generated cases.

One denominator, three rates, plus the attribution data behind them — see
``docs-for-user/BUGFIX-2026-11-30.md`` §3 for the metric definitions. This
module owns *all* the SQL so the API, the report and the dashboard can never
disagree with each other:

* **adoption** — share of points a human accepted (approved / auto_approved /
  edited / added_manual). Denormalised on purpose: "edited" means the person
  fixed the wording and kept the point.
* **detection** — share of points whose quote was located verbatim in the
  source (`quote_status='verified'`). Orthogonal to adoption: a point can be
  traceable yet unwanted, or hand-written (no quote) yet accepted.
* **false positive** — share explicitly marked `review_kind='false_positive'`
  with a written reason. Always a subset of rejection, so
  ``false_positive_rate <= 1 - adoption_rate`` holds by construction.

Everything is computed over ``stale = 0`` rows only: a point orphaned by a
newer source snapshot is no longer a claim about the current requirement, so
counting it would punish the model for a document change.
"""

from __future__ import annotations

from datetime import datetime
import sqlite3
from typing import Any

# Statuses that count as "a human accepted this point".
ADOPTED_STATUSES = ("approved", "auto_approved", "edited", "added_manual")

# Rejection kinds → human label (report + breakdown chart).
REVIEW_KINDS: dict[str, str] = {
    "false_positive": "误报（需求里没有）",
    "duplicate": "重复（与其他点等价）",
    "out_of_scope": "超出本期范围",
    "wrong_quote": "引用错误",
    "other": "其他",
}

_SCENARIO_FALLBACK = "跨场景 / 整体"

_POINT_AGG_SQL = f"""
SELECT COUNT(*) AS total,
       COALESCE(SUM(review_status IN {ADOPTED_STATUSES}), 0) AS approved,
       COALESCE(SUM(review_status = 'rejected'), 0)        AS rejected,
       COALESCE(SUM(review_status = 'pending'), 0)         AS pending,
       COALESCE(SUM(quote_status = 'verified'), 0)         AS verified,
       COALESCE(SUM(review_kind = 'false_positive'), 0)    AS false_positive
FROM test_points
WHERE batch_id = ? AND stale = 0
"""

_SCENARIO_SQL = f"""
SELECT COALESCE(p.scenario_id, -1) AS sid,
       COALESCE(s.name, '')        AS name,
       COUNT(*)                    AS total,
       COALESCE(SUM(p.review_status IN {ADOPTED_STATUSES}), 0) AS approved,
       COALESCE(SUM(p.quote_status = 'verified'), 0)           AS verified,
       COALESCE(SUM(p.review_kind = 'false_positive'), 0)      AS false_positive,
       COALESCE(SUM(p.review_status = 'pending'), 0)           AS pending
FROM test_points p
LEFT JOIN test_scenarios s ON s.id = p.scenario_id
WHERE p.batch_id = ? AND p.stale = 0
GROUP BY p.scenario_id
ORDER BY (s.sort IS NULL), s.sort, p.scenario_id
"""

_CASE_AGG_SQL = """
SELECT COUNT(*) AS total,
       COALESCE(SUM(adoption_status = 'adopted'), 0)  AS adopted,
       COALESCE(SUM(adoption_status = 'rejected'), 0) AS rejected,
       COALESCE(SUM(adoption_status = 'pending'), 0)  AS pending,
       COALESCE(SUM(
           (requirement_refs_json NOT IN ('', '[]'))
           OR (requirement_ref <> '')
           OR (source_ref <> '')
       ), 0) AS traced
FROM test_cases
WHERE batch_id IN (
    SELECT id FROM testcase_batches WHERE analysis_batch_id = ?
)
"""

_TREND_SQL = f"""
SELECT b.id, b.objective, b.created_at,
       COUNT(p.id) AS total,
       COALESCE(SUM(p.review_status IN {ADOPTED_STATUSES}), 0) AS approved,
       COALESCE(SUM(p.review_status = 'rejected'), 0)          AS rejected,
       COALESCE(SUM(p.review_status = 'pending'), 0)           AS pending,
       COALESCE(SUM(p.quote_status = 'verified'), 0)           AS verified,
       COALESCE(SUM(p.review_kind = 'false_positive'), 0)      AS false_positive
FROM testcase_analysis_batches b
JOIN test_points p ON p.batch_id = b.id AND p.stale = 0
GROUP BY b.id
ORDER BY b.created_at DESC
LIMIT ?
"""


def _rate(num: int, den: int) -> float:
    return round(num / den, 4) if den else 0.0


def _pct(rate: float) -> str:
    return f"{rate * 100:.1f}%"


def _agg(row: sqlite3.Row | None) -> dict[str, int]:
    if row is None:
        return {
            "total": 0,
            "approved": 0,
            "rejected": 0,
            "pending": 0,
            "verified": 0,
            "false_positive": 0,
        }
    return {
        "total": int(row["total"] or 0),
        "approved": int(row["approved"] or 0),
        "rejected": int(row["rejected"] or 0),
        "pending": int(row["pending"] or 0),
        "verified": int(row["verified"] or 0),
        "false_positive": int(row["false_positive"] or 0),
    }


def _rates(counts: dict[str, int]) -> dict[str, Any]:
    total = counts["total"]
    return {
        **counts,
        "adoption": _rate(counts["approved"], total),
        "detection": _rate(counts["verified"], total),
        "false_positive_rate": _rate(counts["false_positive"], total),
        "pending_rate": _rate(counts["pending"], total),
        "rejection_rate": _rate(counts["rejected"], total),
        # Sample-size guard: a 1/1 batch is not evidence. Callers render a
        # "small sample" hint instead of a confident number.
        "low_sample": 0 < total < 10,
    }


def point_quality(conn: sqlite3.Connection, batch_id: str) -> dict[str, Any]:
    row = conn.execute(_POINT_AGG_SQL, (batch_id,)).fetchone()
    return _rates(_agg(row))


def scenario_quality(conn: sqlite3.Connection, batch_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(_SCENARIO_SQL, (batch_id,)).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        counts = {
            "total": int(r["total"] or 0),
            "approved": int(r["approved"] or 0),
            "rejected": int(r["total"] or 0)
            - int(r["approved"] or 0)
            - int(r["pending"] or 0),
            "pending": int(r["pending"] or 0),
            "verified": int(r["verified"] or 0),
            "false_positive": int(r["false_positive"] or 0),
        }
        sid = int(r["sid"])
        out.append(
            {
                "scenario_id": None if sid < 0 else sid,
                "name": str(r["name"] or "") or _SCENARIO_FALLBACK,
                **_rates(counts),
            }
        )
    return out


def case_quality(conn: sqlite3.Connection, batch_id: str) -> dict[str, Any]:
    row = conn.execute(_CASE_AGG_SQL, (batch_id,)).fetchone()
    if row is None:
        return {
            "total": 0,
            "adopted": 0,
            "rejected": 0,
            "pending": 0,
            "traced": 0,
            "adoption": 0.0,
            "detection": 0.0,
            "false_positive_rate": 0.0,
            "pending_rate": 0.0,
            "low_sample": False,
        }
    total = int(row["total"] or 0)
    adopted = int(row["adopted"] or 0)
    rejected = int(row["rejected"] or 0)
    pending = int(row["pending"] or 0)
    traced = int(row["traced"] or 0)
    return {
        "total": total,
        "adopted": adopted,
        "rejected": rejected,
        "pending": pending,
        "traced": traced,
        "adoption": _rate(adopted, total),
        "detection": _rate(traced, total),
        # Case-level false positives are rejection *with* a kind; the case
        # rejection dialog reuses the same vocabulary as points.
        "false_positive_rate": _rate(
            int(
                conn.execute(
                    "SELECT COUNT(*) FROM test_cases c "
                    "JOIN testcase_batches b ON b.id = c.batch_id "
                    "WHERE b.analysis_batch_id = ? AND c.adoption_kind = 'false_positive'",
                    (batch_id,),
                ).fetchone()[0]
                or 0
            ),
            total,
        ),
        "pending_rate": _rate(pending, total),
        "low_sample": 0 < total < 10,
    }


def reason_breakdown(conn: sqlite3.Connection, batch_id: str) -> list[dict[str, Any]]:
    """Rejection-kind distribution — the "why" behind the rejection rate."""
    rows = conn.execute(
        "SELECT CASE WHEN review_kind = '' THEN 'other' ELSE review_kind END AS kind, "
        "COUNT(*) AS n FROM test_points "
        "WHERE batch_id = ? AND stale = 0 AND review_status = 'rejected' "
        "GROUP BY 1 ORDER BY n DESC",
        (batch_id,),
    ).fetchall()
    return [
        {
            "kind": str(r["kind"]),
            "label": REVIEW_KINDS.get(str(r["kind"]), str(r["kind"])),
            "count": int(r["n"]),
        }
        for r in rows
    ]


def quote_gap_breakdown(conn: sqlite3.Connection, batch_id: str) -> list[dict[str, Any]]:
    """Which quotes failed to locate — the "why" behind missed detection."""
    rows = conn.execute(
        "SELECT quote_status AS status, COUNT(*) AS n FROM test_points "
        "WHERE batch_id = ? AND stale = 0 AND review_status != 'rejected' "
        "AND quote_status != 'verified' "
        "GROUP BY 1 ORDER BY n DESC",
        (batch_id,),
    ).fetchall()
    labels = {
        "partial": "片段部分命中",
        "unverified": "未在原文定位",
        "manual": "人工补录",
    }
    return [
        {
            "status": str(r["status"]),
            "label": labels.get(str(r["status"]), str(r["status"])),
            "count": int(r["n"]),
        }
        for r in rows
    ]


def trend(conn: sqlite3.Connection, limit: int = 12) -> list[dict[str, Any]]:
    rows = conn.execute(_TREND_SQL, (max(1, min(int(limit), 50)),)).fetchall()
    points: list[dict[str, Any]] = []
    for r in rows:
        counts = _agg(r)
        points.append(
            {
                "batch_id": r["id"],
                "objective": r["objective"],
                "created_at": float(r["created_at"]),
                **_rates(counts),
            }
        )
    return list(reversed(points))  # oldest → newest, chart order


def report_lists(conn: sqlite3.Connection, batch_id: str) -> dict[str, list[dict[str, Any]]]:
    """Rows quoted verbatim in the report's appendices."""
    fp_rows = conn.execute(
        "SELECT id, title, review_kind, review_comment, quote_status, "
        "reviewed_by, reviewed_at FROM test_points "
        "WHERE batch_id = ? AND stale = 0 AND review_kind = 'false_positive' "
        "ORDER BY reviewed_at DESC, id",
        (batch_id,),
    ).fetchall()
    rejected_rows = conn.execute(
        "SELECT id, title, review_kind, review_comment, quote_status "
        "FROM test_points WHERE batch_id = ? AND stale = 0 "
        "AND review_status = 'rejected' AND review_kind != 'false_positive' "
        "ORDER BY updated_at DESC, id",
        (batch_id,),
    ).fetchall()
    gap_rows = conn.execute(
        "SELECT id, title, quote_status FROM test_points "
        "WHERE batch_id = ? AND stale = 0 AND quote_status != 'verified' "
        "AND review_status != 'rejected' ORDER BY id LIMIT 20",
        (batch_id,),
    ).fetchall()

    def _one(row: sqlite3.Row, kind: str) -> dict[str, Any]:
        return {
            "kind": kind,
            "id": int(row["id"]),
            "title": str(row["title"]),
            "review_kind": str(row["review_kind"] or ""),
            "comment": str(row["review_comment"] or ""),
            "quote_status": str(row["quote_status"] or ""),
            "reviewed_by": str(row["reviewed_by"] or "") if "reviewed_by" in row.keys() else "",
            "reviewed_at": float(row["reviewed_at"]) if "reviewed_at" in row.keys() and row["reviewed_at"] else None,
        }

    return {
        "false_positives": [_one(r, "false_positive") for r in fp_rows],
        "rejected": [_one(r, "rejected") for r in rejected_rows],
        "quote_gaps": [_one(r, "quote_gap") for r in gap_rows],
    }


def collect(
    conn: sqlite3.Connection,
    batch_id: str,
    *,
    trend_limit: int = 12,
) -> dict[str, Any]:
    """Everything the metrics page needs for one analysis batch."""
    return {
        "batch_id": batch_id,
        "points": point_quality(conn, batch_id),
        "cases": case_quality(conn, batch_id),
        "scenarios": scenario_quality(conn, batch_id),
        "reasons": reason_breakdown(conn, batch_id),
        "quote_gaps": quote_gap_breakdown(conn, batch_id),
        "trend": trend(conn, trend_limit),
    }


# ---------------------------------------------------------------------------
# Report (Markdown — downloadable, pasteable into a weekly review)
# ---------------------------------------------------------------------------


def _ts(value: float | None) -> str:
    if not value:
        return "—"
    return datetime.fromtimestamp(float(value)).strftime("%Y-%m-%d %H:%M")


def _row_title(title: str, limit: int = 60) -> str:
    text = " ".join((title or "").split())
    return text if len(text) <= limit else f"{text[: limit - 1]}…"


def render_report(
    *,
    batch_id: str,
    batch: dict[str, Any],
    data: dict[str, Any],
    lists: dict[str, list[dict[str, Any]]],
    generated_at: float,
) -> str:
    pts = data["points"]
    cases = data["cases"]
    lines: list[str] = [
        f"# 质量报告 · {_ts(generated_at)}",
        "",
        f"- 批次：`{batch_id}`",
        f"- 需求目标：{batch.get('objective') or '—'}",
        f"- 分析时间：{_ts(batch.get('created_at'))}",
        "",
        "## 概览",
        "",
        "| 指标 | 数值 | 说明 |",
        "|---|---|---|",
        f"| 测试点总数 | {pts['total']} | 已排除因需求变更失效的点 |",
        f"| 采纳率 | {_pct(pts['adoption'])} ({pts['approved']}/{pts['total']}) | 人工通过 / 编辑后保留 / 人工补充 |",
        f"| 检出率 | {_pct(pts['detection'])} ({pts['verified']}/{pts['total']}) | 引用可在需求原文逐字定位 |",
        f"| 误报率 | {_pct(pts['false_positive_rate'])} ({pts['false_positive']}/{pts['total']}) | 人工标记为误报并填写原因 |",
        f"| 待审 | {pts['pending']} | "
        + ("三率已收敛 |" if pts["pending"] == 0 else "评审未完成，三率为暂定值 |"),
        "",
    ]
    if pts["low_sample"] and pts["total"] > 0:
        lines += [
            f"> 样本量偏少（N={pts['total']}，少于 10），本报告的比例仅作方向参考，不宜直接作为质量结论。",
            "",
        ]

    if cases["total"]:
        lines += [
            "### 生成用例",
            "",
            "| 指标 | 数值 |",
            "|---|---|",
            f"| 用例总数 | {cases['total']} |",
            f"| 用例采纳率 | {_pct(cases['adoption'])} ({cases['adopted']}/{cases['total']}) |",
            f"| 可追溯率 | {_pct(cases['detection'])} ({cases['traced']}/{cases['total']}) |",
            f"| 用例误报率 | {_pct(cases['false_positive_rate'])} |",
            "",
        ]

    lines += ["## 按场景", "", "| 场景 | 点数 | 采纳率 | 检出率 | 误报率 | 待审 |", "|---|---|---|---|---|---|"]
    for s in data["scenarios"]:
        lines.append(
            f"| {s['name']} | {s['total']} | {_pct(s['adoption'])} | "
            f"{_pct(s['detection'])} | {_pct(s['false_positive_rate'])} | {s['pending']} |"
        )
    if not data["scenarios"]:
        lines.append("| — | 0 | — | — | — | — |")
    lines.append("")

    reasons = data["reasons"]
    if reasons:
        lines += ["## 拒绝原因", "", "| 原因 | 数量 |", "|---|---|"]
        lines += [f"| {r['label']} | {r['count']} |" for r in reasons]
        lines.append("")

    fps = lists["false_positives"]
    lines += [f"## 误报清单（{len(fps)}）", ""]
    if not fps:
        lines.append("本批次没有标记为误报的测试点。")
    for i, item in enumerate(fps, 1):
        lines += [
            f"{i}. {_row_title(item['title'])}",
            f"   - 原因：{REVIEW_KINDS.get(item['review_kind'], item['review_kind'])}"
            + (f" · {item['comment']}" if item["comment"] else " · （未填写说明）"),
            f"   - 引用：{item['quote_status']}",
            f"   - 标记人/时间：{item['reviewed_by'] or '—'} · {_ts(item['reviewed_at'])}",
        ]
    lines.append("")

    rejected = lists["rejected"]
    lines += [f"## 未采纳清单（{len(rejected)}）", ""]
    if not rejected:
        lines.append("本批次没有被拒绝的测试点。")
    for i, item in enumerate(rejected, 1):
        label = REVIEW_KINDS.get(item["review_kind"], item["review_kind"] or "未分类")
        lines.append(
            f"{i}. {_row_title(item['title'])} — {label}"
            + (f" · “{item['comment']}”" if item["comment"] else "")
        )
    lines.append("")

    gaps = lists["quote_gaps"]
    lines += [f"## 引用缺失清单（{len(gaps)}）", ""]
    if not gaps:
        lines.append("所有采用的测试点引用均可在原文定位。")
    for item in gaps:
        lines.append(f"- {_row_title(item['title'])} — quote_status={item['quote_status']}")
    lines.append("")

    lines += [
        "---",
        "",
        "口径：N = 本批次有效测试点数（排除失效点）；误报是拒绝的子集；检出率与采纳率正交。",
        "",
    ]
    return "\n".join(lines)


def summarize(batch_id: str, data: dict[str, Any]) -> dict[str, Any]:
    """Compact JSON stored next to the body so list views need no parse."""
    return {
        "batch_id": batch_id,
        "total": data["points"]["total"],
        "adoption": data["points"]["adoption"],
        "detection": data["points"]["detection"],
        "false_positive_rate": data["points"]["false_positive_rate"],
        "pending": data["points"]["pending"],
        "cases_total": data["cases"]["total"],
        "cases_adoption": data["cases"]["adoption"],
        "low_sample": data["points"]["low_sample"],
    }


__all__ = [
    "ADOPTED_STATUSES",
    "REVIEW_KINDS",
    "case_quality",
    "collect",
    "point_quality",
    "quote_gap_breakdown",
    "reason_breakdown",
    "render_report",
    "report_lists",
    "scenario_quality",
    "summarize",
    "trend",
]
