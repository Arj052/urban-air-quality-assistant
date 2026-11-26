import type Anthropic from '@anthropic-ai/sdk';
import { buildMessages, SYSTEM_PROMPT } from './prompt.js';
import type { Assistant, AssistantRequest } from './types.js';

type StreamParams = Parameters<Anthropic['beta']['messages']['stream']>[0];
type StreamEvent = Anthropic.Beta.Messages.BetaRawMessageStreamEvent;

/** The slice of the Anthropic client this module uses; lets tests pass a fake. */
export interface ClaudeStreamClient {
  beta: {
    messages: {
      stream(
        params: StreamParams,
        options?: { signal?: AbortSignal },
      ): AsyncIterable<StreamEvent> & {
        finalMessage(): Promise<{ stop_reason: string | null }>;
      };
    };
  };
}

export class AssistantRefusalError extends Error {
  constructor() {
    super('The model declined to answer this request.');
    this.name = 'AssistantRefusalError';
  }
}

export interface ClaudeAssistantOptions {
  model: string;
  /**
   * Answers are deliberately short (about 150 words), and the endpoint is public, so the
   * output cap is kept modest to bound cost per request.
   */
  maxTokens?: number;
}

/** Answers questions with Claude, grounded in the live report. */
export class ClaudeAssistant implements Assistant {
  readonly source = 'claude' as const;
  private readonly model: string;
  private readonly maxTokens: number;

  constructor(
    private readonly client: ClaudeStreamClient,
    { model, maxTokens = 2048 }: ClaudeAssistantOptions,
  ) {
    this.model = model;
    this.maxTokens = maxTokens;
  }

  async *streamAnswer(request: AssistantRequest, signal?: AbortSignal): AsyncIterable<string> {
    const stream = this.client.beta.messages.stream(
      {
        model: this.model,
        max_tokens: this.maxTokens,
        // Chat answers are short and grounded in supplied data; low effort keeps latency down.
        output_config: { effort: 'low' },
        // If a safety classifier declines, retry server-side on Anthropic's recommended model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: SYSTEM_PROMPT,
        messages: buildMessages(request),
      },
      signal ? { signal } : undefined,
    );

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield event.delta.text;
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') throw new AssistantRefusalError();
  }
}
