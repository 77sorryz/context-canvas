from __future__ import annotations

import json
import httpx
import pytest
from fastapi.testclient import TestClient

from app import inference
from app.attribution import compute_leave_one_out_attribution
from app.eval_engine import build_default_eval_suite, run_eval_matrix
from app.main import app, build_sample_graph
from app.radix_cache import RadixKVCache
from app.schemas import EvalTarget


def _parse_sse(body: str):
    events = []
    for block in body.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = "message"
        data_raw = ""
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_raw = line[5:].strip()
        if data_raw:
            events.append((event_name, json.loads(data_raw)))
    return events


def test_gemini_model_validation_blocks_path_injection(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    assert inference._resolve_cloud_provider("gemini-2.5-flash", explicit_only=True) == (
        "gemini",
        "gemini-2.5-flash",
    )
    for bad in (
        "gemini/../secret",
        "gemini-2.5-flash?key=evil",
        "gemini-2.5-flash#frag",
        "gemini/v1/other",
    ):
        assert inference._resolve_cloud_provider(bad, explicit_only=True) is None


def test_groq_backend_reports_logprobs_capability_accurately(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test-groq-key")
    statuses = {b.id: b for b in inference.get_cloud_backends_status()}
    assert statuses["groq"].available is True
    assert statuses["groq"].supports_logprobs is True
    assert "synthetic" in statuses["groq"].details.lower()


@pytest.mark.anyio
async def test_groq_stream_parses_native_logprobs_and_retries_without_on_400(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test-groq-key")
    seen_payloads = []

    async def groq_native_handler(request: httpx.Request) -> httpx.Response:
        seen_payloads.append(json.loads(request.content.decode("utf-8")))
        sse = (
            'data: {"choices":[{"delta":{"content":"Yes"},"logprobs":{"content":[{"token":"Yes","logprob":-0.05,"top_logprobs":[{"token":"No","logprob":-3.0}]}]}}]}\n\n'
            "data: [DONE]\n\n"
        )
        return httpx.Response(200, text=sse)

    sink = []
    async with httpx.AsyncClient(transport=httpx.MockTransport(groq_native_handler)) as client:
        chunks = [
            item
            async for item in inference._stream_cloud_tokens(
                provider="groq",
                cloud_model="llama-3.3-70b-versatile",
                prompt="ok?",
                temperature=0.1,
                top_p=0.9,
                cloud_client=client,
                logprobs=True,
                top_logprobs=2,
                logprob_sink=sink,
            )
        ]
    assert seen_payloads[0]["logprobs"] is True
    assert chunks == [("Yes", None)]
    assert sink[0] is not None
    assert sink[0]["logprobs_source"] == "native"
    assert sink[0]["top_alternatives"][0]["token"] == "No"

    # Retry without logprobs on HTTP 400
    retry_payloads = []

    async def groq_400_then_ok(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        retry_payloads.append(body)
        if body.get("logprobs"):
            return httpx.Response(400, text='{"error":"logprobs unsupported"}')
        return httpx.Response(200, text='data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')

    sink2 = []
    async with httpx.AsyncClient(transport=httpx.MockTransport(groq_400_then_ok)) as client:
        chunks2 = [
            item
            async for item in inference._stream_cloud_tokens(
                provider="groq",
                cloud_model="llama-3.3-70b-versatile",
                prompt="ok?",
                temperature=0.1,
                top_p=0.9,
                cloud_client=client,
                logprobs=True,
                top_logprobs=2,
                logprob_sink=sink2,
            )
        ]
    assert len(retry_payloads) == 2
    assert "logprobs" not in retry_payloads[1]
    assert chunks2 == [("OK", None)]
    assert sink2 == [None]


def test_radix_cache_isolates_different_models():
    cache = RadixKVCache()
    first = cache.insert_or_match(
        "System directive: answer concisely about RBI circular.",
        branch_id="main",
        model="llama3.2:1b",
    )
    second = cache.insert_or_match(
        "System directive: answer concisely about RBI circular.",
        branch_id="main",
        model="gemini-2.5-flash",
    )
    assert first.cache_hit is False
    assert second.cache_hit is False
    assert second.prefix_tokens_reused == 0


def test_cloud_midstream_failure_does_not_fall_through_to_ollama(tmp_path, monkeypatch):
    monkeypatch.setenv("LOOM_DB_PATH", str(tmp_path / "cloud_midstream.db"))
    monkeypatch.setenv("LOOM_MOCK_TOKEN_DELAY_MS", "0")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    ollama_called = False

    async def ollama_handler(_request: httpx.Request):
        nonlocal ollama_called
        ollama_called = True
        return httpx.Response(200, text=json.dumps({"response": "WRONG", "done": True}) + "\n")

    async def broken_cloud_stream(**_kwargs):
        yield "Partial cloud answer ", None
        yield "", "Gemini HTTP 500: upstream error"

    monkeypatch.setattr(inference, "_stream_cloud_tokens", broken_cloud_stream)

    for attr in ("ledger", "ollama_client", "_owns_ollama_client", "radix_cache"):
        if hasattr(app.state, attr):
            delattr(app.state, attr)

    app.state.ollama_client = httpx.AsyncClient(
        base_url="http://mock-ollama.local",
        transport=httpx.MockTransport(ollama_handler),
    )
    app.state._owns_ollama_client = False

    try:
        with TestClient(app) as client:
            res = client.post(
                "/api/inference/stream",
                json={"prompt": "Summarize RBI rules", "model": "gemini-2.5-flash"},
            )
        assert res.status_code == 200
        assert ollama_called is False
        events = _parse_sse(res.text)
        tokens = [d for name, d in events if name == "token"]
        done = [d for name, d in events if name == "done"][0]
        assert done["inference_mode"] == "fallback"
        assert "Gemini stream interrupted mid-response" in done["fallback_reason"]
        assert done["output"] == "".join(t["token"] for t in tokens)
        assert done["output"].startswith("Partial cloud answer ")
    finally:
        for attr in ("ledger", "ollama_client", "_owns_ollama_client", "radix_cache"):
            if hasattr(app.state, attr):
                delattr(app.state, attr)


@pytest.mark.anyio
async def test_attribution_and_eval_preserve_cloud_inference_mode(monkeypatch):
    sample = build_sample_graph()
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    async def fake_cloud_completion(**kwargs):
        prompt = kwargs.get("prompt", "")
        if "6 hours" in prompt:
            return "Report cyber security incidents to CERT-In and RBI within 6 hours.", None
        return "No deadline found in remaining context.", None

    monkeypatch.setattr(inference, "_generate_cloud_completion", fake_cloud_completion)

    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: (_ for _ in ()).throw(httpx.ConnectError("offline")))) as client:
        attr_res = await compute_leave_one_out_attribution(
            nodes=sample.nodes,
            edges=sample.edges,
            target_id="node_llm_1",
            ollama_client=client,
            model="gemini-2.5-flash",
        )
        assert attr_res.inference_mode == "gemini"
        assert attr_res.fallback_reason is None

        suite = build_default_eval_suite()
        target = EvalTarget(id="live_canvas", kind="live_canvas", label="Live (main)")
        eval_res = await run_eval_matrix(
            suite=suite,
            targets=[target],
            target_graphs={target.id: (sample.nodes, sample.edges, None, "main")},
            ollama_client=client,
            model_override="gemini-2.5-flash",
        )
        assert eval_res.inference_mode == "gemini"
        assert eval_res.target_summaries[0].inference_mode == "gemini"


def test_workspace_isolation_cascade_delete_and_safe_regex(tmp_path, monkeypatch):
    from app.eval_engine import evaluate_assertion
    from app.schemas import EvalAssertion

    monkeypatch.setenv("LOOM_DB_PATH", str(tmp_path / "isolation.db"))
    monkeypatch.setenv("LOOM_RATE_LIMIT_PER_MIN", "0")
    for attr in ("ledger", "ollama_client", "_owns_ollama_client", "cloud_client", "_owns_cloud_client", "radix_cache"):
        if hasattr(app.state, attr):
            delattr(app.state, attr)

    # ReDoS pattern rejected cleanly
    bad_assertion = EvalAssertion(
        id="a_redos",
        type="regex",
        label="Unsafe",
        value=r"(a+)+$",
        weight=1.0,
    )
    res_assert = evaluate_assertion(bad_assertion, "a" * 30 + "!", 10)
    assert res_assert.passed is False
    assert res_assert.actual == "unsafe regex"

    sample = build_sample_graph().model_dump()
    with TestClient(app) as client:
        # Cross-workspace snapshot overwrite rejected with 403
        created = client.post(
            "/api/snapshots",
            json={
                "workspace_id": "ws_alpha",
                "snapshot_id": "snap_shared_id",
                "branch_name": "main",
                "nodes": sample["nodes"],
                "edges": sample["edges"],
            },
        )
        assert created.status_code == 200

        blocked = client.post(
            "/api/snapshots",
            json={
                "workspace_id": "ws_beta",
                "snapshot_id": "snap_shared_id",
                "branch_name": "main",
                "nodes": sample["nodes"],
                "edges": sample["edges"],
            },
        )
        assert blocked.status_code == 403
        assert client.get("/api/snapshots/snap_shared_id", params={"workspace_id": "ws_beta"}).status_code == 404
        assert client.get("/api/snapshots/snap_shared_id", params={"workspace_id": "ws_alpha"}).status_code == 200

        # Invalid suite rejected at create time
        bad_suite = client.post(
            "/api/evals/suites",
            json={
                "workspace_id": "ws_alpha",
                "name": "Bad Suite",
                "cases": [
                    {
                        "id": "c1",
                        "name": "Bad Regex",
                        "assertions": [{"id": "a1", "type": "regex", "label": "ReDoS", "value": "(a+)+$"}],
                    }
                ],
            },
        )
        assert bad_suite.status_code == 400

        # Deleting a valid suite cascades to its eval runs
        good_suite = client.post(
            "/api/evals/suites",
            json={
                "workspace_id": "ws_alpha",
                "suite_id": "suite_cascade_1",
                "name": "Cascade Suite",
                "cases": [
                    {
                        "id": "c1",
                        "name": "Check",
                        "assertions": [{"id": "a1", "type": "contains", "label": "Has 6", "value": "6"}],
                    }
                ],
            },
        )
        assert good_suite.status_code == 200
        run_res = client.post(
            "/api/evals/run",
            json={
                "workspace_id": "ws_alpha",
                "suite_id": "suite_cascade_1",
                "targets": [{"id": "live", "kind": "live_canvas", "label": "Live"}],
                "live_nodes": sample["nodes"],
                "live_edges": sample["edges"],
            },
        )
        assert run_res.status_code == 200
        run_id = run_res.json()["run_id"]
        assert client.delete("/api/evals/suites/suite_cascade_1", params={"workspace_id": "ws_alpha"}).status_code == 200
        assert client.get(f"/api/evals/runs/{run_id}").status_code == 404

        # Optional per-IP rate limiting returns 429
        from app.main import _RATE_LIMIT_BUCKETS
        _RATE_LIMIT_BUCKETS.clear()
        monkeypatch.setenv("LOOM_RATE_LIMIT_PER_MIN", "1")
        monkeypatch.setenv("LOOM_MOCK_TOKEN_DELAY_MS", "0")
        r_ok = client.post("/api/inference/stream", json={"prompt": "hi"})
        assert r_ok.status_code == 200
        r_429 = client.post("/api/inference/stream", json={"prompt": "hi again"})
        assert r_429.status_code == 429
        _RATE_LIMIT_BUCKETS.clear()

