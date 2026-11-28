import { Router, type RequestHandler, type Response } from 'express';
import { buildReport } from '../domain/report.js';
import type { AirQualityProvider } from '../services/airQualityProvider.js';
import { streamAnswerWithFallback } from '../services/assistant/answer.js';
import type { Assistant } from '../services/assistant/types.js';
import type { Logger } from '../utils/logger.js';
import { airQualityQuerySchema, chatBodySchema, locationsQuerySchema } from './schemas.js';

export interface ApiDependencies {
  provider: AirQualityProvider;
  assistant: Assistant;
  /** Used when the primary assistant fails; null disables fallback. */
  fallbackAssistant: Assistant | null;
  chatLimiter: RequestHandler;
  logger: Logger;
}

const DATA_CACHE_CONTROL = 'public, max-age=300';

export function createApiRouter(deps: ApiDependencies): Router {
  const { provider, assistant, chatLimiter } = deps;
  const router = Router();

  router.get('/health', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ok', assistant: assistant.source });
  });

  router.get('/locations', async (req, res) => {
    const { q } = locationsQuerySchema.parse(req.query);
    const results = await provider.searchLocations(q, 5);
    res.set('Cache-Control', 'public, max-age=86400').json({ results });
  });

  router.get('/air-quality', async (req, res) => {
    const { lat, lon, ...profile } = airQualityQuerySchema.parse(req.query);
    const snapshot = await provider.getAirQuality(lat, lon);
    res.set('Cache-Control', DATA_CACHE_CONTROL).json(buildReport(snapshot, profile));
  });

  router.post('/chat', chatLimiter, createChatHandler(deps));

  return router;
}

const ASSISTANT_UNAVAILABLE = 'The assistant is unavailable right now. Please try again.';

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}

/** Starts an NDJSON stream and returns a function that writes one event per line. */
function openEventStream(res: Response): (event: object) => void {
  res.status(200).set({
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  });
  return (event) => res.write(`${JSON.stringify(event)}\n`);
}

/** POST /chat: answers a question about one place, streamed as NDJSON events. */
function createChatHandler(deps: ApiDependencies): RequestHandler {
  const { provider, assistant, fallbackAssistant, logger } = deps;
  return async (req, res) => {
    const body = chatBodySchema.parse(req.body);
    // Fetch the data server-side rather than trusting numbers sent by the client.
    const snapshot = await provider.getAirQuality(body.location.latitude, body.location.longitude);
    const report = buildReport(snapshot, body.profile);

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const write = openEventStream(res);
    try {
      const events = streamAnswerWithFallback(
        assistant,
        fallbackAssistant,
        {
          question: body.question,
          history: body.history,
          report,
          locationName: body.location.name ?? null,
        },
        {
          signal: controller.signal,
          onFallback: (error) => logger.warn('assistant fallback', { error: errorName(error) }),
        },
      );
      for await (const event of events) write(event);
      write({ type: 'done' });
    } catch (error) {
      if (!controller.signal.aborted) {
        logger.error('assistant failed', { error: errorName(error) });
        write({ type: 'error', message: ASSISTANT_UNAVAILABLE });
      }
    } finally {
      res.end();
    }
  };
}
