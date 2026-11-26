import { z } from 'zod';
import {
  POLLUTANT_IDS,
  type AirQualitySnapshot,
  type GeoLocation,
  type WeatherReading,
} from '../domain/types.js';
import { UpstreamError } from '../utils/errors.js';
import type { AirQualityProvider } from './airQualityProvider.js';
import { fetchJson, type FetchLike } from './httpClient.js';

export const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
export const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
export const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

const nullableNumber = z.number().finite().nullable().optional();

const WEATHER_FIELDS = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'wind_speed_10m',
  'wind_direction_10m',
  'uv_index',
  'cloud_cover',
  'precipitation',
  'weather_code',
  'is_day',
] as const;

const weatherSchema = z.object({
  current: z.object({
    time: z.string(),
    ...Object.fromEntries(WEATHER_FIELDS.map((field) => [field, nullableNumber])),
  }),
});

const geocodingSchema = z.object({
  results: z
    .array(
      z.object({
        id: z.number(),
        name: z.string(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        country: z.string().optional(),
        country_code: z.string().optional(),
        admin1: z.string().optional(),
        timezone: z.string().optional(),
      }),
    )
    .optional(),
});

const currentFields = Object.fromEntries(
  POLLUTANT_IDS.flatMap((id) => [
    [id, nullableNumber],
    [`us_aqi_${id}`, nullableNumber],
  ]),
);

const airQualitySchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
  current: z.object({ time: z.string(), us_aqi: nullableNumber, ...currentFields }),
  hourly: z.object({
    time: z.array(z.string()),
    us_aqi: z.array(z.number().finite().nullable()),
  }),
});

type CurrentBlock = z.infer<typeof airQualitySchema>['current'];

function readNumber(block: CurrentBlock, key: string): number | null {
  const value = (block as Record<string, unknown>)[key];
  return typeof value === 'number' ? value : null;
}

export interface OpenMeteoOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

/**
 * Open-Meteo provider (free, no API key; CAMS air-quality model data, CC BY 4.0).
 * Every response is schema-validated before use: upstream data is untrusted input.
 */
export class OpenMeteoProvider implements AirQualityProvider {
  constructor(private readonly options: OpenMeteoOptions = {}) {}

  async searchLocations(query: string, limit = 5): Promise<GeoLocation[]> {
    const url = new URL(GEOCODING_URL);
    url.search = new URLSearchParams({
      name: query,
      count: String(limit),
      language: 'en',
      format: 'json',
    }).toString();
    const parsed = geocodingSchema.safeParse(await fetchJson(url, this.options));
    if (!parsed.success) throw new UpstreamError();
    return (parsed.data.results ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      region: r.admin1 ?? null,
      country: r.country ?? null,
      countryCode: r.country_code ?? null,
      latitude: r.latitude,
      longitude: r.longitude,
      timezone: r.timezone ?? null,
    }));
  }

  /**
   * Air quality plus current weather, fetched in parallel. Weather is a nice-to-have: if it
   * fails or is malformed, the snapshot still comes back with `weather: null`.
   */
  async getAirQuality(latitude: number, longitude: number): Promise<AirQualitySnapshot> {
    const [air, weather] = await Promise.all([
      this.fetchAirQuality(latitude, longitude),
      this.getWeather(latitude, longitude).catch(() => null),
    ]);
    return { ...air, weather };
  }

  async getWeather(latitude: number, longitude: number): Promise<WeatherReading> {
    const url = new URL(FORECAST_URL);
    url.search = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current: WEATHER_FIELDS.join(','),
      timezone: 'auto',
    }).toString();

    const parsed = weatherSchema.safeParse(await fetchJson(url, this.options));
    if (!parsed.success) throw new UpstreamError();
    const current = parsed.data.current as Record<string, unknown> & { time: string };
    const read = (key: (typeof WEATHER_FIELDS)[number]): number | null => {
      const value = current[key];
      return typeof value === 'number' ? value : null;
    };
    return {
      observedAt: current.time,
      temperature: read('temperature_2m'),
      apparentTemperature: read('apparent_temperature'),
      humidity: read('relative_humidity_2m'),
      windSpeed: read('wind_speed_10m'),
      windDirection: read('wind_direction_10m'),
      uvIndex: read('uv_index'),
      cloudCover: read('cloud_cover'),
      precipitation: read('precipitation'),
      isDay: read('is_day') !== 0,
      weatherCode: read('weather_code'),
    };
  }

  private async fetchAirQuality(
    latitude: number,
    longitude: number,
  ): Promise<Omit<AirQualitySnapshot, 'weather'>> {
    const url = new URL(AIR_QUALITY_URL);
    url.search = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current: ['us_aqi', ...POLLUTANT_IDS, ...POLLUTANT_IDS.map((id) => `us_aqi_${id}`)].join(','),
      hourly: 'us_aqi',
      forecast_days: '3',
      timezone: 'auto',
    }).toString();

    const parsed = airQualitySchema.safeParse(await fetchJson(url, this.options));
    if (!parsed.success) throw new UpstreamError();
    const { current, hourly } = parsed.data;
    if (hourly.time.length !== hourly.us_aqi.length) throw new UpstreamError();

    return {
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      timezone: parsed.data.timezone,
      observedAt: current.time,
      aqi: readNumber(current, 'us_aqi'),
      pollutants: POLLUTANT_IDS.map((id) => ({
        id,
        concentration: readNumber(current, id),
        aqi: readNumber(current, `us_aqi_${id}`),
      })),
      hourly: hourly.time.map((time, i) => ({ time, aqi: hourly.us_aqi[i] ?? null })),
    };
  }
}
