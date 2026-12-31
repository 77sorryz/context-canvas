from __future__ import annotations

from app.diff_engine import compute_snapshot_diff
from app.graph_compiler import DAGCompiler
from app.radix_cache import RadixKVCache
from app.schemas import CanvasEdge, CanvasNode, Position


def test_radix_cache_preserves_prefix_id_on_split_and_evicts_lru():
    cache = RadixKVCache(max_nodes=4)
    first = cache.insert_or_match(
        "Shared system directive for compliance reporting 6h.",
        branch_id="main",
        model="llama3.2:1b",
    )
    second = cache.insert_or_match(
        "Shared system directive for compliance reporting 24h.",
        branch_id="alt",
        model="llama3.2:1b",
    )
    assert second.cache_hit is True
    # Splitting preserves the original kv_cache_id on the shared prefix node
    tree = cache.get_tree()
    shared_node = next(n for n in tree.nodes if n.kv_cache_id == first.kv_cache_id)
    assert "Shared" in shared_node.preview or shared_node.label.startswith("Shared Prefix")
    assert shared_node.token_count >= 6

    # Adding more distinct branches triggers bounded LRU eviction while protecting root
    for i in range(6):
        cache.insert_or_match(f"Completely unique prompt {i} zeta.", branch_id=f"b{i}", model="llama3.2:1b")
    bounded_tree = cache.get_tree()
    assert bounded_tree.stats.total_nodes <= 4
    assert any(n.node_id == "radix_root" for n in bounded_tree.nodes)


def test_dag_compiler_picks_first_runner_orders_spatially_and_coerces_bad_types():
    nodes = [
        CanvasNode(
            id="ctx_bottom",
            type="context_chunk",
            position=Position(x=0, y=300),
            data={"title": "Bottom", "content": "Second evidence.", "token_count": "not-a-number"},
        ),
        CanvasNode(
            id="ctx_top",
            type="context_chunk",
            position=Position(x=0, y=50),
            data={"title": "Top", "content": "First evidence.", "token_count": -5},
        ),
        CanvasNode(
            id="llm_a",
            type="llm_runner",
            position=Position(x=400, y=100),
            data={"title": "Runner A"},
        ),
        CanvasNode(
            id="llm_b",
            type="llm_runner",
            position=Position(x=400, y=350),
            data={"title": "Runner B"},
        ),
    ]
    edges = [
        CanvasEdge(id="e1", source="ctx_top", target="llm_a"),
        CanvasEdge(id="e2", source="ctx_bottom", target="llm_a"),
        CanvasEdge(id="e3", source="ctx_top", target="llm_b"),
        CanvasEdge(id="e4", source="ctx_bottom", target="llm_b"),
    ]
    compiled = DAGCompiler(nodes=nodes, edges=edges).compile()
    assert compiled.execution_target_id == "llm_a"
    assert compiled.assembled_prompt.index("First evidence.") < compiled.assembled_prompt.index(
        "Second evidence."
    )
    assert compiled.total_context_tokens > 0


def test_snapshot_diff_detects_metadata_position_and_edge_weight_changes():
    base_nodes = [
        CanvasNode(
            id="n1",
            type="system",
            position=Position(x=0, y=0),
            data={"title": "Sys", "content": "Rules", "pinned": True},
        ),
        CanvasNode(
            id="n2",
            type="llm_runner",
            position=Position(x=300, y=0),
            data={"model": "llama3.2:1b", "top_p": 0.9},
        ),
    ]
    target_nodes = [
        CanvasNode(
            id="n1",
            type="system",
            position=Position(x=20, y=40),
            data={"title": "Sys", "content": "Rules", "pinned": False},
        ),
        CanvasNode(
            id="n2",
            type="llm_runner",
            position=Position(x=300, y=0),
            data={"model": "llama3.2:1b", "top_p": 0.5},
        ),
    ]
    base_edges = [CanvasEdge(id="e1", source="n1", target="n2", weight=0.5)]
    target_edges = [
        CanvasEdge(id="e1", source="n1", target="n2", weight=0.9),
        CanvasEdge(id="e2", source="n1", target="n2", weight=0.9),
    ]
    diff = compute_snapshot_diff(
        base_snapshot_id="s1",
        target_snapshot_id="s2",
        base_nodes=base_nodes,
        base_edges=base_edges,
        target_nodes=target_nodes,
        target_edges=target_edges,
    )
    n1_mod = next(m for m in diff.modified_nodes if m.node_id == "n1")
    n2_mod = next(m for m in diff.modified_nodes if m.node_id == "n2")
    assert "pinned changed" in n1_mod.details
    assert "position changed" in n1_mod.details
    assert "top_p changed" in n2_mod.details
    assert diff.edges_added == 2
    assert diff.edges_removed == 1
