import {
  findDominantPollutant,
  getAqiCategory,
  resolveOverallAqi,
  type AqiCategory,
} from './aqi.js';
import {
  findBestWindow,
  findPeak,
  forecastSeries,
  summarizeTrend,
  type ForecastPoint,
  type OutdoorWindow,
  type Trend,
} from './forecast.js';
import { buildHealthAdvice, type HealthAdvice, type UserProfile } from './health.js';
import { POLLUTANTS, whoGuidelineRatio } from './pollutants.js';
import type { AirQualitySnapshot, PollutantId } from './types.js';
import { buildWeatherSummary, type WeatherSummary } from './weather.js';

export interface PollutantSummary {
  id: PollutantId;
  name: string;
  shortName: string;
  concentration: number | null;
  unit: 'µg/m³';
  aqi: number | null;
  whoGuideline: number;
  whoAveraging: string;
  /** Concentration divided by the WHO guideline, e.g. 3.2 means 3.2× the guideline. */
  whoRatio: number | null;
}

/** Everything the UI and the assistant need, derived from one snapshot and one profile. */
export interface AirQualityReport {
  location: { latitude: number; longitude: number; timezone: string };
  observedAt: string;
  aqi: number;
  category: AqiCategory;
  dominantPollutant: { id: PollutantId; name: string; shortName: string } | null;
  pollutants: PollutantSummary[];
  forecast: {
    points: ForecastPoint[];
    bestWindow: OutdoorWindow | null;
    trend: Trend | null;
    peak: { time: string; aqi: number } | null;
  };
  advice: HealthAdvice;
  profile: UserProfile;
  /** Current weather and how it is shaping the air; null when weather data is unavailable. */
  weather: WeatherSummary | null;
}

export class MissingReadingError extends Error {
  constructor() {
    super('No current air-quality reading is available for this location.');
    this.name = 'MissingReadingError';
  }
}

export function buildReport(snapshot: AirQualitySnapshot, profile: UserProfile): AirQualityReport {
  const aqi = resolveOverallAqi(snapshot.aqi, snapshot.pollutants);
  if (aqi === null) throw new MissingReadingError();

  const dominantId = findDominantPollutant(snapshot.pollutants);
  const dominant = dominantId ? POLLUTANTS[dominantId] : null;

  return {
    location: {
      latitude: snapshot.latitude,
      longitude: snapshot.longitude,
      timezone: snapshot.timezone,
    },
    observedAt: snapshot.observedAt,
    aqi,
    category: getAqiCategory(aqi),
    dominantPollutant: dominant
      ? { id: dominant.id, name: dominant.name, shortName: dominant.shortName }
      : null,
    pollutants: snapshot.pollutants.map((reading) => {
      const info = POLLUTANTS[reading.id];
      return {
        id: reading.id,
        name: info.name,
        shortName: info.shortName,
        concentration: reading.concentration,
        unit: 'µg/m³',
        aqi: reading.aqi,
        whoGuideline: info.whoGuideline,
        whoAveraging: info.whoAveraging,
        whoRatio: whoGuidelineRatio(reading.id, reading.concentration),
      };
    }),
    forecast: {
      points: forecastSeries(snapshot.hourly, snapshot.observedAt, 24),
      bestWindow: findBestWindow(snapshot.hourly, snapshot.observedAt, {
        durationHours: 2,
        horizonHours: 36,
      }),
      trend: summarizeTrend(aqi, snapshot.hourly, snapshot.observedAt),
      peak: findPeak(snapshot.hourly, snapshot.observedAt, 24),
    },
    advice: buildHealthAdvice(aqi, dominantId, profile),
    profile,
    weather: snapshot.weather ? buildWeatherSummary(snapshot.weather, aqi, dominantId) : null,
  };
}
