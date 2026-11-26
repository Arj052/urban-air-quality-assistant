import { describe, expect, it, vi } from 'vitest';
import { buildReport } from '../../src/domain/report.js';
import { describeReport, describeWeather } from '../../src/services/assistant/reportText.js';
import { composeRuleAnswer, detectIntent } from '../../src/services/assistant/ruleAssistant.js';
import { AIR_QUALITY_URL, FORECAST_URL, OpenMeteoProvider } from '../../src/services/openMeteo.js';
import { UpstreamError } from '../../src/utils/errors.js';
import {
  ADULT_WALKER,
  ASTHMATIC_RUNNER,
  jsonResponse,
  makeSnapshot,
  makeWeather,
  rawAirQualityResponse,
  rawWeatherResponse,
} from '../fixtures.js';

/** A fetch stub that answers per upstream host, like the real Open-Meteo APIs. */
function routedFetch(weather: unknown | (() => Promise<Response>)) {
  return vi.fn(async (url: URL) => {
    if (url.origin + url.pathname === FORECAST_URL) {
      return typeof weather === 'function'
        ? (weather as () => Promise<Response>)()
        : jsonResponse(weather);
    }
    return jsonResponse(rawAirQualityResponse());
  });
}

describe('OpenMeteoProvider weather', () => {
  it('maps current weather and asks for the fields it needs', async () => {
    const fetchImpl = routedFetch(rawWeatherResponse());
    const weather = await new OpenMeteoProvider({ fetchImpl }).getWeather(28.61, 77.21);
    expect(weather).toEqual(makeWeather());

    const url = fetchImpl.mock.calls[0]?.[0] as URL;
    expect(url.origin + url.pathname).toBe(FORECAST_URL);
    expect(url.searchParams.get('current')).toContain('weather_code');
    expect(url.searchParams.get('timezone')).toBe('auto');
  });

  it('treats a missing is_day flag as daytime and keeps missing values as null', async () => {
    const body = rawWeatherResponse();
    const current = body.current as Record<string, unknown>;
    delete current.is_day;
    current.uv_index = null;
    const weather = await new OpenMeteoProvider({ fetchImpl: routedFetch(body) }).getWeather(1, 1);
    expect(weather.isDay).toBe(true);
    expect(weather.uvIndex).toBeNull();
  });

  it('rejects malformed weather data', async () => {
    const provider = new OpenMeteoProvider({ fetchImpl: routedFetch({ current: { time: 5 } }) });
    await expect(provider.getWeather(1, 1)).rejects.toBeInstanceOf(UpstreamError);
  });

  it('adds weather to the air-quality snapshot', async () => {
    const fetchImpl = routedFetch(rawWeatherResponse());
    const snapshot = await new OpenMeteoProvider({ fetchImpl }).getAirQuality(28.61, 77.21);
    expect(snapshot.aqi).toBe(182);
    expect(snapshot.weather).toEqual(makeWeather());
    const hosts = fetchImpl.mock.calls.map(([url]) => url.origin + url.pathname);
    expect(hosts).toEqual([AIR_QUALITY_URL, FORECAST_URL]);
  });

  it('still returns air quality when the weather request fails', async () => {
    const fetchImpl = routedFetch(async () => jsonResponse({ error: true }, 500));
    const snapshot = await new OpenMeteoProvider({ fetchImpl }).getAirQuality(28.61, 77.21);
    expect(snapshot.aqi).toBe(182);
    expect(snapshot.weather).toBeNull();
  });
});

describe('weather in the report', () => {
  it('summarises the weather and how it affects the air', () => {
    const report = buildReport(makeSnapshot(), ASTHMATIC_RUNNER);
    expect(report.weather?.condition?.id).toBe('partly_cloudy');
    expect(report.weather?.insights[0]).toMatch(/wind is almost still/);
  });

  it('is null when the snapshot has no weather', () => {
    expect(buildReport(makeSnapshot({ weather: null }), ADULT_WALKER).weather).toBeNull();
    const withoutWeather = makeSnapshot();
    delete withoutWeather.weather;
    expect(buildReport(withoutWeather, ADULT_WALKER).weather).toBeNull();
  });
});

describe('weather in the assistant context', () => {
  it('describes the weather for the language model', () => {
    const text = describeReport(buildReport(makeSnapshot(), ASTHMATIC_RUNNER), 'Delhi');
    expect(text).toContain(
      'Weather now: Partly cloudy, 21.4°C (feels like 20.8°C), humidity 82%, wind 4.3 km/h from W, UV index 1.2 (low), daytime',
    );
    expect(text).toContain('How the weather is affecting the air:');
  });

  it('handles missing weather values', () => {
    const report = buildReport(
      makeSnapshot({
        weather: makeWeather({
          weatherCode: null,
          temperature: null,
          apparentTemperature: null,
          humidity: null,
          windSpeed: null,
          windDirection: null,
          uvIndex: null,
          isDay: false,
        }),
        aqi: 30,
        pollutants: [{ id: 'pm2_5', concentration: 7, aqi: 30 }],
      }),
      ADULT_WALKER,
    );
    expect(describeWeather(report.weather)).toEqual([
      'Weather now: conditions unknown, n/a (feels like n/a), humidity n/a, wind n/a, UV index n/a, night-time',
    ]);
    expect(describeWeather(null)).toEqual(['Weather: unavailable']);
  });

  it('leaves out the wind direction when it is unknown', () => {
    const report = buildReport(
      makeSnapshot({ weather: makeWeather({ windDirection: null }) }),
      ADULT_WALKER,
    );
    expect(describeWeather(report.weather)[0]).toContain('wind 4.3 km/h,');
  });
});

describe('rule-based weather answers', () => {
  it.each([
    ['Will the rain clean the air?', 'weather'],
    ['Is it windy today?', 'weather'],
    ['Why is it so humid and foggy?', 'weather'],
    ['Should I open the windows?', 'indoor'],
    ['Is it too hot to go for a run?', 'exercise'],
    ['Will it rain tomorrow?', 'weather'],
    ['When will the air get better?', 'timing'],
  ])('routes "%s" to %s', (question, intent) => {
    expect(detectIntent(question)).toBe(intent);
  });

  const ask = (question: string, snapshot = makeSnapshot()) =>
    composeRuleAnswer({
      question,
      history: [],
      report: buildReport(snapshot, ASTHMATIC_RUNNER),
      locationName: 'Delhi',
    });

  it('describes the weather and its effect on the air', () => {
    const answer = ask('Is the weather making the air worse?');
    expect(answer).toContain(
      'Partly cloudy, 21°C in Delhi, with humidity at 82% and wind at 4 km/h from the west.',
    );
    expect(answer).toContain('The wind is almost still');
  });

  it('says so when the weather is neutral', () => {
    const answer = ask(
      'How is the weather?',
      makeSnapshot({
        aqi: 30,
        pollutants: [{ id: 'pm2_5', concentration: 7, aqi: 30 }],
        weather: makeWeather({ windDirection: null, humidity: null }),
      }),
    );
    expect(answer).toContain('Partly cloudy, 21°C in Delhi, with wind at 4 km/h.');
    expect(answer).toContain("The weather isn't making the air noticeably better or worse");
  });

  it('copes with missing weather', () => {
    expect(ask('Is it windy?', makeSnapshot({ weather: null }))).toMatch(
      /^Current weather data isn't available here/,
    );
    const blank = ask(
      'Is it windy?',
      makeSnapshot({
        weather: makeWeather({
          temperature: null,
          weatherCode: null,
          windSpeed: null,
          humidity: null,
        }),
      }),
    );
    expect(blank).toMatch(/^Right now the US AQI in Delhi is 182/);
  });
});
