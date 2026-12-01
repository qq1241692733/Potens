"""确定性检查（纯函数，零第三方依赖）。

单独拆出来的原因：``scorers.py`` 依赖 ``mlflow.genai``，没装完整 mlflow 时
一行都跑不了；而这几条判定是整个门禁的核心逻辑，必须**随时可验证**。
所以这里只做计算、返回 ``(value, rationale)``，由 scorer 负责包装成
``Feedback`` 挂到 trace 上。

同一个函数也被 ``selftest.py`` 直接调用 —— 判分逻辑的正确性不依赖
tracking server 是否在跑。
"""

from __future__ import annotations

from typing import Any


def quote_verified_ratio(outputs: dict[str, Any]) -> tuple[float, str]:
    """带引用的测试点中，原文逐字命中的比例。"""
    points = (outputs or {}).get("points") or []
    quoted = [p for p in points if p.get("source_quotes")]
    if not quoted:
        return 1.0, f"0/{len(points)} 个测试点带引用，本项跳过；可溯源率见 quote_coverage"
    verified = sum(1 for p in quoted if p.get("quote_status") == "verified")
    bad = [p.get("title") for p in quoted if p.get("quote_status") != "verified"][:3]
    rationale = f"{verified}/{len(quoted)} 个带引用测试点在原文中命中"
    if bad:
        rationale += f"；未命中示例：{bad}"
    return verified / len(quoted), rationale


def quote_coverage(outputs: dict[str, Any]) -> tuple[float, str]:
    """有多少测试点给出了原文依据。"""
    points = (outputs or {}).get("points") or []
    if not points:
        return 0.0, "没有产出测试点"
    quoted = sum(1 for p in points if p.get("source_quotes"))
    return quoted / len(points), f"{quoted}/{len(points)} 个测试点带原文引用"


def taxonomy_valid(outputs: dict[str, Any]) -> tuple[bool, str]:
    """枚举值是否落在白名单内（测试类别 / 设计方法 / 优先级）。"""
    from deeptutor.agents.testcase.models import (
        VALID_DESIGN_METHODS,
        VALID_PRIORITIES,
        VALID_TEST_CATEGORIES,
    )

    data = outputs or {}
    bad: list[str] = []
    for point in data.get("points") or []:
        title = point.get("title", "<untitled>")
        if str(point.get("test_category") or "") not in VALID_TEST_CATEGORIES:
            bad.append(f"point {title}: test_category={point.get('test_category')!r}")
        for method in point.get("design_methods") or []:
            if method not in VALID_DESIGN_METHODS:
                bad.append(f"point {title}: design_method={method!r}")
        if str(point.get("priority_suggested") or "") not in VALID_PRIORITIES:
            bad.append(f"point {title}: priority={point.get('priority_suggested')!r}")
    for case in data.get("cases") or []:
        title = case.get("title", "<untitled>")
        if str(case.get("design_method") or "") not in VALID_DESIGN_METHODS:
            bad.append(f"case {title}: design_method")
        if str(case.get("test_category") or "") not in VALID_TEST_CATEGORIES:
            bad.append(f"case {title}: test_category")
        if str(case.get("priority") or "") not in VALID_PRIORITIES:
            bad.append(f"case {title}: priority")
    return (not bad), ("枚举全部合法" if not bad else f"{len(bad)} 处越界：{bad[:5]}")


def case_schema_complete(outputs: dict[str, Any]) -> tuple[float, str]:
    """用例步骤是否可执行（每个 step 有 action 和预期结果）。"""
    cases = (outputs or {}).get("cases") or []
    if not cases:
        return 1.0, "本次为 analysis 模式，未生成用例，跳过"
    total = 0
    complete = 0
    problems: list[str] = []
    for case in cases:
        title = case.get("title", "<untitled>")
        steps = case.get("steps") or []
        if not steps:
            problems.append(f"{title}: 无用例步骤")
            continue
        for index, step in enumerate(steps, start=1):
            total += 1
            action = str(step.get("action") or "").strip()
            expected = str(step.get("expected") or "").strip()
            if action and expected:
                complete += 1
            else:
                problems.append(f"{title} step{index}: 缺 action/expected")
        issues = (case.get("metadata") or {}).get("issues") or []
        if issues:
            problems.append(f"{title}: {issues}")
    ratio = complete / total if total else 0.0
    rationale = f"{complete}/{total} 个步骤完整"
    if problems:
        rationale += f"；问题：{problems[:3]}"
    return ratio, rationale


def answer_nonempty(outputs: dict[str, Any]) -> tuple[bool, str]:
    answer = str((outputs or {}).get("answer") or "").strip()
    return bool(answer), ("有答案" if answer else "空答案")


def retrieval_grounded(outputs: dict[str, Any]) -> tuple[bool, str]:
    """答案有没有检索证据 —— 没有证据的 faithfulness 分数没有意义。"""
    contexts = (outputs or {}).get("retrieved_context") or []
    tools = (outputs or {}).get("tools") or []
    return bool(contexts), f"{len(contexts)} 段上下文；工具调用={tools}"
