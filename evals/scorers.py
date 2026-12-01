"""MLflow GenAI scorers：确定性硬门禁 + LLM rubric 裁判。

分层理由（面试常问）：

- **确定性 scorer 不需要 LLM**，读的是 pipeline 自己的质量信号
  （``quote_status`` 来自服务端原文校验，``metadata.issues`` 来自用例装配）。
  能进 CI、能在没有 key 的机器上跑、失败信息可定位。
  实现放在 ``checks.py``（纯函数），这里只做 Feedback 包装 —— 判分逻辑
  因此可以脱离 tracking server 单测。
- **LLM 裁判只负责"好不好"**（覆盖度、可执行性），不负责"对不对"。
  偏软、有成本、有方差，所以只做观测或夜间门禁，不阻塞每次提交。

这条边界画错，评测就会变成"用模型给自己打分"。
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

from mlflow.entities import AssessmentSource, Feedback
from mlflow.genai.scorers import scorer

from evals import checks

SOURCE = AssessmentSource(source_type="CODE", source_id="potens-evals-v1")


def _fb(name: str, value: Any, rationale: str = "") -> Feedback:
    return Feedback(name=name, value=value, rationale=rationale, source=SOURCE)


# ---------------------------------------------------------------------------
# testcase suite —— 确定性（逻辑见 checks.py）
# ---------------------------------------------------------------------------


@scorer
def quote_verified_ratio(outputs: dict[str, Any]) -> Feedback:
    value, rationale = checks.quote_verified_ratio(outputs)
    return _fb("quote_verified_ratio", value, rationale)


@scorer
def quote_coverage(outputs: dict[str, Any]) -> Feedback:
    value, rationale = checks.quote_coverage(outputs)
    return _fb("quote_coverage", value, rationale)


@scorer
def taxonomy_valid(outputs: dict[str, Any]) -> Feedback:
    value, rationale = checks.taxonomy_valid(outputs)
    return _fb("taxonomy_valid", value, rationale)


@scorer
def case_schema_complete(outputs: dict[str, Any]) -> Feedback:
    value, rationale = checks.case_schema_complete(outputs)
    return _fb("case_schema_complete", value, rationale)


# ---------------------------------------------------------------------------
# chat suite —— 确定性
# ---------------------------------------------------------------------------


@scorer
def answer_nonempty(outputs: dict[str, Any]) -> Feedback:
    value, rationale = checks.answer_nonempty(outputs)
    return _fb("answer_nonempty", value, rationale)


@scorer
def retrieval_grounded(outputs: dict[str, Any]) -> Feedback:
    value, rationale = checks.retrieval_grounded(outputs)
    return _fb("retrieval_grounded", value, rationale)


# ---------------------------------------------------------------------------
# LLM 裁判 —— 覆盖度 / 可执行性
# ---------------------------------------------------------------------------

_JUDGE_SYSTEM = """你是测试设计评审专家。只输出 JSON，不要解释。
JSON 结构：{"score": 0.0-1.0 的小数, "reason": "一句话理由", "missing": ["遗漏点"]}"""


def _judge_config() -> dict[str, str]:
    return {
        "model": os.environ.get("POTENS_EVAL_JUDGE_MODEL", "gpt-4o-mini"),
        "base_url": os.environ.get("POTENS_EVAL_JUDGE_BASE_URL", ""),
        "api_key": os.environ.get("POTENS_EVAL_JUDGE_API_KEY")
        or os.environ.get("OPENAI_API_KEY", ""),
    }


def _parse_judge_json(text: str) -> dict[str, Any]:
    match = re.search(r"\{.*\}", text or "", re.S)
    if not match:
        return {"score": 0.0, "reason": f"裁判输出无法解析：{text[:120]}"}
    try:
        return json.loads(match.group(0))
    except json.JSONDecodeError:
        return {"score": 0.0, "reason": f"裁判输出非法 JSON：{text[:120]}"}


def _ask_judge(system: str, user: str) -> dict[str, Any]:
    """优先用 MLflow 原生 judge，失败回退到 OpenAI 兼容端点。

    原生路径的评分会作为 assessment 挂在 trace 上，UI 里可点开看；
    回退路径保证没有 gateway 配置时也能跑。两条路都失败返回 0 分并写明原因，
    不抛异常 —— 裁判挂了不能把确定性结果一起带走。
    """
    config = _judge_config()
    try:
        from mlflow.genai.judges import meets_guidelines

        feedback = meets_guidelines(
            name="judge",
            guidelines=f"{system}\n\n{user}",
            context={},
            model=f"openai:/{config['model']}",
        )
        return {
            "score": float(getattr(feedback, "value", 0) or 0),
            "reason": str(getattr(feedback, "rationale", "") or ""),
        }
    except Exception:  # noqa: BLE001 - 回退到直连
        pass

    if not config["api_key"]:
        return {"score": 0.0, "reason": "未配置 POTENS_EVAL_JUDGE_API_KEY / OPENAI_API_KEY"}

    try:
        from openai import OpenAI

        client = OpenAI(api_key=config["api_key"], base_url=config["base_url"] or None)
        response = client.chat.completions.create(
            model=config["model"],
            temperature=0.0,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        )
        return _parse_judge_json(response.choices[0].message.content or "")
    except Exception as exc:  # noqa: BLE001
        return {"score": 0.0, "reason": f"裁判调用失败：{type(exc).__name__}: {exc}"}


@scorer
def coverage_judge(
    inputs: dict[str, Any], outputs: dict[str, Any], expectations: dict[str, Any]
) -> Feedback:
    """需求里的关键点，有没有被生成的测试点覆盖到。"""
    expected = (expectations or {}).get("expected_coverage") or []
    if not expected:
        return _fb("coverage_judge", 1.0, "无期望覆盖项，跳过")
    rendered = str((outputs or {}).get("rendered") or "")[:12000]
    user = (
        f"需求：\n{inputs.get('requirement_text', '')[:4000]}\n\n"
        "必须覆盖的关键点：\n- " + "\n- ".join(map(str, expected)) + "\n\n"
        f"生成的测试设计：\n{rendered}\n\n"
        "请评估覆盖度：关键点是否都有对应测试点/用例，遗漏了哪些。"
    )
    verdict = _ask_judge(_JUDGE_SYSTEM, user)
    rationale = str(verdict.get("reason") or "")
    if verdict.get("missing"):
        rationale += f"；遗漏：{verdict['missing']}"
    return _fb("coverage_judge", float(verdict.get("score") or 0.0), rationale)


@scorer
def executability_judge(inputs: dict[str, Any], outputs: dict[str, Any]) -> Feedback:
    """生成的用例换个人能不能照着执行。"""
    rendered = str((outputs or {}).get("rendered") or "")[:12000]
    if not rendered.strip():
        return _fb("executability_judge", 0.0, "没有产出")
    user = (
        f"需求：\n{inputs.get('requirement_text', '')[:3000]}\n\n"
        f"测试设计：\n{rendered}\n\n"
        "评估可执行性：步骤是否有具体操作与数据、预期结果是否可判定、"
        "是否存在'验证功能正常'这类无法执行的表述。"
    )
    verdict = _ask_judge(_JUDGE_SYSTEM, user)
    return _fb(
        "executability_judge",
        float(verdict.get("score") or 0.0),
        str(verdict.get("reason") or ""),
    )


# ---------------------------------------------------------------------------
# 组合
# ---------------------------------------------------------------------------

DETERMINISTIC_TESTCASE = [
    quote_verified_ratio,
    quote_coverage,
    taxonomy_valid,
    case_schema_complete,
]
DETERMINISTIC_CHAT = [answer_nonempty, retrieval_grounded]
LLM_TESTCASE = [coverage_judge, executability_judge]

#: CI 门禁只看这些键；裁判分数不进门禁（理由见 README「四」）
GATES: dict[str, dict[str, float]] = {
    "testcase": {
        "quote_verified_ratio": 0.80,
        "taxonomy_valid": 1.0,
        "case_schema_complete": 0.95,
    },
    "chat": {
        "answer_nonempty": 1.0,
        "retrieval_grounded": 1.0,
    },
}
