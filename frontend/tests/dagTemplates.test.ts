import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DAG_TEMPLATES, parseOpenAIMessagesToDag } from '../src/utils/dagTemplates';

describe('DAG starter templates & OpenAI message importer', () => {
  it('provides well-formed connected starter templates', () => {
    assert.ok(DAG_TEMPLATES.length >= 3);
    for (const tpl of DAG_TEMPLATES) {
      const nodeIds = new Set(tpl.nodes.map((n) => n.id));
      assert.ok(tpl.nodes.some((n) => n.type === 'llm_runner'));
      assert.ok(tpl.edges.length > 0);
      for (const edge of tpl.edges) {
        assert.ok(nodeIds.has(edge.source));
        assert.ok(nodeIds.has(edge.target));
      }
    }
  });

  it('imports OpenAI-style messages JSON into typed DAG nodes', () => {
    const payload = JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages: [
        { role: 'system', content: 'Be concise.' },
        { role: 'user', content: 'Context: SLA is 99.9%.' },
        { role: 'assistant', content: 'Noted.' },
        { role: 'tool', content: 'status=ok' },
        { role: 'user', content: [{ type: 'text', text: 'What is our SLA?' }] },
      ],
    });
    const res = parseOpenAIMessagesToDag(payload);
    assert.equal(res.error, undefined);
    const types = res.nodes.map((n) => n.type);
    assert.ok(types.includes('system'));
    assert.ok(types.includes('context_chunk'));
    assert.ok(types.includes('memory_state'));
    assert.ok(types.includes('prompt_query'));
    assert.ok(types.includes('llm_runner'));
    const runner = res.nodes.find((n) => n.type === 'llm_runner');
    assert.equal(runner?.data.model, 'llama-3.3-70b-versatile');
    assert.equal(res.edges.length, 5);
  });

  it('rejects malformed or empty payloads cleanly', () => {
    assert.ok(parseOpenAIMessagesToDag('{bad json').error);
    assert.ok(parseOpenAIMessagesToDag('{"foo": 1}').error);
    assert.ok(parseOpenAIMessagesToDag('[]').error);
  });
});
