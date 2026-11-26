import type { UserProfile } from '../src/domain/health.js';
import type { AirQualitySnapshot, HourlyPoint, WeatherReading } from '../src/domain/types.js';

export const OBSERVED_AT = '2026-11-26T16:00';

/** A still, humid, partly cloudy afternoon: the kind of weather that lets smog build up. */
export function makeWeather(overrides: Partial<WeatherReading> = {}): WeatherReading {
  return {
    observedAt: '2026-11-26T16:00',
    temperature: 21.4,
    apparentTemperature: 20.8,
    humidity: 82,
    windSpeed: 4.3,
    windDirection: 270,
    uvIndex: 1.2,
    cloudCover: 35,
    precipitation: 0,
    isDay: true,
    weatherCode: 2,
    ...overrides,
  };
}

/** Shape of a real Open-Meteo forecast response with `current` weather (trimmed). */
export function rawWeatherResponse(): Record<string, unknown> {
  return {
    latitude: 28.625,
    longitude: 77.25,
    timezone: 'Asia/Kolkata',
    current_units: { time: 'iso8601', temperature_2m: '°C' },
    current: {
      time: '2026-11-26T16:00',
      interval: 900,
      temperature_2m: 21.4,
      apparent_temperature: 20.8,
      relative_humidity_2m: 82,
      wind_speed_10m: 4.3,
      wind_direction_10m: 270,
      uv_index: 1.2,
      cloud_cover: 35,
      precipitation: 0,
      weather_code: 2,
      is_day: 1,
    },
  };
}

/** A Delhi-like winter day: cleanest mid-morning, worst late evening. Index = hour of day. */
export const DAILY_CURVE = [
  190, 185, 180, 175, 170, 165, 150, 120, 110, 115, 130, 140, 150, 155, 160, 170, 182, 190, 200,
  210, 215, 220, 210, 200,
];

export function makeHourly(
  start = '2026-11-26T00:00',
  hours = 72,
  valueAt: (hourOfDay: number, index: number) => number | null = (h) => DAILY_CURVE[h] ?? null,
): HourlyPoint[] {
  const base = new Date(`${start}:00Z`).getTime();
  return Array.from({ length: hours }, (_, i) => {
    const time = new Date(base + i * 3_600_000).toISOString().slice(0, 16);
    return { time, aqi: valueAt(Number(time.slice(11, 13)), i) };
  });
}

export function makeSnapshot(overrides: Partial<AirQualitySnapshot> = {}): AirQualitySnapshot {
  return {
    latitude: 28.61,
    longitude: 77.21,
    timezone: 'Asia/Kolkata',
    observedAt: OBSERVED_AT,
    aqi: 182,
    pollutants: [
      { id: 'pm2_5', concentration: 110.2, aqi: 182 },
      { id: 'pm10', concentration: 160.4, aqi: 103 },
      { id: 'nitrogen_dioxide', concentration: 48.3, aqi: 31 },
      { id: 'ozone', concentration: 30.1, aqi: 14 },
      { id: 'sulphur_dioxide', concentration: 12.5, aqi: 6 },
      { id: 'carbon_monoxide', concentration: 1450, aqi: 17 },
    ],
    hourly: makeHourly(),
    weather: makeWeather(),
    ...overrides,
  };
}

export const ADULT_WALKER: UserProfile = { conditions: [], ageGroup: 'adult', activity: 'walking' };
export const ASTHMATIC_RUNNER: UserProfile = {
  conditions: ['respiratory'],
  ageGroup: 'adult',
  activity: 'running',
};

/** Shape of a real Open-Meteo air-quality response (trimmed). */
export function rawAirQualityResponse(): Record<string, unknown> {
  const hourly = makeHourly();
  return {
    latitude: 28.625,
    longitude: 77.25,
    generationtime_ms: 0.5,
    utc_offset_seconds: 19800,
    timezone: 'Asia/Kolkata',
    timezone_abbreviation: 'IST',
    current_units: { time: 'iso8601', us_aqi: 'USAQI', pm2_5: 'μg/m³' },
    current: {
      time: OBSERVED_AT,
      interval: 3600,
      us_aqi: 182,
      pm2_5: 110.2,
      pm10: 160.4,
      nitrogen_dioxide: 48.3,
      ozone: 30.1,
      sulphur_dioxide: 12.5,
      carbon_monoxide: 1450,
      us_aqi_pm2_5: 182,
      us_aqi_pm10: 103,
      us_aqi_nitrogen_dioxide: 31,
      us_aqi_ozone: 14,
      us_aqi_sulphur_dioxide: 6,
      us_aqi_carbon_monoxide: 17,
    },
    hourly_units: { time: 'iso8601', us_aqi: 'USAQI' },
    hourly: { time: hourly.map((p) => p.time), us_aqi: hourly.map((p) => p.aqi) },
  };
}

export function rawGeocodingResponse(): Record<string, unknown> {
  return {
    results: [
      {
        id: 1273294,
        name: 'Delhi',
        latitude: 28.65195,
        longitude: 77.23149,
        elevation: 227,
        feature_code: 'PPLA',
        country_code: 'IN',
        timezone: 'Asia/Kolkata',
        population: 11034555,
        country: 'India',
        admin1: 'Delhi',
      },
    ],
    generationtime_ms: 0.7,
  };
}

/** Builds a fetch stub that answers with the given JSON body and status. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
