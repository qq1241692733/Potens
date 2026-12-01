"""判分逻辑自测 —— 不需要 MLflow、不需要 key、不需要 tracking server。

    python -m evals.selftest

为什么要有这个：门禁的核心是"这几条判定是否可信"。如果验证它必须先起一套
观测栈，那没人会在改判定逻辑后真的去验证。这里用构造数据把边界情况钉死，
包括**最容易骗过评测的那种**：测试点全都不给引用时，
``quote_verified_ratio`` 会是 1.0（无引用可校验），必须靠
``quote_coverage`` 才能抓出来。
"""

from __future__ import annotations

from typing import Any, Callable

from evals import checks


def _point(**overrides: Any) -> dict[str, Any]:
    from deeptutor.agents.testcase.models import (
        VALID_DESIGN_METHODS,
        VALID_PRIORITIES,
        VALID_TEST_CATEGORIES,
    )

    point = {
        "title": "正常点",
        "test_category": next(iter(VALID_TEST_CATEGORIES)),
        "design_methods": [next(iter(VALID_DESIGN_METHODS))],
        "priority_suggested": next(iter(VALID_PRIORITIES)),
        "source_quotes": [{"text": "原文", "match": "exact"}],
        "quote_status": "verified",
    }
    point.update(overrides)
    return point


def _case(**overrides: Any) -> dict[str, Any]:
    from deeptutor.agents.testcase.models import (
        VALID_DESIGN_METHODS,
        VALID_PRIORITIES,
        VALID_TEST_CATEGORIES,
    )

    case = {
        "title": "正常用例",
        "design_method": next(iter(VALID_DESIGN_METHODS)),
        "test_category": next(iter(VALID_TEST_CATEGORIES)),
        "priority": next(iter(VALID_PRIORITIES)),
        "steps": [{"action": "输入正确密码", "expected": "返回 200"}],
        "metadata": {"issues": []},
    }
    case.update(overrides)
    return case


CASES: list[tuple[str, Callable[[], None]]] = []


def case(name: str):
    def register(fn: Callable[[], None]) -> Callable[[], None]:
        CASES.append((name, fn))
        return fn

    return register


@case("全部引用命中 → 1.0")
def _all_verified() -> None:
    value, _ = checks.quote_verified_ratio({"points": [_point(), _point()]})
    assert value == 1.0, value


@case("一半引用未命中 → 0.5")
def _half_verified() -> None:
    points = [
        _point(),
        _point(title="编造引用", quote_status="unverified"),
    ]
    value, rationale = checks.quote_verified_ratio({"points": points})
    assert value == 0.5, value
    assert "1/2" in rationale


@case("全都不引用：ratio 满分但 coverage 归零（关键边界）")
def _no_quotes() -> None:
    points = [_point(source_quotes=[], quote_status=None) for _ in range(3)]
    ratio, _ = checks.quote_verified_ratio({"points": points})
    coverage, _ = checks.quote_coverage({"points": points})
    assert ratio == 1.0, "无引用时 ratio 应跳过为 1.0"
    assert coverage == 0.0, "coverage 必须把这个漏洞抓出来"


@case("枚举越界被识别")
def _bad_taxonomy() -> None:
    ok, _ = checks.taxonomy_valid({"points": [_point()], "cases": [_case()]})
    assert ok is True
    bad, rationale = checks.taxonomy_valid(
        {"points": [_point(test_category="随便写的类别")], "cases": []}
    )
    assert bad is False
    assert "越界" in rationale


@case("步骤缺预期结果 → 完整率 0.5")
def _incomplete_steps() -> None:
    cases = [
        _case(steps=[{"action": "a", "expected": "b"}, {"action": "c", "expected": ""}]),
    ]
    value, rationale = checks.case_schema_complete({"cases": cases})
    assert value == 0.5, value
    assert "1/2" in rationale


@case("analysis 模式无用例 → 不拖累均值")
def _analysis_mode() -> None:
    value, _ = checks.case_schema_complete({"cases": []})
    assert value == 1.0


@case("用例 metadata.issues 非空 → 扣分")
def _issues() -> None:
    cases = [_case(metadata={"issues": ["缺少前置条件"]})]
    value, rationale = checks.case_schema_complete({"cases": cases})
    assert value == 1.0 and "缺少前置条件" in rationale, (value, rationale)


@case("空答案 / 无检索证据被识别")
def _chat() -> None:
    assert checks.answer_nonempty({"answer": "  "})[0] is False
    assert checks.answer_nonempty({"answer": "有内容"})[0] is True
    assert checks.retrieval_grounded({"retrieved_context": []})[0] is False
    assert checks.retrieval_grounded({"retrieved_context": ["片段"]})[0] is True


def main() -> int:
    failed = 0
    for name, fn in CASES:
        try:
            fn()
        except AssertionError as exc:
            failed += 1
            print(f"  FAIL  {name}: {exc}")
        else:
            print(f"  ok    {name}")
    print(f"\n{len(CASES) - failed}/{len(CASES)} 通过")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
