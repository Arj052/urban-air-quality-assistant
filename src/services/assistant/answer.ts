import type { Assistant, AssistantRequest, AssistantSource } from './types.js';

export type AnswerEvent =
  { type: 'source'; source: AssistantSource } | { type: 'reset' } | { type: 'delta'; text: string };

export interface AnswerOptions {
  signal?: AbortSignal;
  /** Called when the primary assistant fails and the fallback takes over. */
  onFallback?: (error: unknown) => void;
}

/**
 * Streams an answer from the primary assistant. If it fails (network error, rate limit,
 * refusal), emits `reset` to discard any partial text and answers with the fallback instead,
 * so the user always gets a grounded reply.
 */
export async function* streamAnswerWithFallback(
  primary: Assistant,
  fallback: Assistant | null,
  request: AssistantRequest,
  { signal, onFallback }: AnswerOptions = {},
): AsyncGenerator<AnswerEvent> {
  yield { type: 'source', source: primary.source };
  let emitted = false;
  try {
    for await (const text of primary.streamAnswer(request, signal)) {
      emitted = true;
      yield { type: 'delta', text };
    }
    return;
  } catch (error) {
    if (signal?.aborted || !fallback || fallback === primary) throw error;
    onFallback?.(error);
  }
  if (emitted) yield { type: 'reset' };
  yield { type: 'source', source: fallback.source };
  for await (const text of fallback.streamAnswer(request, signal)) {
    yield { type: 'delta', text };
  }
}
