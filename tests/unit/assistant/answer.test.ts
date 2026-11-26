import { describe, expect, it, vi } from 'vitest';
import { buildReport } from '../../../src/domain/report.js';
import {
  streamAnswerWithFallback,
  type AnswerEvent,
} from '../../../src/services/assistant/answer.js';
import type {
  Assistant,
  AssistantRequest,
  AssistantSource,
} from '../../../src/services/assistant/types.js';
import { ADULT_WALKER, makeSnapshot } from '../../fixtures.js';

const request: AssistantRequest = {
  question: 'Hi',
  history: [],
  report: buildReport(makeSnapshot(), ADULT_WALKER),
  locationName: null,
};

function scripted(source: AssistantSource, chunks: string[], failAfter?: number): Assistant {
  return {
    source,
    async *streamAnswer() {
      for (const [index, chunk] of chunks.entries()) {
        if (failAfter === index) throw new Error('upstream failed');
        yield chunk;
      }
      if (failAfter === chunks.length) throw new Error('upstream failed');
    },
  };
}

async function collect(events: AsyncIterable<AnswerEvent>): Promise<AnswerEvent[]> {
  const out: AnswerEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

describe('streamAnswerWithFallback', () => {
  it('streams the primary answer', async () => {
    const events = await collect(
      streamAnswerWithFallback(scripted('claude', ['a', 'b']), scripted('rules', ['x']), request),
    );
    expect(events).toEqual([
      { type: 'source', source: 'claude' },
      { type: 'delta', text: 'a' },
      { type: 'delta', text: 'b' },
    ]);
  });

  it('falls back before any output without a reset', async () => {
    const onFallback = vi.fn();
    const events = await collect(
      streamAnswerWithFallback(scripted('claude', ['a'], 0), scripted('rules', ['x']), request, {
        onFallback,
      }),
    );
    expect(events).toEqual([
      { type: 'source', source: 'claude' },
      { type: 'source', source: 'rules' },
      { type: 'delta', text: 'x' },
    ]);
    expect(onFallback).toHaveBeenCalledOnce();
  });

  it('discards partial output with a reset when failing mid-stream', async () => {
    const events = await collect(
      streamAnswerWithFallback(
        scripted('claude', ['a', 'b'], 1),
        scripted('rules', ['x']),
        request,
      ),
    );
    expect(events.map((e) => e.type)).toEqual(['source', 'delta', 'reset', 'source', 'delta']);
  });

  it('rethrows when there is no fallback', async () => {
    await expect(
      collect(streamAnswerWithFallback(scripted('rules', [], 0), null, request)),
    ).rejects.toThrow('upstream failed');
  });

  it('does not fall back after the client aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      collect(
        streamAnswerWithFallback(scripted('claude', [], 0), scripted('rules', ['x']), request, {
          signal: controller.signal,
        }),
      ),
    ).rejects.toThrow('upstream failed');
  });
});
