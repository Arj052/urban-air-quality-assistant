import { describe, expect, it } from 'vitest';
import { POLLUTANTS, whoGuidelineRatio } from '../../src/domain/pollutants.js';
import { POLLUTANT_IDS } from '../../src/domain/types.js';

describe('pollutant reference data', () => {
  it('covers every pollutant with a positive WHO guideline', () => {
    for (const id of POLLUTANT_IDS) {
      expect(POLLUTANTS[id].id).toBe(id);
      expect(POLLUTANTS[id].whoGuideline).toBeGreaterThan(0);
    }
  });

  it('classifies particles and gases', () => {
    expect(POLLUTANTS.pm2_5.kind).toBe('particle');
    expect(POLLUTANTS.ozone.kind).toBe('gas');
  });
});

describe('whoGuidelineRatio', () => {
  it('divides by the WHO guideline and rounds to one decimal', () => {
    expect(whoGuidelineRatio('pm2_5', 110.2)).toBe(7.3);
    expect(whoGuidelineRatio('pm10', 22.5)).toBe(0.5);
  });

  it('returns null for missing or invalid values', () => {
    expect(whoGuidelineRatio('pm2_5', null)).toBeNull();
    expect(whoGuidelineRatio('pm2_5', -1)).toBeNull();
    expect(whoGuidelineRatio('pm2_5', Number.NaN)).toBeNull();
  });
});
