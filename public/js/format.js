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
 * True when the region name is just the city's own name dressed up, e.g. "National Capital
 * Territory of Delhi" for the city "Delhi" — showing both would read as a duplicate, not a
 * disambiguator.
 * @param {string} region
 * @param {string} name
 */
function isSelfReferentialRegion(region, name) {
  return region.toLowerCase().includes(name.toLowerCase());
}

/**
 * Human-readable place name, without repeating the city as its own region.
 * @param {{ name: string, region?: string | null, country?: string | null }} place
 */
export function formatPlaceName(place) {
  const parts = [place.name];
  if (place.region && !isSelfReferentialRegion(place.region, place.name)) parts.push(place.region);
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

/** Category boundaries of the US AQI; the scale gives each category an equal width. */
const SCALE_BREAKS = [0, 50, 100, 150, 200, 300, 500];

/**
 * Position (percent, 0–100) of an AQI value on the six-band colour scale.
 * @param {number} aqi
 */
export function scalePosition(aqi) {
  const value = Math.max(0, Math.min(500, aqi));
  const band = Math.max(
    1,
    SCALE_BREAKS.findIndex((limit) => value <= limit),
  );
  const low = SCALE_BREAKS[band - 1] ?? 0;
  const high = SCALE_BREAKS[band] ?? 500;
  return Math.round(((band - 1 + (value - low) / (high - low)) / 6) * 1000) / 10;
}

/** @typedef {'clear'|'partly_cloudy'|'cloudy'|'fog'|'drizzle'|'rain'|'snow'|'thunderstorm'} SkyId */

/** @type {Readonly<Record<SkyId, [string, string]>>} day and night icon for each sky */
const WEATHER_ICONS = Object.freeze({
  clear: ['sun', 'moon'],
  partly_cloudy: ['partly-day', 'partly-night'],
  cloudy: ['cloud', 'cloud'],
  fog: ['fog', 'fog'],
  drizzle: ['drizzle', 'drizzle'],
  rain: ['rain', 'rain'],
  snow: ['snow', 'snow'],
  thunderstorm: ['storm', 'storm'],
});

/**
 * Id of the doodle icon (in the page's sprite) for a sky condition.
 * @param {SkyId | null} sky
 * @param {boolean} isDay
 */
export function weatherIcon(sky, isDay) {
  if (!sky) return 'i-cloud';
  const [day, night] = WEATHER_ICONS[sky];
  return `i-${isDay ? day : night}`;
}

/**
 * Daytime guess from the local clock, used when no weather data says otherwise.
 * @param {string} localIso
 */
export function isDaytime(localIso) {
  const hour = hourOf(localIso);
  return hour >= 6 && hour < 18;
}

/** @param {number | null} value °C */
export function formatTemperature(value) {
  return value === null ? 'No data' : `${Math.round(value)}°C`;
}

/** @param {number | null} value % */
export function formatHumidity(value) {
  return value === null ? 'No data' : `${Math.round(value)}%`;
}

/**
 * @param {number | null} speed km/h
 * @param {string | null} from compass point the wind blows from
 */
export function formatWind(speed, from) {
  if (speed === null) return 'No data';
  return `${Math.round(speed)} km/h${from ? ` from ${from}` : ''}`;
}

/**
 * How hard the wind tugs at the scene's loose edges: the scarf, hair and clouds.
 * @param {number | null} speed km/h
 * @returns {'calm' | 'breezy' | 'strong'}
 */
export function windLevel(speed) {
  if (speed === null) return 'calm';
  if (speed >= 30) return 'strong';
  if (speed >= 12) return 'breezy';
  return 'calm';
}

/**
 * How the person's body reacts to the temperature: shivering, neutral, or sweating from heat.
 * @param {number | null} temperature °C
 * @returns {'cold' | 'mild' | 'hot'}
 */
export function tempLevel(temperature) {
  if (temperature === null) return 'mild';
  if (temperature <= 8) return 'cold';
  if (temperature >= 32) return 'hot';
  return 'mild';
}

/**
 * @param {number | null} index
 * @param {{ label: string } | null} uv
 */
export function formatUv(index, uv) {
  if (index === null || uv === null) return 'No data';
  return `${Math.round(index)}, ${uv.label.toLowerCase()}`;
}

/** @type {Readonly<Record<CategoryId, [string, string]>>} haze and person for each category */
const SCENE_PHRASES = Object.freeze({
  good: ['clear air', 'smiling and waving'],
  moderate: ['a light haze', 'looking calm'],
  unhealthy_sensitive: ['a noticeable haze', 'wearing a cloth mask'],
  unhealthy: ['a thick haze', 'wearing an N95 respirator'],
  very_unhealthy: ['heavy smog', 'wearing an N95 respirator and squinting'],
  hazardous: ['dense smog', 'wearing an N95 respirator and coughing'],
});

/**
 * Text alternative for the live illustration.
 * @param {CategoryId} category
 * @param {string | null} skyLabel e.g. "Clear night"
 * @param {string} placeName
 */
export function describeScene(category, skyLabel, placeName) {
  const [haze, person] = SCENE_PHRASES[category];
  const sky = skyLabel ? skyLabel.toLowerCase() : 'the sky';
  return `Illustration of ${placeName}: ${sky}, ${haze} over the skyline, and a person ${person}.`;
}

/**
 * Query string for a shareable link to a place.
 * @param {{ name: string, latitude: number, longitude: number }} place
 */
export function placeQuery(place) {
  return new URLSearchParams({
    lat: String(place.latitude),
    lon: String(place.longitude),
    name: place.name,
  }).toString();
}

/**
 * Reads a shared place from a page URL's query string. The URL is untrusted input, so the
 * coordinates must be in range and the name is trimmed and capped; otherwise returns null.
 * @param {string} search e.g. location.search
 * @returns {{ name: string, latitude: number, longitude: number } | null}
 */
export function placeFromQuery(search) {
  const params = new URLSearchParams(search);
  const lat = params.get('lat');
  const lon = params.get('lon');
  if (!lat || !lon) return null;
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const name = (params.get('name') ?? '').trim().slice(0, 120);
  return { name: name || 'Shared location', latitude, longitude };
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
