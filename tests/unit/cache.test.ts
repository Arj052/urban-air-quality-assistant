import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from '../../src/services/cache.js';

function clock(start = 0) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

describe('TtlCache', () => {
  it('returns stored values until they expire', () => {
    const time = clock();
    const cache = new TtlCache<number>({ ttlMs: 1000, maxEntries: 10, now: time.now });
    cache.set('a', 1);
    expect(cache.get('a')).toBe(1);
    time.advance(999);
    expect(cache.get('a')).toBe(1);
    time.advance(1);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('evicts the least recently used entry when full', () => {
    const cache = new TtlCache<number>({ ttlMs: 1000, maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a'); // a is now most recently used
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  it('does not store anything when the TTL is zero', () => {
    const cache = new TtlCache<number>({ ttlMs: 0, maxEntries: 2 });
    cache.set('a', 1);
    expect(cache.get('a')).toBeUndefined();
  });

  it('coalesces concurrent loads of the same key', async () => {
    const cache = new TtlCache<string>({ ttlMs: 1000, maxEntries: 10 });
    const loader = vi.fn(async () => 'value');
    const [first, second] = await Promise.all([
      cache.getOrLoad('k', loader),
      cache.getOrLoad('k', loader),
    ]);
    expect(first).toBe('value');
    expect(second).toBe('value');
    expect(loader).toHaveBeenCalledTimes(1);
    await cache.getOrLoad('k', loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('does not cache failures', async () => {
    const cache = new TtlCache<string>({ ttlMs: 1000, maxEntries: 10 });
    const loader = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce('ok');
    await expect(cache.getOrLoad('k', loader)).rejects.toThrow('boom');
    await expect(cache.getOrLoad('k', loader)).resolves.toBe('ok');
  });

  it('can be cleared and validates its size', () => {
    const cache = new TtlCache<number>({ ttlMs: 1000, maxEntries: 1 });
    cache.set('a', 1);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(() => new TtlCache({ ttlMs: 1, maxEntries: 0 })).toThrow(RangeError);
  });
});
