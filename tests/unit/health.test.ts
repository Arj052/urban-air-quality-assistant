import { describe, expect, it } from 'vitest';
import {
  assessRisk,
  buildHealthAdvice,
  isSensitive,
  SEEK_HELP_MESSAGE,
  type UserProfile,
} from '../../src/domain/health.js';
import { ADULT_WALKER, ASTHMATIC_RUNNER } from '../fixtures.js';

const profile = (overrides: Partial<UserProfile>): UserProfile => ({
  ...ADULT_WALKER,
  ...overrides,
});

describe('isSensitive', () => {
  it('treats healthy adults as the general public', () => {
    expect(isSensitive(ADULT_WALKER)).toBe(false);
  });

  it.each<Partial<UserProfile>>([
    { conditions: ['respiratory'] },
    { conditions: ['pregnancy'] },
    { ageGroup: 'child' },
    { ageGroup: 'older_adult' },
  ])('treats %o as sensitive', (overrides) => {
    expect(isSensitive(profile(overrides))).toBe(true);
  });
});

describe('assessRisk', () => {
  it.each([
    [30, 'low'],
    [80, 'low'],
    [130, 'low'],
    [180, 'moderate'],
    [250, 'high'],
    [400, 'very_high'],
  ])('healthy adult walking at AQI %i -> %s', (aqi, expected) => {
    expect(assessRisk(aqi, ADULT_WALKER)).toBe(expected);
  });

  it.each([
    [30, 'low'],
    [80, 'moderate'],
    [130, 'moderate'],
    [180, 'high'],
    [250, 'very_high'],
  ])('sensitive adult walking at AQI %i -> %s', (aqi, expected) => {
    expect(assessRisk(aqi, profile({ conditions: ['cardiovascular'] }))).toBe(expected);
  });

  it('raises risk for vigorous exercise once air is above good', () => {
    expect(assessRisk(30, profile({ activity: 'running' }))).toBe('low');
    expect(assessRisk(80, profile({ activity: 'running' }))).toBe('moderate');
    expect(assessRisk(180, ASTHMATIC_RUNNER)).toBe('very_high');
  });

  it('raises risk for prolonged outdoor work from sensitive-group levels', () => {
    expect(assessRisk(80, profile({ activity: 'outdoor_work' }))).toBe('low');
    expect(assessRisk(130, profile({ activity: 'outdoor_work' }))).toBe('moderate');
  });

  it('never exceeds very high', () => {
    expect(assessRisk(480, ASTHMATIC_RUNNER)).toBe('very_high');
  });
});

describe('buildHealthAdvice', () => {
  it('keeps advice short and positive when the air is good', () => {
    const advice = buildHealthAdvice(25, 'pm2_5', ADULT_WALKER);
    expect(advice.riskLevel).toBe('low');
    expect(advice.recommendations).toEqual(['Conditions are suitable for a walk.']);
    expect(advice.seekHelp).toBe(SEEK_HELP_MESSAGE);
  });

  it('recommends respirators when particles dominate at unhealthy levels', () => {
    const advice = buildHealthAdvice(182, 'pm2_5', ASTHMATIC_RUNNER);
    const text = advice.recommendations.join(' ');
    expect(advice.riskLevel).toBe('very_high');
    expect(advice.headline).toMatch(/stay indoors/i);
    expect(text).toMatch(/N95/);
    expect(text).toMatch(/HEPA/);
    expect(text).toMatch(/inhaler/);
  });

  it('explains that masks do not filter gases', () => {
    const advice = buildHealthAdvice(160, 'ozone', ADULT_WALKER);
    const text = advice.recommendations.join(' ');
    expect(text).toMatch(/do not filter gases/);
    expect(text).toMatch(/afternoon/);
    expect(text).not.toMatch(/N95/);
  });

  it('gives traffic advice for nitrogen dioxide and commuters', () => {
    const advice = buildHealthAdvice(90, 'nitrogen_dioxide', profile({ activity: 'commuting' }));
    const text = advice.recommendations.join(' ');
    expect(text).toMatch(/busy roads/);
    expect(text).toMatch(/recirculate/);
  });

  it('adds group-specific guidance', () => {
    const text = (p: UserProfile) => buildHealthAdvice(160, null, p).recommendations.join(' ');
    expect(text(profile({ ageGroup: 'child' }))).toMatch(/Children/);
    expect(text(profile({ ageGroup: 'older_adult' }))).toMatch(/older adults/);
    expect(text(profile({ conditions: ['cardiovascular'] }))).toMatch(/chest pain/);
    expect(text(profile({ conditions: ['pregnancy'] }))).toMatch(/pregnancy/);
  });
});
