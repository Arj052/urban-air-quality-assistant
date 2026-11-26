import { describe, expect, it } from 'vitest';
import { buildReport, MissingReadingError } from '../../src/domain/report.js';
import { ADULT_WALKER, ASTHMATIC_RUNNER, makeSnapshot } from '../fixtures.js';

describe('buildReport', () => {
  it('combines reading, forecast and advice', () => {
    const report = buildReport(makeSnapshot(), ASTHMATIC_RUNNER);
    expect(report.aqi).toBe(182);
    expect(report.category.id).toBe('unhealthy');
    expect(report.dominantPollutant).toEqual({
      id: 'pm2_5',
      name: 'Fine particles',
      shortName: 'PM2.5',
    });
    expect(report.pollutants[0]).toMatchObject({ id: 'pm2_5', whoRatio: 7.3, unit: 'µg/m³' });
    expect(report.forecast.points).toHaveLength(24);
    expect(report.forecast.bestWindow?.start).toBe('2026-11-27T08:00');
    expect(report.forecast.trend?.direction).toBe('worsening');
    expect(report.forecast.peak?.aqi).toBe(220);
    expect(report.advice.riskLevel).toBe('very_high');
    expect(report.profile).toBe(ASTHMATIC_RUNNER);
  });

  it('computes the AQI from particles when the provider omits it', () => {
    const report = buildReport(makeSnapshot({ aqi: null }), ADULT_WALKER);
    // PM2.5 110.2 -> 189 and PM10 160.4 -> 103 with EPA breakpoints; the worse one wins.
    expect(report.aqi).toBe(189);
  });

  it('handles a missing dominant pollutant', () => {
    const snapshot = makeSnapshot({
      pollutants: [{ id: 'pm2_5', concentration: 20, aqi: null }],
    });
    expect(buildReport(snapshot, ADULT_WALKER).dominantPollutant).toBeNull();
  });

  it('throws when there is no usable reading', () => {
    const snapshot = makeSnapshot({ aqi: null, pollutants: [] });
    expect(() => buildReport(snapshot, ADULT_WALKER)).toThrow(MissingReadingError);
  });
});
