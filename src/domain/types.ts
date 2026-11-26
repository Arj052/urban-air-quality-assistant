/** Shared domain types. All concentrations are in µg/m³ and all times are local to the location. */

export const POLLUTANT_IDS = [
  'pm2_5',
  'pm10',
  'nitrogen_dioxide',
  'ozone',
  'sulphur_dioxide',
  'carbon_monoxide',
] as const;

export type PollutantId = (typeof POLLUTANT_IDS)[number];

export interface GeoLocation {
  id: number;
  name: string;
  region: string | null;
  country: string | null;
  countryCode: string | null;
  latitude: number;
  longitude: number;
  timezone: string | null;
}

export interface PollutantReading {
  id: PollutantId;
  /** Concentration in µg/m³, or null when the sensor/model has no value. */
  concentration: number | null;
  /** US AQI sub-index for this pollutant, or null when unavailable. */
  aqi: number | null;
}

export interface HourlyPoint {
  /** Local ISO time without offset, e.g. "2026-11-26T16:00". */
  time: string;
  aqi: number | null;
}

/** Current weather at the location. Any field can be null when the provider has no value. */
export interface WeatherReading {
  /** Local ISO time of the weather reading. */
  observedAt: string;
  /** Air temperature at 2 m, °C. */
  temperature: number | null;
  /** "Feels like" temperature, °C. */
  apparentTemperature: number | null;
  /** Relative humidity, %. */
  humidity: number | null;
  /** Wind speed at 10 m, km/h. */
  windSpeed: number | null;
  /** Direction the wind blows from, degrees (0 = north). */
  windDirection: number | null;
  uvIndex: number | null;
  /** Cloud cover, %. */
  cloudCover: number | null;
  /** Precipitation in the last interval, mm. */
  precipitation: number | null;
  isDay: boolean;
  /** WMO weather interpretation code. */
  weatherCode: number | null;
}

/** Raw air-quality data for one location, independent of the data provider. */
export interface AirQualitySnapshot {
  latitude: number;
  longitude: number;
  timezone: string;
  /** Local ISO time of the current reading. */
  observedAt: string;
  /** Overall US AQI, or null if the provider did not report one. */
  aqi: number | null;
  pollutants: PollutantReading[];
  hourly: HourlyPoint[];
  /** Current weather, or null when it could not be fetched (the report still works without it). */
  weather?: WeatherReading | null;
}
