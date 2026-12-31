import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  getLogprobTokenStyle,
  getPaletteTokenHeatStyle,
  HALLUCINATION_PROB_THRESHOLD,
  isHallucinationRisk,
  pruneHallucinatedTokenList,
  samplePaletteColor,
} from '../src/utils/colorScales';
import { useGraphStore } from '../src/store/useGraphStore';
import { canvasShortcut } from '../src/utils/canvasShortcut';
import { parseSseBuffer } from '../src/utils/streamClient';

const originalFetch = globalThis.fetch;

describe('Phase 6 D3 colorScales & hallucination pruning helpers', () => {
  it('maps Inferno, Turbo, and Classic palettes to valid hex colors', () => {
    const infLow = samplePaletteColor(0.05, 'inferno');
    const infHigh = samplePaletteColor(0.95, 'inferno');
    const turboMid = samplePaletteColor(0.5, 'turbo');

    assert.match(infLow, /^#[0-9a-f]{6}$/i);
    assert.match(infHigh, /^#[0-9a-f]{6}$/i);
    assert.match(turboMid, /^#[0-9a-f]{6}$/i);
    assert.notEqual(infLow, infHigh);
    assert.equal(samplePaletteColor(0.9, 'classic'), '#FF3366');
    assert.equal(samplePaletteColor(0.5, 'classic'), '#FFB800');
    assert.equal(samplePaletteColor(0.1, 'classic'), '#38BDF8');

    const style = getPaletteTokenHeatStyle(0.85, 'inferno');
    assert.ok(String(style.backgroundColor).startsWith('rgba('));

    const lightHeat = getPaletteTokenHeatStyle(0.85, 'inferno', 'light');
    assert.equal(lightHeat.color, '#0F172A');
    const lightLp = getLogprobTokenStyle(0.2, 'inferno', 'light');
    assert.equal(lightLp.color, '#881337');
    const lightLpSafe = getLogprobTokenStyle(0.9, 'inferno', 'light');
    assert.equal(lightLpSafe.color, '#064E3B');
  });

  it('flags low-probability tokens as hallucination risks and prunes them cleanly', () => {
    assert.equal(isHallucinationRisk(HALLUCINATION_PROB_THRESHOLD - 0.05), true);
    assert.equal(isHallucinationRisk(HALLUCINATION_PROB_THRESHOLD + 0.1), false);

    const riskStyle = getLogprobTokenStyle(0.18, 'inferno');
    assert.match(String(riskStyle.textDecoration), /wavy/);
    assert.match(String(riskStyle.backgroundColor), /255, 51, 102/);

    const result = pruneHallucinatedTokenList([
      { token: 'Report ', prob: 0.94 },
      { token: 'maybe ', prob: 0.19, is_hallucination_risk: true },
      { token: 'within ', prob: 0.91 },
      { token: '6 hours.', prob: 0.89 },
    ]);
    assert.equal(result.removedCount, 1);
    assert.equal(result.prunedText, 'Report within 6 hours.');
    assert.equal(result.keptTokens.length, 3);
  });
});

describe('Canvas keyboard shortcuts', () => {
  const key = {
    key: '?', code: 'Slash', ctrlKey: false, metaKey: false, shiftKey: true, altKey: false,
    isComposing: false, defaultPrevented: false, repeat: false,
  };

  it('opens help with ? and requires both modifiers for the canvas actions', () => {
    assert.equal(canvasShortcut(key), 'help');
    assert.equal(canvasShortcut({ ...key, key: 'A', code: 'KeyA' }), undefined);
    const arrange = { ...key, key: 'Å', code: 'KeyA', altKey: true };
    assert.equal(canvasShortcut(arrange), 'arrange');
    assert.equal(canvasShortcut({ ...arrange, shiftKey: false }), undefined);
    assert.equal(canvasShortcut({ ...arrange, ctrlKey: true }), undefined);
    assert.equal(canvasShortcut({ ...arrange, key: 'T', code: 'KeyT' }), 'theme');
  });

  it('leaves typing, composition and handled or repeated events alone', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      assert.equal(canvasShortcut(key, { tagName, isContentEditable: false }), undefined);
    }
    assert.equal(canvasShortcut(key, { tagName: 'SPAN', isContentEditable: true }), undefined);
    for (const flag of ['isComposing', 'defaultPrevented', 'repeat', 'ctrlKey', 'metaKey', 'altKey']) {
      assert.equal(canvasShortcut({ ...key, [flag]: true }), undefined);
    }
  });

  it('preserves the graph history bindings and leaves paste to Quick Ask', () => {
    const undo = { ...key, key: 'z', ctrlKey: true, shiftKey: false };
    assert.equal(canvasShortcut(undo), 'undo');
    assert.equal(canvasShortcut({ ...undo, key: 'Z', shiftKey: true }), 'redo');
    assert.equal(canvasShortcut({ ...undo, key: 'y', ctrlKey: false, metaKey: true }), 'redo');
    assert.equal(canvasShortcut({ ...undo, key: 'v' }), undefined);
  });
});

describe('Phase 6 SSE logprobs, Zundo undo/redo & Radix KV-cache store actions', () => {
  beforeEach(() => {
    useGraphStore.temporal.getState().clear();
    useGraphStore.setState({
      viewMode: '2d',
      tilt3d: false,
      heatmapPalette: 'inferno',
      radixTree: null,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('parses logprob, top_alternatives, and kv_cache_id from SSE frames', () => {
    const raw =
      'event: token\ndata: {"token":"maybe ","index":1,"elapsed_ms":12,"inference_mode":"ollama","kv_cache_id":"kv_abc123","logprob":-1.6,"prob":0.2,"top_alternatives":[{"token":"must ","logprob":-0.3,"prob":0.74}],"is_hallucination_risk":true}\n\n';
    const parsed = parseSseBuffer(raw);
    assert.equal(parsed.events.length, 1);
    const data = parsed.events[0].data as Record<string, unknown>;
    assert.equal(data.kv_cache_id, 'kv_abc123');
    assert.equal(data.is_hallucination_risk, true);
  });

  it('supports Zundo undo/redo for graph edits and hallucination pruning', () => {
    const beforeTitle = useGraphStore.getState().nodes[0].data.title;
    useGraphStore.getState().updateNodeData('node_sys_1', { title: 'Updated Persona' });
    assert.equal(useGraphStore.getState().nodes[0].data.title, 'Updated Persona');
    assert.ok(useGraphStore.temporal.getState().pastStates.length >= 1);

    useGraphStore.temporal.getState().undo();
    assert.equal(useGraphStore.getState().nodes[0].data.title, beforeTitle);

    useGraphStore.temporal.getState().redo();
    assert.equal(useGraphStore.getState().nodes[0].data.title, 'Updated Persona');

    // Prune hallucinated tokens from runner and undo
    useGraphStore.getState().updateNodeData('node_llm_1', {
      output: 'Report maybe 6h.',
      token_logprobs: [
        { token: 'Report ', index: 0, logprob: -0.05, prob: 0.95, top_alternatives: [], is_hallucination_risk: false },
        { token: 'maybe ', index: 1, logprob: -1.7, prob: 0.18, top_alternatives: [], is_hallucination_risk: true },
        { token: '6h.', index: 2, logprob: -0.1, prob: 0.9, top_alternatives: [], is_hallucination_risk: false },
      ],
      hallucination_count: 1,
    });
    const removed = useGraphStore.getState().pruneHallucinatedTokens('node_llm_1');
    assert.equal(removed, 1);
    assert.equal(
      useGraphStore.getState().nodes.find((n) => n.id === 'node_llm_1')?.data.output,
      'Report 6h.'
    );

    useGraphStore.temporal.getState().undo();
    assert.equal(
      useGraphStore.getState().nodes.find((n) => n.id === 'node_llm_1')?.data.output,
      'Report maybe 6h.'
    );
  });

  it('fetches, prunes, and clears Radix KV-cache state', async () => {
    const sampleTree = {
      stats: {
        total_nodes: 2,
        total_cached_tokens: 18,
        reused_tokens: 10,
        cache_hits: 1,
        cache_misses: 1,
        hit_rate: 0.5,
        pruned_branches: 0,
      },
      nodes: [
        {
          node_id: 'radix_root',
          kv_cache_id: 'kv_root',
          parent_id: null,
          children_ids: ['rn_1'],
          branch_id: 'main',
          label: 'Root Prefix',
          model: 'shared',
          token_count: 0,
          preview: '',
          hit_count: 0,
          depth: 0,
          is_pruned: false,
        },
        {
          node_id: 'rn_1',
          kv_cache_id: 'kv_1',
          parent_id: 'radix_root',
          children_ids: [],
          branch_id: 'main',
          label: 'node_llm_1 (main)',
          model: 'llama3.2:1b',
          token_count: 18,
          preview: 'Report within 6 hours',
          hit_count: 2,
          depth: 1,
          is_pruned: false,
        },
      ],
    };

    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/radix/tree') && method === 'GET') {
        return new Response(JSON.stringify(sampleTree), { status: 200 });
      }
      if (url.includes('/api/radix/nodes/rn_1') && method === 'DELETE') {
        return new Response(JSON.stringify({ pruned: true }), { status: 200 });
      }
      if (url.endsWith('/api/radix/clear') && method === 'POST') {
        return new Response(
          JSON.stringify({
            stats: { ...sampleTree.stats, total_nodes: 1, total_cached_tokens: 0 },
            nodes: [sampleTree.nodes[0]],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    await useGraphStore.getState().fetchRadixTree();
    assert.equal(useGraphStore.getState().radixTree?.stats.hit_rate, 0.5);

    const pruned = await useGraphStore.getState().pruneRadixNode('rn_1');
    assert.equal(pruned, true);

    await useGraphStore.getState().clearRadixCache();
    assert.equal(useGraphStore.getState().radixTree?.stats.total_nodes, 1);
  });

  it('preserves time-travel working buffer when loadSnapshot or checkoutBranch fails', async () => {
    const liveNodes = useGraphStore.getState().nodes;
    const liveBuffer = {
      nodes: liveNodes,
      edges: useGraphStore.getState().edges,
      totalTokens: 98,
      activeBranch: 'main',
      activeSnapshotId: 'snap_004',
      isDirty: true,
      compileResult: null,
      lastAttributionResult: null,
      activeInferenceMode: null,
      lastFallbackReason: null,
    };
    useGraphStore.setState({
      isTimeTraveling: true,
      timeTravelSnapshotId: 'snap_001',
      liveWorkingBuffer: liveBuffer,
    });

    globalThis.fetch = async () => new Response('boom', { status: 500 });

    await useGraphStore.getState().loadSnapshot('snap_missing');
    assert.equal(useGraphStore.getState().isTimeTraveling, true);
    assert.equal(useGraphStore.getState().liveWorkingBuffer?.activeSnapshotId, 'snap_004');
    assert.ok(useGraphStore.getState().ledgerError);

    await useGraphStore.getState().checkoutBranch('branch_missing');
    assert.equal(useGraphStore.getState().isTimeTraveling, true);
    assert.equal(useGraphStore.getState().liveWorkingBuffer?.activeSnapshotId, 'snap_004');

    useGraphStore.setState({
      isTimeTraveling: false,
      timeTravelSnapshotId: null,
      liveWorkingBuffer: null,
      ledgerError: null,
    });
  });

  it('recomputes totalTokens on undoGraph, blocks self-loop/duplicate edges, staggers diff nodes, and encodes eval URLs', async () => {
    const initialTokens = useGraphStore.getState().totalTokens;
    const initialEdges = useGraphStore.getState().edges.length;
    useGraphStore.getState().addNode('context_chunk');
    assert.ok(useGraphStore.getState().totalTokens > initialTokens);

    useGraphStore.getState().undoGraph();
    assert.equal(useGraphStore.getState().totalTokens, initialTokens);
    assert.equal(useGraphStore.getState().isDirty, true);

    // Self-loop and duplicate edges rejected
    useGraphStore.getState().onConnect({ source: 'node_sys_1', target: 'node_sys_1', sourceHandle: null, targetHandle: null });
    assert.equal(useGraphStore.getState().edges.length, initialEdges);
    useGraphStore.getState().onConnect({ source: 'node_sys_1', target: 'node_llm_1', sourceHandle: null, targetHandle: null });
    assert.equal(useGraphStore.getState().edges.length, initialEdges);

    // Staggered diff node placement
    const stubDiff = {
      base_snapshot_id: 'a',
      target_snapshot_id: 'b',
      base_tokens: 1,
      target_tokens: 1,
      token_delta: 0,
      added_nodes: [],
      removed_nodes: [],
      modified_nodes: [],
      edges_added: 0,
      edges_removed: 0,
      prompt_diff: {
        semantic_similarity: 1,
        sequence_similarity: 1,
        cosine_similarity: 1,
        bigram_similarity: 1,
        branch_a_tokens: 1,
        branch_b_tokens: 1,
        token_delta: 0,
        added_terms: [],
        removed_terms: [],
        hunks: [],
      },
    };
    useGraphStore.getState().spawnDiffNodeFromSnapshot(stubDiff, 'a', 'a');
    useGraphStore.getState().spawnDiffNodeFromSnapshot(stubDiff, 'b', 'b');
    const diffNodes = useGraphStore.getState().nodes.filter((n) => n.type === 'diff_fork');
    assert.equal(diffNodes.length, 2);
    assert.notEqual(diffNodes[0].position.x, diffNodes[1].position.x);

    // Eval URLs encode special characters
    const capturedUrls: string[] = [];
    globalThis.fetch = async (input) => {
      capturedUrls.push(String(input));
      return new Response(JSON.stringify({ deleted: true }), { status: 200 });
    };
    await useGraphStore.getState().deleteEvalSuite('suite/a b');
    assert.ok(capturedUrls[0].includes('suite%2Fa%20b'));
  });
});
