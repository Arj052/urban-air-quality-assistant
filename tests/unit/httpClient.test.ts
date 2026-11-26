import { describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../../src/services/httpClient.js';
import { UpstreamError } from '../../src/utils/errors.js';
import { jsonResponse } from '../fixtures.js';

const url = new URL('https://example.test/data');

describe('fetchJson', () => {
  it('returns parsed JSON and sends an Accept header with a timeout signal', async () => {
    const fetchImpl = vi.fn(async (_input: URL, _init?: RequestInit) => jsonResponse({ ok: true }));
    await expect(fetchJson(url, { fetchImpl })).resolves.toEqual({ ok: true });
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(init?.headers).toEqual({ accept: 'application/json' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps network failures to UpstreamError', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(fetchJson(url, { fetchImpl })).rejects.toBeInstanceOf(UpstreamError);
  });

  it('maps non-2xx responses to UpstreamError', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ reason: 'bad' }, 500));
    await expect(fetchJson(url, { fetchImpl })).rejects.toBeInstanceOf(UpstreamError);
  });

  it('maps invalid JSON to UpstreamError', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>', { status: 200 }));
    await expect(fetchJson(url, { fetchImpl })).rejects.toBeInstanceOf(UpstreamError);
  });

  it('times out slow upstreams', async () => {
    const fetchImpl = vi.fn(
      (_input: URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    await expect(fetchJson(url, { fetchImpl, timeoutMs: 10 })).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });
});
