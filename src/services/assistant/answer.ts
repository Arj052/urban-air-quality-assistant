import type { Assistant, AssistantRequest, AssistantSource } from './types.js';

export type AnswerEvent =
  { type: 'source'; source: AssistantSource } | { type: 'reset' } | { type: 'delta'; text: string };

export interface AnswerOptions {
  signal?: AbortSignal;
  /** Called when the primary assistant fails and the fallback takes over. */
  onFallback?: (error: unknown) => void;
}

/** A fallback runs only if there is a different one and the user hasn't cancelled. */
function canFallBack(
  primary: Assistant,
  fallback: Assistant | null,
  signal: AbortSignal | undefined,
): boolean {
  return fallback !== null && fallback !== primary && signal?.aborted !== true;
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
    if (!canFallBack(primary, fallback, signal)) throw error;
    onFallback?.(error);
  }
  if (emitted) yield { type: 'reset' };
  // canFallBack() returned true, so the fallback exists.
  const backup = fallback as Assistant;
  yield { type: 'source', source: backup.source };
  for await (const text of backup.streamAnswer(request, signal)) {
    yield { type: 'delta', text };
  }
}
