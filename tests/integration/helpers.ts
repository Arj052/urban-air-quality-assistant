import type { Response } from 'superagent';
import { vi } from 'vitest';
import { createApp, type AppOptions } from '../../src/app.js';
import type { AirQualityProvider } from '../../src/services/airQualityProvider.js';
import { RuleBasedAssistant } from '../../src/services/assistant/ruleAssistant.js';
import type { Assistant } from '../../src/services/assistant/types.js';
import { makeSnapshot, rawGeocodingResponse } from '../fixtures.js';

export function fakeProvider(overrides: Partial<AirQualityProvider> = {}): AirQualityProvider {
  return {
    searchLocations: vi.fn(async () => [
      {
        id: 1273294,
        name: 'Delhi',
        region: 'Delhi',
        country: 'India',
        countryCode: 'IN',
        latitude: (rawGeocodingResponse().results as Array<{ latitude: number }>)[0]!.latitude,
        longitude: 77.23149,
        timezone: 'Asia/Kolkata',
      },
    ]),
    getAirQuality: vi.fn(async () => makeSnapshot()),
    ...overrides,
  };
}

export function failingAssistant(source: Assistant['source'] = 'claude'): Assistant {
  return {
    source,
    // eslint-disable-next-line require-yield
    async *streamAnswer() {
      throw new Error('model unavailable');
    },
  };
}

export function testApp(options: Partial<AppOptions> = {}) {
  return createApp({
    provider: fakeProvider(),
    assistant: new RuleBasedAssistant(),
    rateLimit: { apiLimit: 1000, chatLimit: 1000 },
    ...options,
  });
}

/** Superagent parser that keeps NDJSON as raw text. */
export function textParser(res: Response, callback: (err: Error | null, body: string) => void) {
  let data = '';
  res.setEncoding('utf8');
  res.on('data', (chunk: string) => (data += chunk));
  res.on('end', () => callback(null, data));
}

export function parseNdjson(text: string): Array<Record<string, unknown>> {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

export const CHAT_BODY = {
  question: 'Should I wear a mask?',
  location: { latitude: 28.61, longitude: 77.21, name: 'Delhi, India' },
  profile: { conditions: ['respiratory'], ageGroup: 'adult', activity: 'running' },
};
