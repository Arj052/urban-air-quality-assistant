import { getAqiCategory, type AqiCategoryId } from './aqi.js';
import type { HourlyPoint } from './types.js';

const HOUR_MS = 60 * 60 * 1000;

/** Truncates a local ISO time ("YYYY-MM-DDTHH:mm[:ss]") to the start of its hour. */
export function toHourKey(localIso: string): string {
  return `${localIso.slice(0, 13)}:00`;
}

/** Adds whole hours to a local ISO time without applying any timezone conversion. */
export function addHours(localIso: string, hours: number): string {
  const date = new Date(`${toHourKey(localIso)}:00Z`);
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid local time: ${localIso}`);
  return new Date(date.getTime() + hours * HOUR_MS).toISOString().slice(0, 16);
}

function hourOf(localIso: string): number {
  return Number(localIso.slice(11, 13));
}

/** Hourly points from the current hour onwards (inclusive), capped at `hours` entries. */
export function upcomingHours(
  hourly: readonly HourlyPoint[],
  from: string,
  hours: number,
): HourlyPoint[] {
  const start = toHourKey(from);
  // ISO strings of the same shape sort lexicographically in time order.
  return hourly.filter((point) => point.time >= start).slice(0, hours);
}

export interface ForecastPoint {
  time: string;
  aqi: number | null;
  categoryId: AqiCategoryId | null;
}

export function forecastSeries(
  hourly: readonly HourlyPoint[],
  from: string,
  hours = 24,
): ForecastPoint[] {
  return upcomingHours(hourly, from, hours).map((point) => ({
    time: point.time,
    aqi: point.aqi,
    categoryId: point.aqi === null ? null : getAqiCategory(point.aqi).id,
  }));
}

export interface OutdoorWindow {
  /** Local start time, e.g. "2026-11-27T07:00". */
  start: string;
  /** Local end time (exclusive). */
  end: string;
  averageAqi: number;
  categoryId: AqiCategoryId;
}

export interface BestWindowOptions {
  /** Window length in hours. */
  durationHours?: number;
  /** How far ahead to search, in hours. */
  horizonHours?: number;
  /** First hour of the day considered (inclusive). */
  earliestHour?: number;
  /** Hour of the day by which the window must have ended (inclusive). */
  latestHour?: number;
}

/**
 * Scores one candidate window: its average AQI, or null if it isn't usable (hours missing from
 * the series, outside the daytime limits, or with a gap in the readings).
 */
function scoreWindow(
  window: readonly HourlyPoint[],
  durationHours: number,
  daytime: { earliestHour: number; latestHour: number },
): OutdoorWindow | null {
  const first = window[0] as HourlyPoint;
  const end = addHours((window[window.length - 1] as HourlyPoint).time, 1);
  const startHour = hourOf(first.time);
  const contiguous = addHours(first.time, durationHours) === end;
  const inDaytime =
    startHour >= daytime.earliestHour && startHour + durationHours <= daytime.latestHour;
  if (!contiguous || !inDaytime || window.some((p) => p.aqi === null)) return null;
  const averageAqi = Math.round(
    window.reduce((sum, p) => sum + (p.aqi as number), 0) / window.length,
  );
  return { start: first.time, end, averageAqi, categoryId: getAqiCategory(averageAqi).id };
}

/**
 * Finds the cleanest consecutive daytime window in the forecast: the one with the lowest
 * average AQI. Ties go to the earliest window. Returns null when no complete window exists.
 */
export function findBestWindow(
  hourly: readonly HourlyPoint[],
  from: string,
  options: BestWindowOptions = {},
): OutdoorWindow | null {
  const { durationHours = 2, horizonHours = 24, earliestHour = 6, latestHour = 21 } = options;
  if (durationHours < 1) throw new RangeError('durationHours must be at least 1');
  const points = upcomingHours(hourly, from, horizonHours);
  const candidates: OutdoorWindow[] = [];
  for (let i = 0; i + durationHours <= points.length; i += 1) {
    const window = points.slice(i, i + durationHours);
    const candidate = scoreWindow(window, durationHours, { earliestHour, latestHour });
    if (candidate) candidates.push(candidate);
  }
  // reduce keeps the first of equal averages, so ties go to the earliest window.
  return candidates.reduce<OutdoorWindow | null>(
    (best, candidate) => (best && best.averageAqi <= candidate.averageAqi ? best : candidate),
    null,
  );
}

export type TrendDirection = 'improving' | 'worsening' | 'stable';

export interface Trend {
  direction: TrendDirection;
  /** Average AQI over the next `hours` hours (excluding the current hour). */
  nextAverage: number;
}

export interface TrendOptions {
  /** How many upcoming hours to average. */
  hours?: number;
  /** Change in AQI that counts as improving or worsening rather than stable. */
  threshold?: number;
}

/** Compares the current AQI with the average of the next few hours. */
export function summarizeTrend(
  currentAqi: number,
  hourly: readonly HourlyPoint[],
  from: string,
  { hours = 6, threshold = 10 }: TrendOptions = {},
): Trend | null {
  const next = upcomingHours(hourly, addHours(from, 1), hours).filter(
    (p): p is HourlyPoint & { aqi: number } => p.aqi !== null,
  );
  if (next.length === 0) return null;
  const nextAverage = Math.round(next.reduce((sum, p) => sum + p.aqi, 0) / next.length);
  const delta = nextAverage - currentAqi;
  const direction: TrendDirection =
    delta >= threshold ? 'worsening' : delta <= -threshold ? 'improving' : 'stable';
  return { direction, nextAverage };
}

/** Highest forecast AQI in the window, earliest occurrence on ties. */
export function findPeak(
  hourly: readonly HourlyPoint[],
  from: string,
  hours = 24,
): { time: string; aqi: number } | null {
  let peak: { time: string; aqi: number } | null = null;
  for (const point of upcomingHours(hourly, from, hours)) {
    if (point.aqi !== null && (peak === null || point.aqi > peak.aqi)) {
      peak = { time: point.time, aqi: point.aqi };
    }
  }
  return peak;
}
