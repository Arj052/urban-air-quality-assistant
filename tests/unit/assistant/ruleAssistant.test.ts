import { describe, expect, it } from 'vitest';
import type { UserProfile } from '../../../src/domain/health.js';
import { buildReport } from '../../../src/domain/report.js';
import type { AirQualitySnapshot } from '../../../src/domain/types.js';
import {
  composeRuleAnswer,
  detectIntent,
  relativeDay,
  RuleBasedAssistant,
} from '../../../src/services/assistant/ruleAssistant.js';
import { ADULT_WALKER, ASTHMATIC_RUNNER, makeHourly, makeSnapshot } from '../../fixtures.js';

function ask(
  question: string,
  {
    profile = ADULT_WALKER,
    snapshot = makeSnapshot(),
    locationName = 'Delhi, India' as string | null,
  } = {},
): string {
  return composeRuleAnswer({
    question,
    history: [],
    report: buildReport(snapshot, profile),
    locationName,
  });
}

const cleanSnapshot = (): AirQualitySnapshot =>
  makeSnapshot({
    aqi: 35,
    pollutants: [{ id: 'pm2_5', concentration: 7, aqi: 35 }],
    hourly: makeHourly(undefined, 72, () => 35),
  });

const ozoneSnapshot = (): AirQualitySnapshot =>
  makeSnapshot({
    aqi: 160,
    pollutants: [
      { id: 'ozone', concentration: 210, aqi: 160 },
      { id: 'pm2_5', concentration: 10, aqi: 52 },
    ],
  });

describe('detectIntent', () => {
  it.each([
    ['Should I wear an N95?', 'mask'],
    ['Can I open the windows?', 'indoor'],
    ['Is it OK for my kids to play?', 'children'],
    ['Can I go for a run?', 'exercise'],
    ['When will it get better?', 'timing'],
    ['What is PM2.5?', 'pollutant'],
    ['Hello', 'summary'],
  ])('%s -> %s', (question, intent) => {
    expect(detectIntent(question)).toBe(intent);
  });
});

describe('relativeDay', () => {
  it('describes today, tomorrow and later dates', () => {
    expect(relativeDay('2026-11-26T20:00', '2026-11-26T16:00')).toBe('today');
    expect(relativeDay('2026-11-27T08:00', '2026-11-26T16:00')).toBe('tomorrow');
    expect(relativeDay('2026-11-29T08:00', '2026-11-26T16:00')).toBe('on 2026-11-29');
  });
});

describe('composeRuleAnswer', () => {
  it('answers exercise questions with personal risk and a better time', () => {
    const answer = ask('Is it safe to go for a run?', { profile: ASTHMATIC_RUNNER });
    expect(answer).toContain('Right now the US AQI in Delhi, India is 182 (Unhealthy)');
    expect(answer).toContain('your personal risk is very high');
    expect(answer).toContain('tomorrow from 08:00 to 10:00');
  });

  it('skips the better-time hint when the risk is already low', () => {
    const answer = ask('Can I go for a walk?', { snapshot: cleanSnapshot() });
    expect(answer).toContain('your personal risk is low');
    expect(answer).not.toContain('cleanest');
  });

  it('recommends respirators for particle pollution', () => {
    expect(ask('Do I need a mask?')).toMatch(/N95 or FFP2 respirator reduces/);
  });

  it('says masks will not help against gases', () => {
    expect(ask('Do I need a mask?', { snapshot: ozoneSnapshot() })).toMatch(
      /won't help much: the main pollutant is O₃/,
    );
  });

  it('says masks are unnecessary in clean air', () => {
    expect(ask('mask?', { snapshot: cleanSnapshot() })).toMatch(/isn't necessary/);
  });

  it('gives indoor advice for polluted and clean air', () => {
    expect(ask('Should I open the windows?')).toMatch(/Keep windows and doors closed/);
    expect(ask('Should I open the windows?', { snapshot: cleanSnapshot() })).toMatch(
      /fine to open windows/,
    );
  });

  it('assesses risk for children playing', () => {
    expect(ask('Can the kids play outside?')).toMatch(/risk is very high\. Keep children indoors/);
    expect(ask('Can the kids play outside?', { snapshot: cleanSnapshot() })).toMatch(
      /Outdoor play is fine/,
    );
  });

  it('describes timing with trend, window and peak', () => {
    const answer = ask('When is the best time to go out?');
    expect(answer).toContain('expected to get worse');
    expect(answer).toContain(
      'The worst hour in the next 24 hours is expected today at 21:00 (AQI 220)',
    );
  });

  it('explains the pollutant asked about, or the main one', () => {
    expect(ask('What is ozone?')).toMatch(/^O₃ \(ground-level ozone\) comes mainly from/);
    expect(ask('Why is it so bad?')).toMatch(/PM2\.5 .* It is the main pollutant here today\./);
    expect(ask('Tell me about pm2.5')).toContain('7.3× the WHO 24-hour guideline of 15 µg/m³');
  });

  it('handles pollutants without a reading', () => {
    expect(
      ask('what is carbon monoxide', {
        snapshot: makeSnapshot({ pollutants: [{ id: 'pm2_5', concentration: 110, aqi: 182 }] }),
      }),
    ).toContain('There is no current reading for it here.');
  });

  it('summarises by default and works without a location name', () => {
    const answer = ask('Hi there', { locationName: null });
    expect(answer).toContain('at your location');
    expect(answer).toContain('Moderate risk');
  });

  it('puts urgent symptom advice first', () => {
    expect(ask('I have chest pain, can I walk?')).toMatch(/^Seek urgent medical help/);
  });
});

describe('RuleBasedAssistant', () => {
  it('streams the answer sentence by sentence', async () => {
    const assistant = new RuleBasedAssistant();
    const chunks: string[] = [];
    for await (const chunk of assistant.streamAnswer({
      question: 'Should I wear a mask?',
      history: [],
      report: buildReport(makeSnapshot(), ADULT_WALKER as UserProfile),
      locationName: null,
    })) {
      chunks.push(chunk);
    }
    expect(assistant.source).toBe('rules');
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(
      composeRuleAnswer({
        question: 'Should I wear a mask?',
        history: [],
        report: buildReport(makeSnapshot(), ADULT_WALKER),
        locationName: null,
      }),
    );
  });
});
