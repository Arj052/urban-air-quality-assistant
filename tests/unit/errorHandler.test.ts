import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { UpstreamError } from '../../src/utils/errors.js';
import type { Logger } from '../../src/utils/logger.js';

function fakeLogger(): Logger {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

function fakeResponse(headersSent = false) {
  const res = { headersSent, end: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

const req = { path: '/api/air-quality' } as Request;

function handle(err: unknown, res: ReturnType<typeof fakeResponse>, logger = fakeLogger()) {
  errorHandler(logger)(err, req, res as unknown as Response, vi.fn());
  return logger;
}

describe('errorHandler', () => {
  it('only ends the response when headers were already sent (mid-stream failure)', () => {
    const res = fakeResponse(true);
    handle(new Error('boom'), res);
    expect(res.end).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('logs upstream failures by code only and returns their safe message', () => {
    const res = fakeResponse();
    const logger = handle(new UpstreamError(), res);
    expect(logger.warn).toHaveBeenCalledWith('request failed', {
      path: '/api/air-quality',
      code: 'upstream_unavailable',
    });
    expect(res.status).toHaveBeenCalledWith(502);
    expect(res.json).toHaveBeenCalledWith({
      error: { code: 'upstream_unavailable', message: new UpstreamError().message },
    });
  });

  it('hides the details of unexpected errors', () => {
    const res = fakeResponse();
    const logger = handle(new TypeError('secret internals'), res);
    expect(logger.error).toHaveBeenCalledWith('unhandled error', {
      path: '/api/air-quality',
      error: 'TypeError',
    });
    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(res.json.mock.calls)).not.toContain('secret internals');
  });
});
