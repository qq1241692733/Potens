"""Tests for the read side of the observability stack.

The pure part (normalisation and aggregation) runs anywhere.  The integration
part talks to a real MLflow server and is skipped unless one is configured:

    MLFLOW_TEST_UPSTREAM=http://127.0.0.1:5055 pytest -m integration
"""

from __future__ import annotations

import json
import os
import time

import pytest

from deeptutor.services.observability import client as mlflow


def _search_item(**overrides):
    item = {
        "trace_id": "tr-abc",
        "trace_location": {"type": "MLFLOW_EXPERIMENT", "mlflow_experiment": {"experiment_id": "3"}},
        "request_time": "2026-11-29T01:02:03.456Z",
        "execution_duration": "1.25s",
        "state": "OK",
        "request_preview": '{"messages": [{"role": "user", "content": "hi"}]}',
        "response_preview": '{"text": "hello"}',
        "trace_metadata": {
            "mlflow.trace.user": "alice",
            "mlflow.trace.session": "sess-1",
            "mlflow.trace.tokenUsage": json.dumps(
                {"input_tokens": 12, "output_tokens": 34, "total_tokens": 46}
            ),
        },
        "tags": {
            "potens_user": "alice",
            "potens_user_id": "u_alice",
            "potens_role": "user",
            "potens_session": "sess-1",
            "potens_turn": "turn-9",
            "mlflow.traceName": "chat",
            "mlflow.artifactLocation": "mlflow-artifacts:/3/...",
        },
    }
    item.update(overrides)
    return item


def test_normalize_trace_maps_every_field_the_page_uses():
    trace = mlflow.normalize_trace(_search_item())
    assert trace["trace_id"] == "tr-abc"
    assert trace["user"] == "alice"
    assert trace["user_id"] == "u_alice"
    assert trace["session_id"] == "sess-1"
    assert trace["turn_id"] == "turn-9"
    assert trace["state"] == "OK"
    assert trace["duration_ms"] == pytest.approx(1250.0)
    assert trace["tokens"] == {"input": 12, "output": 34, "total": 46}
    assert trace["timestamp_ms"] is not None
    assert "hi" in trace["input_preview"]
    # artifact tags are noise in the UI
    assert "mlflow.artifactLocation" not in trace["tags"]


def test_normalize_trace_survives_v2_shapes():
    trace = mlflow.normalize_trace(
        {
            "trace_info": {
                "trace_id": "tr-v2",
                "request_time": 1764000000000,
                "execution_duration": 87,
                "state": "ERROR",
                "tags": [{"key": "potens_user", "value": "bob"}],
            }
        }
    )
    assert trace["trace_id"] == "tr-v2"
    assert trace["user"] == "bob"
    assert trace["duration_ms"] == 87.0
    assert trace["state"] == "ERROR"


def test_summarize_aggregates_calls_tokens_and_series():
    items = [
        mlflow.normalize_trace(_search_item(trace_id="tr-1")),
        mlflow.normalize_trace(_search_item(trace_id="tr-2", state="ERROR")),
        mlflow.normalize_trace(_search_item(trace_id="tr-3")),
    ]
    summary = mlflow.summarize(items)
    assert summary["calls"] == 3
    assert summary["errors"] == 1
    assert summary["error_rate"] == pytest.approx(0.3333, abs=1e-3)
    assert summary["tokens_total"] == 138
    assert summary["latency_avg_ms"] == pytest.approx(1250.0)
    assert summary["series"][0]["date"] == "2026-11-29"
    assert summary["accounts"][0] == {"user": "alice", "calls": 3}


def test_summarize_empty_is_safe():
    summary = mlflow.summarize([])
    assert summary["calls"] == 0
    assert summary["latency_avg_ms"] is None
    assert summary["series"] == []


def test_owner_filter_is_escaped():
    assert mlflow.owner_filter("alice") == 'tags.potens_user = "alice"'
    assert mlflow.owner_filter('we"ird') == 'tags.potens_user = "we\\"ird"'


def test_normalize_span_flattens_otlp_attributes():
    span = {
        "span_id": "span-2",
        "parent_span_id": "span-1",
        "name": "chat.completions",
        "start_time_unix_nano": 1_000_000_000,
        "end_time_unix_nano": 1_500_000_000,
        "attributes": [
            {"key": "mlflow.spanType", "value": {"string_value": "LLM"}},
            {"key": "mlflow.spanInputs", "value": {"string_value": '{"prompt": "hi"}'}},
            {"key": "mlflow.spanOutputs", "value": {"kvlist_value": {"values": [
                {"key": "text", "value": {"string_value": "hello"}}
            ]}}},
            {"key": "gen_ai.request.model", "value": {"string_value": "deepseek-chat"}},
        ],
        "status": {"code": "STATUS_CODE_OK"},
    }
    normalized = mlflow.normalize_span(span)
    assert normalized["type"] == "LLM"
    assert normalized["duration_ms"] == pytest.approx(500.0)
    assert normalized["model"] == "deepseek-chat"
    assert "prompt" in normalized["inputs"]
    assert "hello" in normalized["outputs"]


def test_depth_is_computed_from_parent_links():
    spans = [
        {"span_id": "a", "parent_id": "", "name": "root"},
        {"span_id": "b", "parent_id": "a", "name": "child"},
        {"span_id": "c", "parent_id": "b", "name": "grandchild"},
    ]
    depths = {span["span_id"]: span["depth"] for span in mlflow._with_depth(spans)}
    assert depths == {"a": 0, "b": 1, "c": 2}


def test_settings_snapshot_reports_disabled_without_env(monkeypatch):
    for key in ("DEEPTUTOR_MLFLOW_SERVER_URL", "DEEPTUTOR_MLFLOW_INTERNAL_URL", "MLFLOW_TRACKING_URI"):
        monkeypatch.delenv(key, raising=False)
    snapshot = mlflow.settings_snapshot()
    assert snapshot["enabled"] is False


# ---------------------------------------------------------------------------
# Integration (needs a running MLflow)
# ---------------------------------------------------------------------------


@pytest.mark.integration
@pytest.mark.asyncio
async def test_search_and_fetch_against_real_server(monkeypatch):
    upstream = os.environ.get("MLFLOW_TEST_UPSTREAM", "")
    if not upstream:
        pytest.skip("set MLFLOW_TEST_UPSTREAM to run this integration test")

    monkeypatch.setenv("DEEPTUTOR_MLFLOW_SERVER_URL", upstream)
    experiment = f"potens-pytest-{int(time.time())}"
    monkeypatch.setenv("POTENS_MLFLOW_EXPERIMENT", experiment)
    mlflow._EXPERIMENT_CACHE.update({"name": "", "id": None, "checked_at": 0.0})

    import mlflow as mlflow_sdk

    mlflow_sdk.set_tracking_uri(upstream)
    mlflow_sdk.set_experiment(experiment)
    with mlflow_sdk.start_span(name="pytest-call") as span:
        span.set_inputs({"q": "hello"})
        span.set_outputs({"a": "ok"})
        trace_id = span.trace_id
    mlflow_sdk.flush_trace_async_logging()

    # Tag the trace the way the production hook would.
    import httpx

    httpx.patch(
        f"{upstream}/api/3.0/mlflow/traces/{trace_id}/tags",
        json={"key": "potens_user", "value": "alice"},
        trust_env=False,
    ).raise_for_status()

    traces, _ = await mlflow.search_traces(username="alice", days=1, limit=50)
    assert any(t["trace_id"] == trace_id for t in traces)

    detail = await mlflow.get_trace(trace_id, username="alice")
    assert detail is not None
    assert detail["spans"], "spans must come back with the trace"
    assert detail["spans"][0]["depth"] == 0

    # Another account must not get it.
    assert await mlflow.get_trace(trace_id, username="bob") is None
    # An admin (username=None) may.
    assert await mlflow.get_trace(trace_id, username=None) is not None
