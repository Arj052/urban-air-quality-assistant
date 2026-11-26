import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { MissingReadingError } from '../domain/report.js';
import { AppError } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';

interface HttpLikeError {
  status?: number;
  expose?: boolean;
  type?: string;
}

function send(
  res: Parameters<ErrorRequestHandler>[2],
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  res.status(status).json({ error: details ? { code, message, details } : { code, message } });
}

/** JSON 404 for unknown API routes. */
export const apiNotFound: RequestHandler = (_req, res) => {
  send(res, 404, 'not_found', 'This API endpoint does not exist.');
};

/**
 * Central error handler: maps known errors to safe client messages and logs the rest.
 * Stack traces and upstream details never reach the client.
 */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, req, res, _next) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (err instanceof ZodError) {
      const details = err.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      send(res, 400, 'invalid_request', 'Some request parameters are invalid.', details);
      return;
    }
    if (err instanceof MissingReadingError) {
      send(res, 404, 'no_data', err.message);
      return;
    }
    if (err instanceof AppError) {
      if (err.status >= 500) logger.warn('request failed', { path: req.path, code: err.code });
      send(res, err.status, err.code, err.message);
      return;
    }
    const httpError = err as HttpLikeError;
    if (typeof httpError.status === 'number' && httpError.status < 500 && httpError.expose) {
      const tooLarge = httpError.type === 'entity.too.large';
      send(
        res,
        httpError.status,
        tooLarge ? 'payload_too_large' : 'bad_request',
        tooLarge ? 'The request body is too large.' : 'The request could not be read.',
      );
      return;
    }
    logger.error('unhandled error', {
      path: req.path,
      error: err instanceof Error ? err.name : 'unknown',
    });
    send(res, 500, 'internal_error', 'Something went wrong on our side. Please try again.');
  };
}
