"""被测应用适配层：把评测数据集的一行变成 ``outputs``。

设计要点（也是面试要讲的）：

1. **不经过 HTTP 层**。评测要回答"agent 本身答得好不好"，如果串上 FastAPI
   和 WebSocket，失败原因会混进网络/会话层噪声。这里直接调用 pipeline，
   和 ``api/routers/testcase.py`` 的 direct 模式同一入口。
2. **不做任何校验**。``quote_status`` / ``metadata.issues`` 是 pipeline 自己
   的产物，评测只读取、不重算 —— 否则等于用被测对象的实现给自己打分。
3. **每个样本一个 trace**。``mlflow.update_current_trace`` 打上 item_id，
   UI 里能按用例名找回原始执行过程。
"""

from __future__ import annotations

import asyncio
import threading
from typing import Any

RAG_TOOL_NAME = "rag"


def _run(coro):
    """在同步 predict_fn 里驱动 async pipeline。

    MLflow 的 ``predict_fn`` 是同步调用；pytest/notebook 里可能已有事件循环，
    此时另起线程跑独立 loop，避免 ``asyncio.run() cannot be called from a
    running event loop``。
    """
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)

    box: dict[str, Any] = {}

    def _worker() -> None:
        try:
            box["value"] = asyncio.run(coro)
        except BaseException as exc:  # noqa: BLE001 - 原样抛回调用线程
            box["error"] = exc

    thread = threading.Thread(target=_worker, daemon=True)
    thread.start()
    thread.join()
    if "error" in box:
        raise box["error"]
    return box["value"]


async def _drain(bus: Any, sink: list) -> None:
    async for event in bus.subscribe():
        sink.append(event)


def _tag_trace(**tags: str) -> None:
    """给当前 trace 打标签；没有激活的 trace 时静默跳过。"""
    try:
        import mlflow

        mlflow.update_current_trace(tags={k: v for k, v in tags.items() if v})
    except Exception:  # noqa: BLE001 - 埋点不允许影响评测本身
        pass


def _render_testcase(
    *, overview: str, scenarios: list, points: list, cases: list
) -> str:
    import json

    parts: list[str] = []
    if overview:
        parts.append(f"## 需求分析\n{overview}")
    if scenarios:
        parts.append("## 测试场景\n" + json.dumps(scenarios, ensure_ascii=False, indent=2))
    if points:
        parts.append("## 测试点\n" + json.dumps(points, ensure_ascii=False, indent=2))
    if cases:
        parts.append("## 测试用例\n" + json.dumps(cases, ensure_ascii=False, indent=2))
    return "\n\n".join(parts)


def predict_testcase(inputs: dict[str, Any]) -> dict[str, Any]:
    """requirement_text -> test points / cases（不需要知识库）。"""
    from deeptutor.agents.testcase.pipeline import TestCasePipeline
    from deeptutor.core.context import UnifiedContext
    from deeptutor.runtime.stream_bus import StreamBus

    language = str(inputs.get("language") or "zh")
    mode = str(inputs.get("mode") or "analysis")
    num = int(inputs.get("num_cases") or 5)
    objective = str(inputs.get("objective") or "")
    requirement = str(inputs.get("requirement_text") or "")
    item_id = str(inputs.get("item_id") or "item")

    async def _once() -> dict[str, Any]:
        bus = StreamBus()
        events: list = []
        collector = asyncio.create_task(_drain(bus, events))
        context = UnifiedContext(
            session_id=f"eval-{item_id}",
            user_message=objective,
            language=language,
            metadata={"turn_id": f"eval-{item_id}", "eval": True},
        )
        pipeline = TestCasePipeline(language=language, kb_names=[], enabled_tools=[])
        try:
            if mode == "full":
                result = await pipeline.run(
                    context=context,
                    objective=objective,
                    source_briefing=requirement,
                    num_cases=num,
                    stream=bus,
                )
                batch = result.get("analysis_batch") or {}
                points = list(batch.get("points") or [])
                scenarios = list(batch.get("scenarios") or [])
                cases = list((result.get("summary") or {}).get("results") or [])
            else:
                result = await pipeline.run_analysis(
                    context=context,
                    objective=objective,
                    source_briefing=requirement,
                    num_points=num,
                    stream=bus,
                )
                points = list(result.get("points") or [])
                scenarios = list(result.get("scenarios") or [])
                cases = []
            overview = str(result.get("overview") or "")
            relevance = dict(result.get("relevance") or {})
        finally:
            await bus.close()
            await collector

        return {
            "mode": mode,
            "item_id": item_id,
            "overview": overview,
            "scenarios": scenarios,
            "points": points,
            "cases": cases,
            "relevance": relevance,
            "point_count": len(points),
            "case_count": len(cases),
            "rendered": _render_testcase(
                overview=overview, scenarios=scenarios, points=points, cases=cases
            ),
            "event_count": len(events),
        }

    output = _run(_once())
    _tag_trace(**{"eval.item_id": item_id, "eval.suite": "testcase", "eval.mode": mode})
    return output


def predict_chat(inputs: dict[str, Any]) -> dict[str, Any]:
    """问题 -> 答案 + 检索上下文（需要 eval_kb 已建索引）。

    这条链路比 testcase 重：依赖知识库、依赖模型。默认不跑，
    ``--suite chat`` 才启用（见 README「为什么 chat 需要额外准备」）。
    """
    from deeptutor.agents.chat.agentic_pipeline import AgenticChatPipeline
    from deeptutor.core.context import UnifiedContext
    from deeptutor.core.stream import StreamEventType
    from deeptutor.runtime.stream_bus import StreamBus

    language = str(inputs.get("language") or "en")
    question = str(inputs.get("question") or "")
    kb = str(inputs.get("kb") or "eval_kb")
    item_id = str(inputs.get("item_id") or "item")

    async def _once() -> dict[str, Any]:
        bus = StreamBus()
        events: list = []
        collector = asyncio.create_task(_drain(bus, events))
        context = UnifiedContext(
            session_id=f"eval-{item_id}",
            user_message=question,
            language=language,
            knowledge_bases=[kb],
            enabled_tools=[],
            metadata={"turn_id": f"eval-{item_id}", "eval": True},
        )
        try:
            payload = await AgenticChatPipeline(language=language).run(context, bus)
        finally:
            await bus.close()
            await collector

        content = [
            e.content for e in events
            if e.type == StreamEventType.CONTENT and e.content
        ]
        answer = str((payload or {}).get("responses") or "").strip() or "".join(content).strip()
        tools = [e.content for e in events if e.type == StreamEventType.TOOL_CALL and e.content]

        contexts: list[str] = []
        for event in events:
            if event.type != StreamEventType.SOURCES:
                continue
            for src in (event.metadata or {}).get("sources") or []:
                text = str((src or {}).get("content") or "").strip()
                if text and (src or {}).get("type") == RAG_TOOL_NAME:
                    contexts.append(text)
        if not contexts:
            for event in events:
                if (
                    event.type == StreamEventType.TOOL_RESULT
                    and (event.metadata or {}).get("tool") == RAG_TOOL_NAME
                    and event.content
                ):
                    contexts.append(str(event.content))
        fallback = (context.runtime.model_turn or {}).get("messages") or []
        if not contexts:
            contexts = [
                str(m["content"]) for m in fallback
                if m.get("role") == "tool" and m.get("content")
            ]

        return {
            "item_id": item_id,
            "answer": answer,
            "retrieved_context": contexts,
            "tools": tools,
            "completed": bool((payload or {}).get("completed", True)),
            "rendered": answer,
        }

    output = _run(_once())
    _tag_trace(**{"eval.item_id": item_id, "eval.suite": "chat"})
    return output


def predict(**inputs: Any) -> dict[str, Any]:
    """按 ``inputs.suite`` 分派，供 ``mlflow.genai.evaluate(predict_fn=...)`` 使用。

    ``mlflow.genai.evaluate`` 会把数据行的 ``inputs`` 字典**展开成关键字参数**
    传给 predict_fn，所以这里必须收 ``**inputs``，不能收单个 dict ——
    写成 ``def predict(inputs)`` 会在第一行数据上直接 TypeError。
    """
    suite = str(inputs.get("suite") or "testcase")
    if suite == "chat":
        return predict_chat(inputs)
    return predict_testcase(inputs)
