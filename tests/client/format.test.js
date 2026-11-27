import { describe, expect, it } from 'vitest';
import {
  airQualityQuery,
  barHeight,
  clockTime,
  describeBestWindow,
  describeTrend,
  formatConcentration,
  formatPlaceName,
  formatRatio,
  hourOf,
  ratioLevel,
  relativeDay,
  tempLevel,
  windLevel,
} from '../../public/js/format.js';

describe('client format helpers', () => {
  it('formats times and days', () => {
    expect(clockTime('2026-11-27T07:00')).toBe('07:00');
    expect(hourOf('2026-11-27T07:00')).toBe(7);
    expect(relativeDay('2026-11-26T20:00', '2026-11-26T16:00')).toBe('today');
    expect(relativeDay('2026-11-27T08:00', '2026-11-26T16:00')).toBe('tomorrow');
    expect(relativeDay('2026-11-28T08:00', '2026-11-26T16:00')).toBe('Saturday');
  });

  it('formats place names without repetition', () => {
    expect(formatPlaceName({ name: 'Delhi', region: 'Delhi', country: 'India' })).toBe(
      'Delhi, India',
    );
    expect(
      formatPlaceName({
        name: 'Delhi',
        region: 'National Capital Territory of Delhi',
        country: 'India',
      }),
    ).toBe('Delhi, India');
    expect(formatPlaceName({ name: 'Pune', region: 'Maharashtra', country: 'India' })).toBe(
      'Pune, Maharashtra, India',
    );
    expect(formatPlaceName({ name: 'Somewhere', region: null, country: null })).toBe('Somewhere');
  });

  it('grades wind and temperature for the scene animation', () => {
    expect(windLevel(null)).toBe('calm');
    expect(windLevel(4.3)).toBe('calm');
    expect(windLevel(12)).toBe('breezy');
    expect(windLevel(29.9)).toBe('breezy');
    expect(windLevel(30)).toBe('strong');

    expect(tempLevel(null)).toBe('mild');
    expect(tempLevel(8)).toBe('cold');
    expect(tempLevel(21.4)).toBe('mild');
    expect(tempLevel(32)).toBe('hot');
  });

  it('describes the best window and trend', () => {
    expect(
      describeBestWindow(
        {
          start: '2026-11-27T08:00',
          end: '2026-11-27T10:00',
          averageAqi: 113,
          categoryId: 'unhealthy_sensitive',
        },
        '2026-11-26T16:00',
      ),
    ).toBe(
      'Best time to be outside: tomorrow 08:00–10:00, averaging AQI 113 (unhealthy for sensitive groups).',
    );
    expect(describeBestWindow(null, '2026-11-26T16:00')).toMatch(/No clean daytime window/);
    expect(describeTrend({ direction: 'worsening', nextAverage: 208 })).toBe(
      'Getting worse over the next 6 hours (average AQI 208).',
    );
    expect(describeTrend({ direction: 'improving', nextAverage: 90 })).toMatch(/^Improving/);
    expect(describeTrend({ direction: 'stable', nextAverage: 90 })).toMatch(/^Holding steady/);
    expect(describeTrend(null)).toBe('');
  });

  it('formats concentrations and guideline ratios', () => {
    expect(formatConcentration(110.24)).toBe('110');
    expect(formatConcentration(12.34)).toBe('12.3');
    expect(formatConcentration(null)).toBe('No data');
    expect(formatRatio(7.3)).toBe('7.3× the guideline');
    expect(formatRatio(0.8)).toBe('Within guideline');
    expect(formatRatio(null)).toBe('No data');
    expect(ratioLevel(null)).toBe('unknown');
    expect(ratioLevel(1)).toBe('within');
    expect(ratioLevel(2.5)).toBe('above');
    expect(ratioLevel(3.1)).toBe('far_above');
  });

  it('scales ribbon bars between 4% and 100%', () => {
    expect(barHeight(null)).toBe(0);
    expect(barHeight(1)).toBe(4);
    expect(barHeight(150)).toBe(50);
    expect(barHeight(450)).toBe(100);
  });

  it('builds the air-quality query string', () => {
    const query = new URLSearchParams(
      airQualityQuery(
        { latitude: 28.61, longitude: 77.21 },
        { conditions: ['respiratory', 'pregnancy'], ageGroup: 'adult', activity: 'running' },
      ),
    );
    expect(Object.fromEntries(query)).toEqual({
      lat: '28.61',
      lon: '77.21',
      ageGroup: 'adult',
      activity: 'running',
      conditions: 'respiratory,pregnancy',
    });
    expect(
      airQualityQuery(
        { latitude: 1, longitude: 2 },
        { conditions: [], ageGroup: 'child', activity: 'walking' },
      ),
    ).not.toContain('conditions');
  });
});
