import { getAqiCategory } from '../../domain/aqi.js';
import { ACTIVITY_INFO, type UserProfile } from '../../domain/health.js';
import type { AirQualityReport } from '../../domain/report.js';

const CONDITION_LABELS: Record<UserProfile['conditions'][number], string> = {
  respiratory: 'asthma or another lung condition',
  cardiovascular: 'heart disease',
  pregnancy: 'pregnant',
};

const AGE_LABELS: Record<UserProfile['ageGroup'], string> = {
  child: 'child',
  adult: 'adult',
  older_adult: 'older adult (65+)',
};

/** "2026-11-27T07:00" -> "07:00". */
export function clockTime(localIso: string): string {
  return localIso.slice(11, 16);
}

/** "2026-11-27T07:00" -> "2026-11-27 07:00". */
export function dateTime(localIso: string): string {
  return localIso.replace('T', ' ').slice(0, 16);
}

export function describeProfile(profile: UserProfile): string {
  const conditions =
    profile.conditions.length > 0
      ? profile.conditions.map((c) => CONDITION_LABELS[c]).join(', ')
      : 'none reported';
  return `health conditions: ${conditions}; age group: ${AGE_LABELS[profile.ageGroup]}; planned activity: ${ACTIVITY_INFO[profile.activity].label}`;
}

/** Compact plain-text rendering of a report, used as grounding context for the language model. */
export function describeReport(report: AirQualityReport, locationName: string | null): string {
  const { forecast, advice } = report;
  const lines = [
    `Location: ${locationName ?? 'Selected location'} (lat ${report.location.latitude}, lon ${report.location.longitude}, timezone ${report.location.timezone})`,
    `Observed at (local time): ${dateTime(report.observedAt)}`,
    `Current US AQI: ${report.aqi} (${report.category.label})`,
    `Main pollutant: ${report.dominantPollutant ? `${report.dominantPollutant.name} (${report.dominantPollutant.shortName})` : 'unknown'}`,
    'Pollutant concentrations (µg/m³) vs WHO 2021 guideline:',
    ...report.pollutants.map((p) =>
      p.concentration === null
        ? `- ${p.shortName}: no data`
        : `- ${p.shortName}: ${p.concentration} (guideline ${p.whoGuideline} ${p.whoAveraging}; ${p.whoRatio}× guideline; AQI ${p.aqi ?? 'n/a'})`,
    ),
    `Hourly AQI forecast, next 24h (local time=AQI): ${
      forecast.points.map((p) => `${clockTime(p.time)}=${p.aqi ?? 'n/a'}`).join(', ') ||
      'unavailable'
    }`,
    forecast.trend
      ? `Trend over the next 6 hours: ${forecast.trend.direction} (average AQI ${forecast.trend.nextAverage})`
      : 'Trend: unavailable',
    forecast.bestWindow
      ? `Cleanest 2-hour daytime window in the next 36h: ${dateTime(forecast.bestWindow.start)} to ${clockTime(forecast.bestWindow.end)}, average AQI ${forecast.bestWindow.averageAqi} (${getAqiCategory(forecast.bestWindow.averageAqi).label})`
      : 'Cleanest daytime window: unavailable',
    forecast.peak
      ? `Highest AQI in the next 24h: ${forecast.peak.aqi} at ${dateTime(forecast.peak.time)}`
      : 'Peak: unavailable',
    `User profile: ${describeProfile(report.profile)}`,
    `Personal risk for the planned activity (rule-based): ${advice.riskLabel}`,
    'Rule-based recommendations:',
    ...advice.recommendations.map((r) => `- ${r}`),
  ];
  return lines.join('\n');
}
