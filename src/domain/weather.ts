import type { PollutantId, WeatherReading } from './types.js';

/** Sky conditions the UI can draw, grouped from WMO weather codes. */
export const SKY_CONDITIONS = [
  'clear',
  'partly_cloudy',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'thunderstorm',
] as const;

export type SkyCondition = (typeof SKY_CONDITIONS)[number];

const CONDITION_LABELS: Record<SkyCondition, { day: string; night: string }> = {
  clear: { day: 'Clear sky', night: 'Clear night' },
  partly_cloudy: { day: 'Partly cloudy', night: 'Partly cloudy' },
  cloudy: { day: 'Overcast', night: 'Overcast' },
  fog: { day: 'Fog', night: 'Fog' },
  drizzle: { day: 'Drizzle', night: 'Drizzle' },
  rain: { day: 'Rain', night: 'Rain' },
  snow: { day: 'Snow', night: 'Snow' },
  thunderstorm: { day: 'Thunderstorm', night: 'Thunderstorm' },
};

/** Inclusive WMO code ranges and the sky each one is drawn as. */
const WMO_CODE_RANGES: ReadonlyArray<readonly [number, number, SkyCondition]> = [
  [0, 0, 'clear'],
  [1, 2, 'partly_cloudy'],
  [45, 48, 'fog'],
  [51, 57, 'drizzle'],
  [61, 67, 'rain'],
  [80, 82, 'rain'],
  [71, 77, 'snow'],
  [85, 86, 'snow'],
  [95, 99, 'thunderstorm'],
];

/**
 * Groups a WMO weather interpretation code (as used by Open-Meteo) into a sky condition.
 * Unknown codes are treated as overcast, the most neutral picture.
 */
export function classifyWeatherCode(code: number): SkyCondition {
  return WMO_CODE_RANGES.find(([min, max]) => code >= min && code <= max)?.[2] ?? 'cloudy';
}

export type UvLevel = 'low' | 'moderate' | 'high' | 'very_high' | 'extreme';

const UV_LABELS: Record<UvLevel, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  very_high: 'Very high',
  extreme: 'Extreme',
};

/** WHO UV index bands. */
export function uvLevel(index: number): UvLevel {
  const value = Math.round(index);
  if (value < 3) return 'low';
  if (value < 6) return 'moderate';
  if (value < 8) return 'high';
  if (value < 11) return 'very_high';
  return 'extreme';
}

export const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type CompassPoint = (typeof COMPASS_POINTS)[number];

/** Eight-point compass direction for a bearing in degrees. */
export function compassPoint(degrees: number): CompassPoint {
  const normalized = ((degrees % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(normalized / 45) % 8] ?? 'N';
}

/** Wind speeds (km/h) below which air barely moves, and above which it mixes well. */
const CALM_WIND_KMH = 6;
const BREEZY_WIND_KMH = 20;

function hasValue(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

/** What every weather-on-air rule gets to look at. */
interface InsightContext {
  weather: WeatherReading;
  aqi: number;
  condition: SkyCondition | null;
  polluted: boolean;
  particles: boolean;
}

/** True when `value` is present and at least `threshold`. */
function atLeast(value: number | null, threshold: number): boolean {
  return hasValue(value) && value >= threshold;
}

const WET: ReadonlySet<SkyCondition | null> = new Set(['rain', 'drizzle', 'thunderstorm']);
const HIGH_UV: ReadonlySet<UvLevel> = new Set(['high', 'very_high', 'extreme']);

/**
 * How the weather shapes the air, most important first. Each rule pairs a condition with the
 * note to show: calm air and fog let pollution build up near the ground; wind disperses it; rain
 * washes particles out; humidity thickens particle haze; heat adds strain on a polluted day.
 */
const INSIGHT_RULES: ReadonlyArray<{
  applies: (context: InsightContext) => boolean;
  note: string | ((context: InsightContext) => string);
}> = [
  {
    applies: ({ condition, polluted }) => condition === 'fog' && polluted,
    note: 'Fog is holding pollution close to the ground, so the air may feel heavier than usual.',
  },
  {
    applies: ({ weather, polluted }) =>
      polluted && hasValue(weather.windSpeed) && weather.windSpeed < CALM_WIND_KMH,
    note: 'The wind is almost still, so pollution is likely to build up rather than blow away.',
  },
  {
    applies: ({ weather, aqi }) => aqi > 50 && atLeast(weather.windSpeed, BREEZY_WIND_KMH),
    note: 'A steady breeze is helping to spread pollution out.',
  },
  {
    applies: ({ condition, aqi }) => aqi > 50 && WET.has(condition),
    note: 'Rain is washing some particles out of the air, though the effect fades once it stops.',
  },
  {
    applies: ({ weather, particles, polluted }) =>
      particles && polluted && atLeast(weather.humidity, 80),
    note: 'High humidity can make fine-particle haze thicker.',
  },
  {
    applies: ({ weather, polluted }) => polluted && atLeast(weather.temperature, 35),
    note: 'Heat and polluted air together put extra strain on the heart and lungs.',
  },
  {
    applies: ({ weather }) =>
      weather.isDay && hasValue(weather.uvIndex) && HIGH_UV.has(uvLevel(weather.uvIndex)),
    note: ({ weather }) =>
      `UV is ${UV_LABELS[uvLevel(weather.uvIndex ?? 0)].toLowerCase()}: cover up and use sunscreen outdoors.`,
  },
];

/** Plain-language notes on how the current weather is shaping the air, at most three. */
export function weatherInsights(
  weather: WeatherReading,
  aqi: number,
  dominant: PollutantId | null,
): string[] {
  const context: InsightContext = {
    weather,
    aqi,
    condition: hasValue(weather.weatherCode) ? classifyWeatherCode(weather.weatherCode) : null,
    polluted: aqi > 100,
    particles: dominant === 'pm2_5' || dominant === 'pm10',
  };
  return INSIGHT_RULES.filter((rule) => rule.applies(context))
    .slice(0, 3)
    .map((rule) => (typeof rule.note === 'string' ? rule.note : rule.note(context)));
}

/** Weather as the UI and the assistant use it: raw values plus derived labels and insights. */
export interface WeatherSummary extends WeatherReading {
  condition: { id: SkyCondition; label: string } | null;
  uv: { level: UvLevel; label: string } | null;
  windFrom: CompassPoint | null;
  insights: string[];
}

export function buildWeatherSummary(
  reading: WeatherReading,
  aqi: number,
  dominant: PollutantId | null,
): WeatherSummary {
  const id = hasValue(reading.weatherCode) ? classifyWeatherCode(reading.weatherCode) : null;
  const level = hasValue(reading.uvIndex) ? uvLevel(reading.uvIndex) : null;
  return {
    ...reading,
    condition: id ? { id, label: CONDITION_LABELS[id][reading.isDay ? 'day' : 'night'] } : null,
    uv: level ? { level, label: UV_LABELS[level] } : null,
    windFrom: hasValue(reading.windDirection) ? compassPoint(reading.windDirection) : null,
    insights: weatherInsights(reading, aqi, dominant),
  };
}
