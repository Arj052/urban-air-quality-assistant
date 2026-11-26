import { UpstreamError } from '../utils/errors.js';

export type FetchLike = (input: URL, init?: RequestInit) => Promise<Response>;

export interface FetchJsonOptions {
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

/**
 * GETs a URL and parses JSON with a hard timeout. Every failure (network, timeout,
 * non-2xx status, invalid JSON) is normalised to an UpstreamError so internal details
 * never leak to API clients.
 */
export async function fetchJson(url: URL, options: FetchJsonOptions = {}): Promise<unknown> {
  const { timeoutMs = 8000, fetchImpl = fetch } = options;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new UpstreamError();
  }
  if (!response.ok) throw new UpstreamError();
  try {
    return await response.json();
  } catch {
    throw new UpstreamError();
  }
}
