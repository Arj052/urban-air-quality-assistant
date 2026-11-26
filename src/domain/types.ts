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
}
