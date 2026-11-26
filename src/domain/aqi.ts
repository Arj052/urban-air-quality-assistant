import type { PollutantId, PollutantReading } from './types.js';

export type AqiCategoryId =
  'good' | 'moderate' | 'unhealthy_sensitive' | 'unhealthy' | 'very_unhealthy' | 'hazardous';

export interface AqiCategory {
  id: AqiCategoryId;
  /** 0 (good) to 5 (hazardous); used for comparisons. */
  level: number;
  label: string;
  min: number;
  max: number;
  /** Official US EPA colour for the category. */
  color: string;
  /** Text colour that meets WCAG AA contrast on `color`. */
  textColor: string;
  summary: string;
}

/** US EPA AQI categories (https://www.airnow.gov/aqi/aqi-basics/). */
export const AQI_CATEGORIES: readonly AqiCategory[] = Object.freeze([
  {
    id: 'good',
    level: 0,
    label: 'Good',
    min: 0,
    max: 50,
    color: '#00e400',
    textColor: '#000000',
    summary: 'Air quality is satisfactory and poses little or no risk.',
  },
  {
    id: 'moderate',
    level: 1,
    label: 'Moderate',
    min: 51,
    max: 100,
    color: '#ffff00',
    textColor: '#000000',
    summary: 'Acceptable, but unusually sensitive people may be affected.',
  },
  {
    id: 'unhealthy_sensitive',
    level: 2,
    label: 'Unhealthy for sensitive groups',
    min: 101,
    max: 150,
    color: '#ff7e00',
    textColor: '#000000',
    summary:
      'Sensitive groups may experience health effects; the general public is less likely to.',
  },
  {
    id: 'unhealthy',
    level: 3,
    label: 'Unhealthy',
    min: 151,
    max: 200,
    color: '#ff0000',
    textColor: '#000000',
    summary: 'Everyone may begin to experience health effects; sensitive groups more seriously.',
  },
  {
    id: 'very_unhealthy',
    level: 4,
    label: 'Very unhealthy',
    min: 201,
    max: 300,
    color: '#8f3f97',
    textColor: '#ffffff',
    summary: 'Health alert: the risk of health effects is increased for everyone.',
  },
  {
    id: 'hazardous',
    level: 5,
    label: 'Hazardous',
    min: 301,
    max: Number.POSITIVE_INFINITY,
    color: '#7e0023',
    textColor: '#ffffff',
    summary: 'Health warning of emergency conditions: everyone is more likely to be affected.',
  },
]);

/** Returns the EPA category for an AQI value. Values above 500 are treated as hazardous. */
export function getAqiCategory(aqi: number): AqiCategory {
  if (!Number.isFinite(aqi) || aqi < 0) {
    throw new RangeError(`AQI must be a non-negative finite number, received ${aqi}`);
  }
  const rounded = Math.round(aqi);
  // The last category has max = Infinity, so find() always succeeds for valid input.
  return AQI_CATEGORIES.find((category) => rounded <= category.max) as AqiCategory;
}

interface Breakpoint {
  cLow: number;
  cHigh: number;
  iLow: number;
  iHigh: number;
}

/** EPA breakpoints (PM2.5 per the 2024 revision), concentrations in µg/m³. */
const BREAKPOINTS: Readonly<Record<'pm2_5' | 'pm10', readonly Breakpoint[]>> = {
  pm2_5: [
    { cLow: 0, cHigh: 9.0, iLow: 0, iHigh: 50 },
    { cLow: 9.1, cHigh: 35.4, iLow: 51, iHigh: 100 },
    { cLow: 35.5, cHigh: 55.4, iLow: 101, iHigh: 150 },
    { cLow: 55.5, cHigh: 125.4, iLow: 151, iHigh: 200 },
    { cLow: 125.5, cHigh: 225.4, iLow: 201, iHigh: 300 },
    { cLow: 225.5, cHigh: 325.4, iLow: 301, iHigh: 500 },
  ],
  pm10: [
    { cLow: 0, cHigh: 54, iLow: 0, iHigh: 50 },
    { cLow: 55, cHigh: 154, iLow: 51, iHigh: 100 },
    { cLow: 155, cHigh: 254, iLow: 101, iHigh: 150 },
    { cLow: 255, cHigh: 354, iLow: 151, iHigh: 200 },
    { cLow: 355, cHigh: 424, iLow: 201, iHigh: 300 },
    { cLow: 425, cHigh: 604, iLow: 301, iHigh: 500 },
  ],
};

/**
 * Computes the US AQI sub-index for particulate matter using the EPA piecewise-linear formula.
 * Used as a fallback when the data provider omits the overall AQI.
 */
export function calculateParticleAqi(pollutant: 'pm2_5' | 'pm10', concentration: number): number {
  if (!Number.isFinite(concentration) || concentration < 0) {
    throw new RangeError(`Concentration must be a non-negative finite number`);
  }
  // EPA truncates PM2.5 to 0.1 µg/m³ and PM10 to 1 µg/m³ before looking up the breakpoint.
  const truncated =
    pollutant === 'pm2_5' ? Math.floor(concentration * 10) / 10 : Math.floor(concentration);
  const table = BREAKPOINTS[pollutant];
  const last = table[table.length - 1] as Breakpoint;
  if (truncated > last.cHigh) return 500;
  const bp = table.find((b) => truncated <= b.cHigh) as Breakpoint;
  const value = ((bp.iHigh - bp.iLow) / (bp.cHigh - bp.cLow)) * (truncated - bp.cLow) + bp.iLow;
  return Math.round(value);
}

/**
 * Resolves the overall AQI: the provider's value when present, otherwise the worst
 * particle sub-index computed from raw concentrations. Returns null if nothing is usable.
 */
export function resolveOverallAqi(
  reportedAqi: number | null,
  pollutants: readonly PollutantReading[],
): number | null {
  if (reportedAqi !== null && Number.isFinite(reportedAqi) && reportedAqi >= 0) {
    return Math.round(reportedAqi);
  }
  const computed = pollutants
    .filter(
      (p): p is PollutantReading & { id: 'pm2_5' | 'pm10'; concentration: number } =>
        (p.id === 'pm2_5' || p.id === 'pm10') && p.concentration !== null && p.concentration >= 0,
    )
    .map((p) => calculateParticleAqi(p.id, p.concentration));
  return computed.length > 0 ? Math.max(...computed) : null;
}

/** The pollutant with the highest AQI sub-index, i.e. the one driving the overall AQI. */
export function findDominantPollutant(pollutants: readonly PollutantReading[]): PollutantId | null {
  let dominant: PollutantReading | null = null;
  for (const reading of pollutants) {
    if (reading.aqi === null) continue;
    if (dominant === null || reading.aqi > (dominant.aqi as number)) dominant = reading;
  }
  return dominant?.id ?? null;
}
