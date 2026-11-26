import { describe, expect, it, vi } from 'vitest';
import { AIR_QUALITY_URL, GEOCODING_URL, OpenMeteoProvider } from '../../src/services/openMeteo.js';
import { UpstreamError } from '../../src/utils/errors.js';
import {
  jsonResponse,
  OBSERVED_AT,
  rawAirQualityResponse,
  rawGeocodingResponse,
} from '../fixtures.js';

function providerReturning(body: unknown) {
  const fetchImpl = vi.fn(async (_url: URL) => jsonResponse(body));
  return { provider: new OpenMeteoProvider({ fetchImpl }), fetchImpl };
}

describe('OpenMeteoProvider.searchLocations', () => {
  it('maps geocoding results to locations', async () => {
    const { provider, fetchImpl } = providerReturning(rawGeocodingResponse());
    const results = await provider.searchLocations('Delhi', 3);
    expect(results).toEqual([
      {
        id: 1273294,
        name: 'Delhi',
        region: 'Delhi',
        country: 'India',
        countryCode: 'IN',
        latitude: 28.65195,
        longitude: 77.23149,
        timezone: 'Asia/Kolkata',
      },
    ]);
    const url = fetchImpl.mock.calls[0]?.[0] as URL;
    expect(url.origin + url.pathname).toBe(GEOCODING_URL);
    expect(url.searchParams.get('name')).toBe('Delhi');
    expect(url.searchParams.get('count')).toBe('3');
  });

  it('returns an empty list when nothing matches', async () => {
    const { provider } = providerReturning({ generationtime_ms: 1 });
    await expect(provider.searchLocations('Nowhereville')).resolves.toEqual([]);
  });

  it('fills missing optional fields with null', async () => {
    const { provider } = providerReturning({
      results: [{ id: 1, name: 'Atlantis', latitude: 1, longitude: 2 }],
    });
    const [place] = await provider.searchLocations('Atlantis');
    expect(place).toMatchObject({ region: null, country: null, countryCode: null, timezone: null });
  });

  it('rejects malformed upstream data', async () => {
    const { provider } = providerReturning({ results: [{ id: 'x', name: 5 }] });
    await expect(provider.searchLocations('Delhi')).rejects.toBeInstanceOf(UpstreamError);
  });
});

describe('OpenMeteoProvider.getAirQuality', () => {
  it('maps the response to a snapshot', async () => {
    const { provider, fetchImpl } = providerReturning(rawAirQualityResponse());
    const snapshot = await provider.getAirQuality(28.61, 77.21);
    expect(snapshot.observedAt).toBe(OBSERVED_AT);
    expect(snapshot.aqi).toBe(182);
    expect(snapshot.timezone).toBe('Asia/Kolkata');
    expect(snapshot.pollutants).toContainEqual({ id: 'pm2_5', concentration: 110.2, aqi: 182 });
    expect(snapshot.hourly).toHaveLength(72);

    const url = fetchImpl.mock.calls[0]?.[0] as URL;
    expect(url.origin + url.pathname).toBe(AIR_QUALITY_URL);
    expect(url.searchParams.get('timezone')).toBe('auto');
    expect(url.searchParams.get('current')).toContain('us_aqi_pm2_5');
  });

  it('keeps missing pollutant values as null', async () => {
    const body = rawAirQualityResponse();
    const current = body.current as Record<string, unknown>;
    current.ozone = null;
    delete current.us_aqi_ozone;
    const { provider } = providerReturning(body);
    const snapshot = await provider.getAirQuality(1, 1);
    expect(snapshot.pollutants).toContainEqual({ id: 'ozone', concentration: null, aqi: null });
  });

  it('rejects responses whose hourly arrays do not line up', async () => {
    const body = rawAirQualityResponse();
    (body.hourly as { us_aqi: number[] }).us_aqi.pop();
    const { provider } = providerReturning(body);
    await expect(provider.getAirQuality(1, 1)).rejects.toBeInstanceOf(UpstreamError);
  });

  it('rejects responses that fail validation', async () => {
    const { provider } = providerReturning({ latitude: 'north' });
    await expect(provider.getAirQuality(1, 1)).rejects.toBeInstanceOf(UpstreamError);
  });

  it('works with the default options', () => {
    expect(new OpenMeteoProvider()).toBeInstanceOf(OpenMeteoProvider);
  });
});
