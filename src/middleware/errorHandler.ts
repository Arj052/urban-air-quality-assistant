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

interface ErrorBody {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

function send(
  res: Parameters<ErrorRequestHandler>[2],
  { status, code, message, details }: ErrorBody,
) {
  res.status(status).json({ error: details ? { code, message, details } : { code, message } });
}

/** JSON 404 for unknown API routes. */
export const apiNotFound: RequestHandler = (_req, res) => {
  send(res, { status: 404, code: 'not_found', message: 'This API endpoint does not exist.' });
};

const INTERNAL_ERROR: ErrorBody = {
  status: 500,
  code: 'internal_error',
  message: 'Something went wrong on our side. Please try again.',
};

function validationError(err: ZodError): ErrorBody {
  return {
    status: 400,
    code: 'invalid_request',
    message: 'Some request parameters are invalid.',
    details: err.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
  };
}

/** Client errors raised by Express itself (bad JSON, oversized body), or null for anything else. */
function httpClientError(err: unknown): ErrorBody | null {
  const httpError = err as HttpLikeError;
  if (typeof httpError.status !== 'number' || httpError.status >= 500 || !httpError.expose) {
    return null;
  }
  return httpError.type === 'entity.too.large'
    ? {
        status: httpError.status,
        code: 'payload_too_large',
        message: 'The request body is too large.',
      }
    : { status: httpError.status, code: 'bad_request', message: 'The request could not be read.' };
}

/** Maps errors the app knows about to a safe response, or null for unexpected ones. */
function knownError(err: unknown): ErrorBody | null {
  if (err instanceof ZodError) return validationError(err);
  if (err instanceof MissingReadingError) {
    return { status: 404, code: 'no_data', message: err.message };
  }
  if (err instanceof AppError) return { status: err.status, code: err.code, message: err.message };
  return httpClientError(err);
}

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
    const known = knownError(err);
    if (known) {
      if (known.status >= 500) logger.warn('request failed', { path: req.path, code: known.code });
      send(res, known);
      return;
    }
    logger.error('unhandled error', {
      path: req.path,
      error: err instanceof Error ? err.name : 'unknown',
    });
    send(res, INTERNAL_ERROR);
  };
}
