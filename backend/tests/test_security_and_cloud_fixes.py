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


def test_groq_backend_reports_synthetic_logprobs_honestly(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test-groq-key")
    statuses = {b.id: b for b in inference.get_cloud_backends_status()}
    assert statuses["groq"].available is True
    assert statuses["groq"].supports_logprobs is False
    assert "synthetic" in statuses["groq"].details.lower()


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
