import { describe, expect, it } from 'vitest';
import {
  addHours,
  findBestWindow,
  findPeak,
  forecastSeries,
  summarizeTrend,
  toHourKey,
  upcomingHours,
} from '../../src/domain/forecast.js';
import { makeHourly, OBSERVED_AT } from '../fixtures.js';

const hourly = makeHourly();

describe('time helpers', () => {
  it('truncates to the hour', () => {
    expect(toHourKey('2026-11-26T16:45')).toBe('2026-11-26T16:00');
  });

  it('adds hours across day and month boundaries', () => {
    expect(addHours('2026-11-30T23:00', 2)).toBe('2026-12-01T01:00');
  });

  it('rejects malformed times', () => {
    expect(() => addHours('not-a-time', 1)).toThrow(RangeError);
  });

  it('returns upcoming hours starting at the current hour', () => {
    const next = upcomingHours(hourly, '2026-11-26T16:20', 3);
    expect(next.map((p) => p.time)).toEqual([
      '2026-11-26T16:00',
      '2026-11-26T17:00',
      '2026-11-26T18:00',
    ]);
  });
});

describe('forecastSeries', () => {
  it('returns 24 points with categories', () => {
    const series = forecastSeries(hourly, OBSERVED_AT);
    expect(series).toHaveLength(24);
    expect(series[0]).toEqual({ time: OBSERVED_AT, aqi: 182, categoryId: 'unhealthy' });
  });

  it('keeps null readings without a category', () => {
    const gaps = makeHourly(undefined, 30, () => null);
    expect(forecastSeries(gaps, OBSERVED_AT, 1)[0]?.categoryId).toBeNull();
  });
});

describe('findBestWindow', () => {
  it('finds the cleanest daytime window, which may be tomorrow', () => {
    expect(findBestWindow(hourly, OBSERVED_AT, { durationHours: 2, horizonHours: 36 })).toEqual({
      start: '2026-11-27T08:00',
      end: '2026-11-27T10:00',
      averageAqi: 113,
      categoryId: 'unhealthy_sensitive',
    });
  });

  it('respects daytime limits, ignoring cleaner night hours', () => {
    const nightClean = makeHourly(undefined, 48, (h) => (h < 5 ? 20 : 100));
    const best = findBestWindow(nightClean, '2026-11-26T00:00', { durationHours: 1 });
    expect(best?.start).toBe('2026-11-26T06:00');
    expect(best?.averageAqi).toBe(100);
  });

  it('prefers the earliest window on ties', () => {
    const flat = makeHourly(undefined, 48, () => 40);
    expect(findBestWindow(flat, '2026-11-26T05:00')?.start).toBe('2026-11-26T06:00');
  });

  it('skips windows with missing data or gaps in the series', () => {
    const withGap = makeHourly(undefined, 48, (h) => (h === 7 ? null : 60)).filter(
      (p) => p.time !== '2026-11-26T09:00',
    );
    const best = findBestWindow(withGap, '2026-11-26T06:00', { durationHours: 2, horizonHours: 6 });
    expect(best?.start).toBe('2026-11-26T10:00');
  });

  it('returns null when no window fits', () => {
    expect(findBestWindow(hourly, '2026-11-26T22:00', { horizonHours: 4 })).toBeNull();
  });

  it('validates the duration', () => {
    expect(() => findBestWindow(hourly, OBSERVED_AT, { durationHours: 0 })).toThrow(RangeError);
  });
});

describe('summarizeTrend', () => {
  it('detects worsening air', () => {
    expect(summarizeTrend(182, hourly, OBSERVED_AT)).toEqual({
      direction: 'worsening',
      nextAverage: 208,
    });
  });

  it('detects improving air', () => {
    expect(summarizeTrend(170, hourly, '2026-11-27T04:00')?.direction).toBe('improving');
  });

  it('reports stable air within the threshold', () => {
    const flat = makeHourly(undefined, 30, () => 75);
    expect(summarizeTrend(80, flat, OBSERVED_AT)?.direction).toBe('stable');
  });

  it('returns null without future data', () => {
    expect(summarizeTrend(100, [], OBSERVED_AT)).toBeNull();
  });
});

describe('findPeak', () => {
  it('finds the worst hour in the next day', () => {
    expect(findPeak(hourly, OBSERVED_AT)).toEqual({ time: '2026-11-26T21:00', aqi: 220 });
  });

  it('returns null when there is no data', () => {
    expect(
      findPeak(
        makeHourly(undefined, 5, () => null),
        '2026-11-26T00:00',
      ),
    ).toBeNull();
  });
});
