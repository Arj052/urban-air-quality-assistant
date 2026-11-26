import type { AirQualityReport } from '../../domain/report.js';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantRequest {
  question: string;
  /** Earlier turns of the conversation, oldest first. */
  history: readonly ChatTurn[];
  report: AirQualityReport;
  /** Display name of the selected place, if the user picked one. */
  locationName: string | null;
}

export type AssistantSource = 'claude' | 'rules';

export interface Assistant {
  readonly source: AssistantSource;
  /** Streams the answer as text chunks. */
  streamAnswer(request: AssistantRequest, signal?: AbortSignal): AsyncIterable<string>;
}
