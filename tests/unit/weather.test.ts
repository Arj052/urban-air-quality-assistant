import { describe, expect, it } from 'vitest';
import {
  buildWeatherSummary,
  classifyWeatherCode,
  compassPoint,
  uvLevel,
  weatherInsights,
} from '../../src/domain/weather.js';
import { makeWeather } from '../fixtures.js';

describe('classifyWeatherCode', () => {
  it.each([
    [0, 'clear'],
    [1, 'partly_cloudy'],
    [2, 'partly_cloudy'],
    [3, 'cloudy'],
    [45, 'fog'],
    [48, 'fog'],
    [51, 'drizzle'],
    [57, 'drizzle'],
    [61, 'rain'],
    [67, 'rain'],
    [80, 'rain'],
    [82, 'rain'],
    [71, 'snow'],
    [77, 'snow'],
    [85, 'snow'],
    [86, 'snow'],
    [95, 'thunderstorm'],
    [99, 'thunderstorm'],
    [42, 'cloudy'],
  ])('maps WMO code %i to %s', (code, expected) => {
    expect(classifyWeatherCode(code)).toBe(expected);
  });
});

describe('uvLevel', () => {
  it.each([
    [0, 'low'],
    [2.4, 'low'],
    [2.6, 'moderate'],
    [5.4, 'moderate'],
    [6, 'high'],
    [7.4, 'high'],
    [8, 'very_high'],
    [10.4, 'very_high'],
    [11, 'extreme'],
  ])('rates UV index %f as %s', (index, expected) => {
    expect(uvLevel(index)).toBe(expected);
  });
});

describe('compassPoint', () => {
  it.each([
    [0, 'N'],
    [22, 'N'],
    [23, 'NE'],
    [90, 'E'],
    [180, 'S'],
    [270, 'W'],
    [315, 'NW'],
    [359, 'N'],
    [-45, 'NW'],
    [720, 'N'],
  ])('turns %i degrees into %s', (degrees, expected) => {
    expect(compassPoint(degrees)).toBe(expected);
  });
});

describe('weatherInsights', () => {
  it('explains that still, humid air lets particle pollution build up', () => {
    const notes = weatherInsights(makeWeather(), 182, 'pm2_5');
    expect(notes).toEqual([
      'The wind is almost still, so pollution is likely to build up rather than blow away.',
      'High humidity can make fine-particle haze thicker.',
    ]);
  });

  it('flags fog first on a polluted day', () => {
    const notes = weatherInsights(makeWeather({ weatherCode: 45 }), 160, 'pm2_5');
    expect(notes[0]).toMatch(/^Fog is holding pollution/);
  });

  it('notes that wind and rain help', () => {
    const notes = weatherInsights(
      makeWeather({ windSpeed: 28, weatherCode: 63, humidity: 60 }),
      90,
      'pm2_5',
    );
    expect(notes).toEqual([
      'A steady breeze is helping to spread pollution out.',
      'Rain is washing some particles out of the air, though the effect fades once it stops.',
    ]);
  });

  it('warns about heat on a polluted day and strong daytime UV', () => {
    const notes = weatherInsights(
      makeWeather({ temperature: 38, uvIndex: 9, humidity: 30, windSpeed: 10 }),
      120,
      'ozone',
    );
    expect(notes).toEqual([
      'Heat and polluted air together put extra strain on the heart and lungs.',
      'UV is very high: cover up and use sunscreen outdoors.',
    ]);
  });

  it('ignores UV at night and on clean, calm days says nothing', () => {
    expect(
      weatherInsights(makeWeather({ uvIndex: 9, isDay: false, windSpeed: 3 }), 30, 'pm2_5'),
    ).toEqual([]);
  });

  it('skips rules whose readings are missing and returns at most three notes', () => {
    const missing = makeWeather({
      windSpeed: null,
      humidity: null,
      temperature: null,
      uvIndex: null,
      weatherCode: null,
    });
    expect(weatherInsights(missing, 250, 'pm2_5')).toEqual([]);

    const everything = makeWeather({
      weatherCode: 45,
      windSpeed: 2,
      humidity: 95,
      temperature: 40,
      uvIndex: 12,
    });
    expect(weatherInsights(everything, 250, 'pm10')).toHaveLength(3);
  });
});

describe('buildWeatherSummary', () => {
  it('adds condition, UV and wind labels plus insights', () => {
    const summary = buildWeatherSummary(makeWeather(), 182, 'pm2_5');
    expect(summary.condition).toEqual({ id: 'partly_cloudy', label: 'Partly cloudy' });
    expect(summary.uv).toEqual({ level: 'low', label: 'Low' });
    expect(summary.windFrom).toBe('W');
    expect(summary.temperature).toBe(21.4);
    expect(summary.insights).toHaveLength(2);
  });

  it('uses night wording after dark and copes with missing values', () => {
    const night = buildWeatherSummary(makeWeather({ weatherCode: 0, isDay: false }), 40, null);
    expect(night.condition?.label).toBe('Clear night');

    const empty = buildWeatherSummary(
      makeWeather({ weatherCode: null, uvIndex: null, windDirection: null }),
      40,
      null,
    );
    expect(empty.condition).toBeNull();
    expect(empty.uv).toBeNull();
    expect(empty.windFrom).toBeNull();
  });
});
