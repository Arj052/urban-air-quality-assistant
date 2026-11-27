// @ts-check
/** Thin client for the Aerhaven API. */

export class ApiError extends Error {
  /**
   * @param {string} message safe, user-facing message
   * @param {number} status
   * @param {string} code
   */
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const NETWORK_MESSAGE = 'Could not reach Aerhaven. Check your connection and try again.';

/**
 * @param {string} path
 * @param {RequestInit} [init]
 * @param {typeof fetch} [fetchImpl]
 */
export async function request(path, init = {}, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(path, {
      ...init,
      headers: { accept: 'application/json', ...init.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(NETWORK_MESSAGE, 0, 'network_error');
  }
  if (!response.ok) {
    let message = 'Something went wrong. Please try again.';
    let code = 'http_error';
    try {
      const body = await response.json();
      if (typeof body?.error?.message === 'string') message = body.error.message;
      if (typeof body?.error?.code === 'string') code = body.error.code;
    } catch {
      // Non-JSON error body: keep the generic message.
    }
    throw new ApiError(message, response.status, code);
  }
  return response;
}

/**
 * @param {string} query
 * @param {{ signal?: AbortSignal, fetchImpl?: typeof fetch }} [options]
 */
export async function searchLocations(query, { signal, fetchImpl } = {}) {
  const init = signal ? { signal } : {};
  const response = await request(
    `/api/locations?${new URLSearchParams({ q: query })}`,
    init,
    fetchImpl,
  );
  const body = await response.json();
  return Array.isArray(body.results) ? body.results : [];
}

/**
 * @param {string} queryString built with airQualityQuery()
 * @param {{ signal?: AbortSignal, fetchImpl?: typeof fetch }} [options]
 */
export async function fetchAirQuality(queryString, { signal, fetchImpl } = {}) {
  const init = signal ? { signal } : {};
  const response = await request(`/api/air-quality?${queryString}`, init, fetchImpl);
  return response.json();
}

/**
 * Incremental NDJSON parser: feed it text chunks, get back complete JSON events.
 * Lines that are not valid JSON are skipped.
 */
export function createNdjsonParser() {
  let buffer = '';
  return {
    /** @param {string} chunk */
    push(chunk) {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      return lines.flatMap((line) => parseLine(line));
    },
    flush() {
      const rest = buffer;
      buffer = '';
      return parseLine(rest);
    },
  };
}

/** @param {string} line */
function parseLine(line) {
  if (line.trim() === '') return [];
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
}

/**
 * Posts a chat question and yields streamed events: source, delta, reset, done, error.
 * @param {object} body
 * @param {{ signal?: AbortSignal, fetchImpl?: typeof fetch }} [options]
 */
export async function* streamChat(body, { signal, fetchImpl } = {}) {
  const response = await request(
    '/api/chat',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    },
    fetchImpl,
  );
  if (!response.body)
    throw new ApiError('Streaming is not supported in this browser.', 0, 'no_stream');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = createNdjsonParser();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    yield* parser.push(value);
  }
  yield* parser.flush();
}
