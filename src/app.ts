import compression from 'compression';
import express, { type Express } from 'express';
import { fileURLToPath } from 'node:url';
import { apiNotFound, errorHandler } from './middleware/errorHandler.js';
import { requestLogger } from './middleware/requestLogger.js';
import {
  createRateLimiters,
  securityHeaders,
  type RateLimitOptions,
} from './middleware/security.js';
import { createApiRouter } from './routes/api.js';
import type { AirQualityProvider } from './services/airQualityProvider.js';
import type { Assistant } from './services/assistant/types.js';
import { silentLogger, type Logger } from './utils/logger.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));

const REVALIDATE = /\.(?:html|js|css)$/;

export interface AppOptions {
  provider: AirQualityProvider;
  assistant: Assistant;
  fallbackAssistant?: Assistant | null;
  logger?: Logger;
  /** Number of trusted reverse proxies (for correct client IPs in rate limiting). */
  trustProxy?: number;
  isProduction?: boolean;
  rateLimit?: RateLimitOptions;
}

/** Builds the Express app. All dependencies are injected so it can be tested without network access. */
export function createApp({
  provider,
  assistant,
  fallbackAssistant = null,
  logger = silentLogger,
  trustProxy = 0,
  isProduction = false,
  rateLimit,
}: AppOptions): Express {
  const app = express();
  const limiters = createRateLimiters(rateLimit);

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(securityHeaders({ isProduction }));
  app.use(
    compression({
      // Streaming chat responses must not be buffered by the compressor.
      filter: (req, res) =>
        !String(res.getHeader('Content-Type') ?? '').includes('ndjson') &&
        compression.filter(req, res),
    }),
  );
  app.use(requestLogger(logger));

  app.use(
    '/api',
    limiters.api,
    express.json({ limit: '16kb' }),
    createApiRouter({ provider, assistant, fallbackAssistant, chatLimiter: limiters.chat, logger }),
  );
  app.use('/api', apiNotFound);

  app.use(
    express.static(PUBLIC_DIR, {
      maxAge: isProduction ? '1d' : 0,
      setHeaders: (res, filePath) => {
        // Page, code and styles change with every deploy and have no version in their names, so
        // browsers re-check them each visit (a cheap 304 via ETag when unchanged). Fonts and
        // images rarely change and keep the long cache.
        if (REVALIDATE.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  app.use(errorHandler(logger));
  return app;
}
