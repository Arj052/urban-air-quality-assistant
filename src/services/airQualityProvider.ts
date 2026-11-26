import type { AirQualitySnapshot, GeoLocation } from '../domain/types.js';
import { TtlCache } from './cache.js';

/** Abstraction over the air-quality data source, so routes and tests don't depend on a vendor. */
export interface AirQualityProvider {
  searchLocations(query: string, limit?: number): Promise<GeoLocation[]>;
  getAirQuality(latitude: number, longitude: number): Promise<AirQualitySnapshot>;
}

/** Rounds coordinates to 2 decimals (~1 km): improves cache hits and avoids sending exact positions upstream. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface CachedProviderOptions {
  ttlMs: number;
  maxEntries?: number;
  now?: () => number;
}

/** Decorator adding TTL caching and request coalescing to any provider. */
export class CachedAirQualityProvider implements AirQualityProvider {
  private readonly locations: TtlCache<GeoLocation[]>;
  private readonly readings: TtlCache<AirQualitySnapshot>;

  constructor(
    private readonly inner: AirQualityProvider,
    { ttlMs, maxEntries = 500, now }: CachedProviderOptions,
  ) {
    const base = now ? { maxEntries, now } : { maxEntries };
    // Place names change rarely, so they can be cached for much longer than readings.
    this.locations = new TtlCache({ ...base, ttlMs: ttlMs * 24 });
    this.readings = new TtlCache({ ...base, ttlMs });
  }

  searchLocations(query: string, limit = 5): Promise<GeoLocation[]> {
    const key = `${query.trim().toLowerCase()}|${limit}`;
    return this.locations.getOrLoad(key, () => this.inner.searchLocations(query, limit));
  }

  getAirQuality(latitude: number, longitude: number): Promise<AirQualitySnapshot> {
    const lat = roundCoordinate(latitude);
    const lon = roundCoordinate(longitude);
    return this.readings.getOrLoad(`${lat},${lon}`, () => this.inner.getAirQuality(lat, lon));
  }
}
