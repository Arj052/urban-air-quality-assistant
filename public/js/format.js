// @ts-check
/** Pure formatting helpers shared by the UI. No DOM access here, so everything is unit-testable. */

/** @typedef {'good'|'moderate'|'unhealthy_sensitive'|'unhealthy'|'very_unhealthy'|'hazardous'} CategoryId */

/** @type {Readonly<Record<CategoryId, string>>} */
export const CATEGORY_LABELS = Object.freeze({
  good: 'Good',
  moderate: 'Moderate',
  unhealthy_sensitive: 'Unhealthy for sensitive groups',
  unhealthy: 'Unhealthy',
  very_unhealthy: 'Very unhealthy',
  hazardous: 'Hazardous',
});

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * "2026-11-27T07:00" -> "07:00".
 * @param {string} localIso
 */
export function clockTime(localIso) {
  return localIso.slice(11, 16);
}

/**
 * Hour of day from a local ISO time.
 * @param {string} localIso
 */
export function hourOf(localIso) {
  return Number(localIso.slice(11, 13));
}

/**
 * "today", "tomorrow" or the weekday name of `target`, relative to `reference`.
 * @param {string} target local ISO time
 * @param {string} reference local ISO time
 */
export function relativeDay(target, reference) {
  const day = target.slice(0, 10);
  const today = reference.slice(0, 10);
  if (day === today) return 'today';
  const base = new Date(`${today}T00:00:00Z`);
  const tomorrow = new Date(base.getTime() + 86_400_000).toISOString().slice(0, 10);
  if (day === tomorrow) return 'tomorrow';
  return WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? day;
}

/**
 * Human-readable place name, without repeating the city as its own region.
 * @param {{ name: string, region?: string | null, country?: string | null }} place
 */
export function formatPlaceName(place) {
  const parts = [place.name];
  if (place.region && place.region !== place.name) parts.push(place.region);
  if (place.country) parts.push(place.country);
  return parts.join(', ');
}

/**
 * @typedef {{ start: string, end: string, averageAqi: number, categoryId: CategoryId }} OutdoorWindow
 */

/**
 * @param {OutdoorWindow | null} window
 * @param {string} observedAt
 */
export function describeBestWindow(window, observedAt) {
  if (!window) return 'No clean daytime window shows up in the forecast yet.';
  const label = CATEGORY_LABELS[window.categoryId].toLowerCase();
  return `Best time to be outside: ${relativeDay(window.start, observedAt)} ${clockTime(window.start)}–${clockTime(window.end)}, averaging AQI ${window.averageAqi} (${label}).`;
}

/**
 * @param {{ direction: 'improving'|'worsening'|'stable', nextAverage: number } | null} trend
 */
export function describeTrend(trend) {
  if (!trend) return '';
  const phrases = {
    improving: 'Improving over the next 6 hours',
    worsening: 'Getting worse over the next 6 hours',
    stable: 'Holding steady over the next 6 hours',
  };
  return `${phrases[trend.direction]} (average AQI ${trend.nextAverage}).`;
}

/**
 * @param {number | null} value concentration in µg/m³
 */
export function formatConcentration(value) {
  if (value === null || !Number.isFinite(value)) return 'No data';
  return value >= 100 ? String(Math.round(value)) : value.toFixed(1);
}

/**
 * @param {number | null} ratio concentration / WHO guideline
 * @returns {'within'|'above'|'far_above'|'unknown'}
 */
export function ratioLevel(ratio) {
  if (ratio === null) return 'unknown';
  if (ratio <= 1) return 'within';
  return ratio <= 3 ? 'above' : 'far_above';
}

/**
 * @param {number | null} ratio
 */
export function formatRatio(ratio) {
  if (ratio === null) return 'No data';
  if (ratio <= 1) return 'Within guideline';
  return `${ratio}× the guideline`;
}

/**
 * Bar height (percent) for the forecast ribbon. Scale tops out at AQI 300.
 * @param {number | null} aqi
 */
export function barHeight(aqi) {
  if (aqi === null) return 0;
  return Math.max(4, Math.min(100, Math.round((aqi / 300) * 100)));
}

/**
 * @typedef {{ conditions: string[], ageGroup: string, activity: string }} Profile
 */

/**
 * Query string for /api/air-quality.
 * @param {{ latitude: number, longitude: number }} place
 * @param {Profile} profile
 */
export function airQualityQuery(place, profile) {
  const params = new URLSearchParams({
    lat: String(place.latitude),
    lon: String(place.longitude),
    ageGroup: profile.ageGroup,
    activity: profile.activity,
  });
  if (profile.conditions.length > 0) params.set('conditions', profile.conditions.join(','));
  return params.toString();
}
