// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  describeScene,
  formatHumidity,
  formatTemperature,
  formatUv,
  formatWind,
  isDaytime,
  placeFromQuery,
  placeQuery,
  scalePosition,
  weatherIcon,
} from '../../public/js/format.js';
import { byId, renderReport } from '../../public/js/render.js';
import { makeSnapshot, makeWeather } from '../fixtures.ts';
import { loadPage, sampleReport } from './dom.js';

describe('scale and weather helpers', () => {
  it.each([
    [0, 0],
    [25, 8.3],
    [50, 16.7],
    [51, 17],
    [150, 50],
    [195, 65],
    [250, 75],
    [500, 100],
    [900, 100],
    [-5, 0],
  ])('places AQI %i at %f%% of the scale', (aqi, expected) => {
    expect(scalePosition(aqi)).toBe(expected);
  });

  it('picks a day or night doodle for each sky', () => {
    expect(weatherIcon('clear', true)).toBe('i-sun');
    expect(weatherIcon('clear', false)).toBe('i-moon');
    expect(weatherIcon('partly_cloudy', false)).toBe('i-partly-night');
    expect(weatherIcon('thunderstorm', true)).toBe('i-storm');
    expect(weatherIcon(null, true)).toBe('i-cloud');
  });

  it('guesses daytime from the local clock', () => {
    expect(isDaytime('2026-11-26T05:59')).toBe(false);
    expect(isDaytime('2026-11-26T06:00')).toBe(true);
    expect(isDaytime('2026-11-26T17:59')).toBe(true);
    expect(isDaytime('2026-11-26T18:00')).toBe(false);
  });

  it('formats weather values and missing data', () => {
    expect(formatTemperature(16.8)).toBe('17°C');
    expect(formatTemperature(null)).toBe('No data');
    expect(formatHumidity(64.4)).toBe('64%');
    expect(formatHumidity(null)).toBe('No data');
    expect(formatWind(4.7, 'W')).toBe('5 km/h from W');
    expect(formatWind(4.7, null)).toBe('5 km/h');
    expect(formatWind(null, 'W')).toBe('No data');
    expect(formatUv(6.4, { label: 'High' })).toBe('6, high');
    expect(formatUv(null, null)).toBe('No data');
  });

  it('describes the view for screen readers by how much of the skyline the air hides', () => {
    expect(describeScene('unhealthy', 'Clear night', 'Delhi, India')).toBe(
      'View of Delhi, India: clear night, thick haze hiding the distant towers.',
    );
    expect(describeScene('good', null, 'Oslo')).toBe(
      'View of Oslo: the sky, clear air, the skyline sharp to the horizon.',
    );
  });
});

describe('shareable place links', () => {
  it('round-trips a place through the query string', () => {
    const place = { name: 'Pune, India', latitude: 18.52, longitude: 73.86 };
    expect(placeFromQuery(`?${placeQuery(place)}`)).toEqual(place);
  });

  it('rejects incomplete or out-of-range coordinates', () => {
    expect(placeFromQuery('')).toBeNull();
    expect(placeFromQuery('?lat=10')).toBeNull();
    expect(placeFromQuery('?lat=abc&lon=10')).toBeNull();
    expect(placeFromQuery('?lat=95&lon=10')).toBeNull();
    expect(placeFromQuery('?lat=10&lon=-181')).toBeNull();
  });

  it('caps the name and falls back when it is missing', () => {
    expect(placeFromQuery('?lat=1&lon=2')?.name).toBe('Shared location');
    expect(placeFromQuery(`?lat=1&lon=2&name=${'x'.repeat(300)}`)?.name).toHaveLength(120);
  });

  it('strips characters a place name never has from a shared link', () => {
    const search = `?lat=1&lon=2&name=${encodeURIComponent('Pune <b>Visit evil.example/login</b>')}`;
    expect(placeFromQuery(search)?.name).toBe('Pune b Visit evil.example login b');
    expect(placeFromQuery('?lat=1&lon=2&name=%3C%3E%2F')?.name).toBe('Shared location');
  });
});

describe('rendering the redesigned page', () => {
  beforeEach(() => {
    loadPage();
  });

  it('points the scene, scale and weather strip at the live report', () => {
    renderReport(document, sampleReport(), 'Delhi, India');

    const hero = byId(document, 'reading');
    expect(hero.dataset.sky).toBe('partly_cloudy');
    expect(hero.dataset.time).toBe('day');
    expect(hero.dataset.wind).toBe('calm');
    expect(byId(document, 'scene').getAttribute('aria-label')).toBe(
      'View of Delhi, India: partly cloudy, thick haze hiding the distant towers.',
    );
    expect(byId(document, 'scene-caption').textContent).toBe('Drawn from live data at 16:00');
    expect(byId(document, 'aqi-marker').style.getPropertyValue('--pos')).toBe('60.7');

    const levels = byId(document, 'hero-levels');
    expect([...levels.querySelectorAll('dt')].map((n) => n.textContent)).toEqual(['PM2.5', 'PM10']);
    expect(levels.querySelector('dd')?.textContent).toBe('110µg/m³');

    expect(byId(document, 'weather').hidden).toBe(false);
    expect(byId(document, 'weather-icon').getAttribute('href')).toBe('#i-partly-day');
    expect(byId(document, 'weather-temp').textContent).toBe('21°C');
    expect(byId(document, 'weather-condition').textContent).toBe('Partly cloudy');
    expect(byId(document, 'weather-feels').textContent).toBe('21°C');
    expect(byId(document, 'weather-humidity').textContent).toBe('82%');
    expect(byId(document, 'weather-wind').textContent).toBe('4 km/h from W');
    expect(byId(document, 'wind-arrow').hasAttribute('hidden')).toBe(false);
    expect(byId(document, 'wind-arrow').style.getPropertyValue('--deg')).toBe('90deg');
    expect(byId(document, 'weather-uv').textContent).toBe('1, low');

    expect(byId(document, 'weather-insights').hidden).toBe(false);
    expect(byId(document, 'weather-notes').querySelectorAll('li')).toHaveLength(2);
    expect(byId(document, 'section-nav').hidden).toBe(false);
  });

  it('hides weather sections and falls back to the clock when weather is missing', () => {
    const report = sampleReport(makeSnapshot({ weather: null, observedAt: '2026-11-26T21:00' }));
    renderReport(document, report, 'Delhi, India');
    expect(byId(document, 'weather').hidden).toBe(true);
    expect(byId(document, 'weather-insights').hidden).toBe(true);
    expect(byId(document, 'reading').dataset.sky).toBe('clear');
    expect(byId(document, 'reading').dataset.time).toBe('night');
  });

  it('copes with partial weather and a neutral day', () => {
    const report = sampleReport(
      makeSnapshot({
        aqi: 30,
        pollutants: [{ id: 'pm2_5', concentration: null, aqi: 30 }],
        weather: makeWeather({
          weatherCode: null,
          windDirection: null,
          isDay: false,
          temperature: null,
        }),
      }),
    );
    renderReport(document, report, 'Clean town');
    expect(byId(document, 'weather-icon').getAttribute('href')).toBe('#i-cloud');
    expect(byId(document, 'weather-condition').textContent).toBe('Conditions unavailable');
    expect(byId(document, 'weather-temp').textContent).toBe('No data');
    expect(byId(document, 'wind-arrow').hasAttribute('hidden')).toBe(true);
    expect(byId(document, 'reading').dataset.time).toBe('night');
    expect(byId(document, 'weather-notes').textContent).toBe(
      "The weather isn't pushing the air quality up or down right now.",
    );
    expect(byId(document, 'hero-levels').querySelector('dd')?.textContent).toBe('No data');
  });

  it('marks the scene windy when the wind is strong', () => {
    const report = sampleReport(makeSnapshot({ weather: makeWeather({ windSpeed: 35 }) }));
    renderReport(document, report, 'Delhi, India');
    expect(byId(document, 'reading').dataset.wind).toBe('strong');
  });
});
