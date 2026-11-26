import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  createNdjsonParser,
  fetchAirQuality,
  request,
  searchLocations,
  streamChat,
} from '../../public/js/api.js';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('request', () => {
  it('surfaces the server error message and code', async () => {
    const fetchImpl = vi.fn(async () =>
      json({ error: { code: 'rate_limited', message: 'Slow down.' } }, 429),
    );
    await expect(request('/api/x', {}, fetchImpl)).rejects.toMatchObject({
      name: 'ApiError',
      status: 429,
      code: 'rate_limited',
      message: 'Slow down.',
    });
  });

  it('uses a generic message for non-JSON errors', async () => {
    const fetchImpl = vi.fn(async () => new Response('oops', { status: 500 }));
    await expect(request('/api/x', {}, fetchImpl)).rejects.toMatchObject({
      status: 500,
      message: 'Something went wrong. Please try again.',
    });
  });

  it('maps network failures and rethrows aborts', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(request('/api/x', {}, offline)).rejects.toMatchObject({ code: 'network_error' });
    const aborted = vi.fn(async () => {
      throw new DOMException('Aborted', 'AbortError');
    });
    await expect(request('/api/x', {}, aborted)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('data calls', () => {
  it('searches locations with an encoded query', async () => {
    const fetchImpl = vi.fn(async () => json({ results: [{ name: 'São Paulo' }] }));
    await expect(searchLocations('São Paulo', { fetchImpl })).resolves.toEqual([
      { name: 'São Paulo' },
    ]);
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/locations?q=S%C3%A3o+Paulo');
  });

  it('treats a malformed search response as no results', async () => {
    const fetchImpl = vi.fn(async () => json({}));
    await expect(
      searchLocations('x', { fetchImpl, signal: new AbortController().signal }),
    ).resolves.toEqual([]);
  });

  it('fetches the air-quality report', async () => {
    const fetchImpl = vi.fn(async () => json({ aqi: 42 }));
    await expect(fetchAirQuality('lat=1&lon=2', { fetchImpl })).resolves.toEqual({ aqi: 42 });
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/air-quality?lat=1&lon=2');
  });
});

describe('createNdjsonParser', () => {
  it('handles events split across chunks and skips bad lines', () => {
    const parser = createNdjsonParser();
    expect(parser.push('{"type":"del')).toEqual([]);
    expect(parser.push('ta","text":"a"}\nnot json\n\n{"type":')).toEqual([
      { type: 'delta', text: 'a' },
    ]);
    expect(parser.push('"done"}')).toEqual([]);
    expect(parser.flush()).toEqual([{ type: 'done' }]);
    expect(parser.flush()).toEqual([]);
  });
});

describe('streamChat', () => {
  it('posts JSON and yields streamed events', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('{"type":"source","source":"rules"}\n{"type":"delta",'));
        controller.enqueue(encoder.encode('"text":"Hi"}\n{"type":"done"}'));
        controller.close();
      },
    });
    const fetchImpl = vi.fn(async () => new Response(body, { status: 200 }));
    const events = [];
    for await (const event of streamChat({ question: 'Hi' }, { fetchImpl })) events.push(event);
    expect(events).toEqual([
      { type: 'source', source: 'rules' },
      { type: 'delta', text: 'Hi' },
      { type: 'done' },
    ]);
    const [path, init] = fetchImpl.mock.calls[0];
    expect(path).toBe('/api/chat');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ question: 'Hi' });
  });

  it('fails clearly when the response has no body', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    const events = streamChat({}, { fetchImpl, signal: new AbortController().signal });
    await expect(events.next()).rejects.toBeInstanceOf(ApiError);
  });
});
