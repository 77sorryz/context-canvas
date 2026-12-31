import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildCodeSnippet } from '../src/utils/codeExport';

describe('codeExport snippet generator', () => {
  it('returns raw prompt unchanged for prompt format', () => {
    assert.equal(buildCodeSnippet('prompt', 'Hello world', 'llama3.2:1b'), 'Hello world');
  });

  it('generates valid cURL, Python, and TypeScript snippets for Groq, Gemini, and Ollama', () => {
    const curlGroq = buildCodeSnippet('curl', "It's a test", 'llama-3.3-70b-versatile', 0.3);
    assert.ok(curlGroq.includes('https://api.groq.com/openai/v1/chat/completions'));
    assert.ok(curlGroq.includes('GROQ_API_KEY'));
    assert.ok(curlGroq.includes("'\\''"));

    const pyGemini = buildCodeSnippet('python', 'Check SLA', 'gemini-2.5-flash', 0.1);
    assert.ok(pyGemini.includes('GEMINI_API_KEY'));
    assert.ok(pyGemini.includes('x-goog-api-key'));
    assert.ok(pyGemini.includes('generationConfig'));

    const tsOllama = buildCodeSnippet('typescript', 'Debug logs', 'llama3.2:1b', 0.2);
    assert.ok(tsOllama.includes('http://127.0.0.1:11434/api/generate'));
    assert.ok(tsOllama.includes('"stream": false'));
  });
});
