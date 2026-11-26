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

/**
 * Groups a WMO weather interpretation code (as used by Open-Meteo) into a sky condition.
 * Unknown codes are treated as overcast, the most neutral picture.
 */
export function classifyWeatherCode(code: number): SkyCondition {
  if (code === 0) return 'clear';
  if (code === 1 || code === 2) return 'partly_cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95 && code <= 99) return 'thunderstorm';
  return 'cloudy';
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

/**
 * Plain-language notes on how the current weather is shaping the air, most important first.
 * Rules: calm air and fog let pollution build up near the ground; wind disperses it; rain
 * washes particles out; humidity thickens particle haze; heat adds strain on a polluted day.
 */
export function weatherInsights(
  weather: WeatherReading,
  aqi: number,
  dominant: PollutantId | null,
): string[] {
  const notes: string[] = [];
  const condition = hasValue(weather.weatherCode) ? classifyWeatherCode(weather.weatherCode) : null;
  const polluted = aqi > 100;
  const particles = dominant === 'pm2_5' || dominant === 'pm10';

  if (condition === 'fog' && polluted) {
    notes.push(
      'Fog is holding pollution close to the ground, so the air may feel heavier than usual.',
    );
  }
  if (hasValue(weather.windSpeed) && weather.windSpeed < CALM_WIND_KMH && polluted) {
    notes.push(
      'The wind is almost still, so pollution is likely to build up rather than blow away.',
    );
  }
  if (hasValue(weather.windSpeed) && weather.windSpeed >= BREEZY_WIND_KMH && aqi > 50) {
    notes.push('A steady breeze is helping to spread pollution out.');
  }
  if (
    (condition === 'rain' || condition === 'drizzle' || condition === 'thunderstorm') &&
    aqi > 50
  ) {
    notes.push(
      'Rain is washing some particles out of the air, though the effect fades once it stops.',
    );
  }
  if (hasValue(weather.humidity) && weather.humidity >= 80 && particles && polluted) {
    notes.push('High humidity can make fine-particle haze thicker.');
  }
  if (hasValue(weather.temperature) && weather.temperature >= 35 && polluted) {
    notes.push('Heat and polluted air together put extra strain on the heart and lungs.');
  }
  const uv = hasValue(weather.uvIndex) ? uvLevel(weather.uvIndex) : null;
  if (weather.isDay && uv && uv !== 'low' && uv !== 'moderate') {
    notes.push(`UV is ${UV_LABELS[uv].toLowerCase()}: cover up and use sunscreen outdoors.`);
  }
  return notes.slice(0, 3);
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
