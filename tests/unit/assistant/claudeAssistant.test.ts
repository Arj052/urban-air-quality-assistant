import { describe, expect, it, vi } from 'vitest';
import { buildReport } from '../../../src/domain/report.js';
import {
  AssistantRefusalError,
  ClaudeAssistant,
  type ClaudeStreamClient,
} from '../../../src/services/assistant/claudeAssistant.js';
import { SYSTEM_PROMPT } from '../../../src/services/assistant/prompt.js';
import type { AssistantRequest } from '../../../src/services/assistant/types.js';
import { ADULT_WALKER, makeSnapshot } from '../../fixtures.js';

const request: AssistantRequest = {
  question: 'Can I walk?',
  history: [],
  report: buildReport(makeSnapshot(), ADULT_WALKER),
  locationName: 'Delhi',
};

function fakeClient(events: unknown[], stopReason: string | null = 'end_turn') {
  const stream = vi.fn(() => ({
    async *[Symbol.asyncIterator]() {
      for (const event of events) yield event;
    },
    finalMessage: async () => ({ stop_reason: stopReason }),
  }));
  return { client: { beta: { messages: { stream } } } as unknown as ClaudeStreamClient, stream };
}

const textDelta = (text: string) => ({
  type: 'content_block_delta',
  index: 0,
  delta: { type: 'text_delta', text },
});

async function collect(iterable: AsyncIterable<string>): Promise<string> {
  let text = '';
  for await (const chunk of iterable) text += chunk;
  return text;
}

describe('ClaudeAssistant', () => {
  it('streams only text deltas', async () => {
    const { client } = fakeClient([
      { type: 'message_start', message: {} },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '...' } },
      textDelta('Yes, '),
      textDelta('but keep it short.'),
      { type: 'message_stop' },
    ]);
    const assistant = new ClaudeAssistant(client, { model: 'claude-opus-5-5' });
    expect(assistant.source).toBe('claude');
    await expect(collect(assistant.streamAnswer(request))).resolves.toBe('Yes, but keep it short.');
  });

  it('sends a grounded, bounded request with server-side fallback enabled', async () => {
    const { client, stream } = fakeClient([textDelta('ok')]);
    const signal = new AbortController().signal;
    await collect(
      new ClaudeAssistant(client, { model: 'claude-opus-5-5', maxTokens: 1000 }).streamAnswer(
        request,
        signal,
      ),
    );
    const [params, options] = stream.mock.calls[0] as unknown as [Record<string, unknown>, unknown];
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 1000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT,
    });
    expect(params).not.toHaveProperty('thinking');
    expect(options).toEqual({ signal });
  });

  it('throws on a refusal so the caller can fall back', async () => {
    const { client } = fakeClient([], 'refusal');
    const assistant = new ClaudeAssistant(client, { model: 'claude-opus-5-5' });
    await expect(collect(assistant.streamAnswer(request))).rejects.toBeInstanceOf(
      AssistantRefusalError,
    );
  });
});
