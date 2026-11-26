import { describe, expect, it } from 'vitest';
import {
  AQI_CATEGORIES,
  calculateParticleAqi,
  findDominantPollutant,
  getAqiCategory,
  resolveOverallAqi,
} from '../../src/domain/aqi.js';

describe('getAqiCategory', () => {
  it.each([
    [0, 'good'],
    [50, 'good'],
    [51, 'moderate'],
    [100, 'moderate'],
    [101, 'unhealthy_sensitive'],
    [150, 'unhealthy_sensitive'],
    [151, 'unhealthy'],
    [200, 'unhealthy'],
    [201, 'very_unhealthy'],
    [300, 'very_unhealthy'],
    [301, 'hazardous'],
    [999, 'hazardous'],
  ])('maps AQI %i to %s', (aqi, expected) => {
    expect(getAqiCategory(aqi).id).toBe(expected);
  });

  it('rounds fractional values before categorising', () => {
    expect(getAqiCategory(50.4).id).toBe('good');
    expect(getAqiCategory(50.5).id).toBe('moderate');
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid AQI %s', (aqi) => {
    expect(() => getAqiCategory(aqi)).toThrow(RangeError);
  });

  it('defines contiguous, ordered categories', () => {
    AQI_CATEGORIES.forEach((category, index) => {
      expect(category.level).toBe(index);
      const next = AQI_CATEGORIES[index + 1];
      if (next) expect(next.min).toBe(category.max + 1);
    });
  });
});

describe('calculateParticleAqi', () => {
  it.each([
    [0, 0],
    [9.0, 50],
    [9.1, 51],
    [35.4, 100],
    [35.5, 101],
    [55.4, 150],
    [125.4, 200],
    [225.4, 300],
    [325.4, 500],
    [400, 500],
  ])('PM2.5 %f µg/m³ -> AQI %i', (concentration, expected) => {
    expect(calculateParticleAqi('pm2_5', concentration)).toBe(expected);
  });

  it('truncates PM2.5 to one decimal as the EPA specifies', () => {
    // 9.09 truncates to 9.0 (good), it does not round up to 9.1.
    expect(calculateParticleAqi('pm2_5', 9.09)).toBe(50);
  });

  it.each([
    [54, 50],
    [55, 51],
    [154, 100],
    [254.9, 150],
    [604, 500],
  ])('PM10 %f µg/m³ -> AQI %i', (concentration, expected) => {
    expect(calculateParticleAqi('pm10', concentration)).toBe(expected);
  });

  it('rejects negative or non-finite concentrations', () => {
    expect(() => calculateParticleAqi('pm10', -5)).toThrow(RangeError);
    expect(() => calculateParticleAqi('pm2_5', Number.NaN)).toThrow(RangeError);
  });
});

describe('resolveOverallAqi', () => {
  const pollutants = [
    { id: 'pm2_5' as const, concentration: 40, aqi: null },
    { id: 'pm10' as const, concentration: 60, aqi: null },
    { id: 'ozone' as const, concentration: 500, aqi: null },
  ];

  it('prefers the provider value when present', () => {
    expect(resolveOverallAqi(87.6, pollutants)).toBe(88);
  });

  it('falls back to the worst particle sub-index', () => {
    // PM2.5 40 -> 112, PM10 60 -> 53; gases are ignored.
    expect(resolveOverallAqi(null, pollutants)).toBe(112);
  });

  it('ignores invalid provider values', () => {
    expect(resolveOverallAqi(-3, pollutants)).toBe(112);
  });

  it('returns null when nothing is usable', () => {
    expect(resolveOverallAqi(null, [{ id: 'ozone', concentration: 50, aqi: 20 }])).toBeNull();
  });
});

describe('findDominantPollutant', () => {
  it('returns the pollutant with the highest sub-index', () => {
    expect(
      findDominantPollutant([
        { id: 'pm2_5', concentration: 10, aqi: 55 },
        { id: 'ozone', concentration: 160, aqi: 120 },
        { id: 'pm10', concentration: null, aqi: null },
      ]),
    ).toBe('ozone');
  });

  it('returns null when no sub-indices exist', () => {
    expect(findDominantPollutant([{ id: 'pm2_5', concentration: 10, aqi: null }])).toBeNull();
  });
});
