import { Router, type RequestHandler } from 'express';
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
  const { provider, assistant, fallbackAssistant, chatLimiter, logger } = deps;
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

  router.post('/chat', chatLimiter, async (req, res) => {
    const body = chatBodySchema.parse(req.body);
    // Fetch the data server-side rather than trusting numbers sent by the client.
    const snapshot = await provider.getAirQuality(body.location.latitude, body.location.longitude);
    const report = buildReport(snapshot, body.profile);

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    res.status(200).set({
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });

    const write = (event: object) => res.write(`${JSON.stringify(event)}\n`);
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
          onFallback: (error) =>
            logger.warn('assistant fallback', {
              error: error instanceof Error ? error.name : 'unknown',
            }),
        },
      );
      for await (const event of events) write(event);
      write({ type: 'done' });
    } catch (error) {
      if (!controller.signal.aborted) {
        logger.error('assistant failed', {
          error: error instanceof Error ? error.name : 'unknown',
        });
        write({
          type: 'error',
          message: 'The assistant is unavailable right now. Please try again.',
        });
      }
    } finally {
      res.end();
    }
  });

  return router;
}
