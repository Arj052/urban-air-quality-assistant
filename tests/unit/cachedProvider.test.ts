import { describe, expect, it, vi } from 'vitest';
import {
  CachedAirQualityProvider,
  roundCoordinate,
  type AirQualityProvider,
} from '../../src/services/airQualityProvider.js';
import { makeSnapshot } from '../fixtures.js';

function fakeProvider(): AirQualityProvider & {
  searchLocations: ReturnType<typeof vi.fn>;
  getAirQuality: ReturnType<typeof vi.fn>;
} {
  return {
    searchLocations: vi.fn(async () => []),
    getAirQuality: vi.fn(async () => makeSnapshot()),
  };
}

describe('roundCoordinate', () => {
  it('rounds to two decimals', () => {
    expect(roundCoordinate(28.61394)).toBe(28.61);
    expect(roundCoordinate(-0.005)).toBe(-0);
  });
});

describe('CachedAirQualityProvider', () => {
  it('reuses readings for nearby coordinates and sends rounded values upstream', async () => {
    const inner = fakeProvider();
    const provider = new CachedAirQualityProvider(inner, { ttlMs: 60_000 });
    await provider.getAirQuality(28.61394, 77.20902);
    await provider.getAirQuality(28.6121, 77.2088);
    expect(inner.getAirQuality).toHaveBeenCalledTimes(1);
    expect(inner.getAirQuality).toHaveBeenCalledWith(28.61, 77.21);
  });

  it('refreshes readings after the TTL', async () => {
    let now = 0;
    const inner = fakeProvider();
    const provider = new CachedAirQualityProvider(inner, { ttlMs: 1000, now: () => now });
    await provider.getAirQuality(1, 1);
    now = 1001;
    await provider.getAirQuality(1, 1);
    expect(inner.getAirQuality).toHaveBeenCalledTimes(2);
  });

  it('caches location searches case-insensitively', async () => {
    const inner = fakeProvider();
    const provider = new CachedAirQualityProvider(inner, { ttlMs: 1000 });
    await provider.searchLocations('Delhi');
    await provider.searchLocations('  delhi ');
    expect(inner.searchLocations).toHaveBeenCalledTimes(1);
    expect(inner.searchLocations).toHaveBeenCalledWith('Delhi', 5);
  });
});
