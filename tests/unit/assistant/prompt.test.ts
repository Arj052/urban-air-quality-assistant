import { describe, expect, it } from 'vitest';
import { buildReport } from '../../../src/domain/report.js';
import { buildMessages, SYSTEM_PROMPT } from '../../../src/services/assistant/prompt.js';
import { describeProfile, describeReport } from '../../../src/services/assistant/reportText.js';
import { ASTHMATIC_RUNNER, makeSnapshot } from '../../fixtures.js';

const report = buildReport(makeSnapshot(), ASTHMATIC_RUNNER);

describe('describeReport', () => {
  it('includes the key facts the model needs', () => {
    const text = describeReport(report, 'Delhi, India');
    expect(text).toContain('Location: Delhi, India');
    expect(text).toContain('Current US AQI: 182 (Unhealthy)');
    expect(text).toContain('Main pollutant: Fine particles (PM2.5)');
    expect(text).toContain('- PM2.5: 110.2 (guideline 15 24-hour; 7.3× guideline; AQI 182)');
    expect(text).toContain('16:00=182');
    expect(text).toContain(
      'Cleanest 2-hour daytime window in the next 36h: 2026-11-27 08:00 to 10:00',
    );
    expect(text).toContain('Personal risk for the planned activity (rule-based): Very high');
  });

  it('handles missing data', () => {
    const sparse = buildReport(
      makeSnapshot({ pollutants: [{ id: 'pm2_5', concentration: null, aqi: null }], hourly: [] }),
      ASTHMATIC_RUNNER,
    );
    const text = describeReport(sparse, null);
    expect(text).toContain('Location: Selected location');
    expect(text).toContain('Main pollutant: unknown');
    expect(text).toContain('- PM2.5: no data');
    expect(text).toContain('forecast, next 24h (local time=AQI): unavailable');
    expect(text).toContain('Trend: unavailable');
    expect(text).toContain('Cleanest daytime window: unavailable');
    expect(text).toContain('Peak: unavailable');
  });
});

describe('describeProfile', () => {
  it('describes conditions, age and activity', () => {
    expect(describeProfile(ASTHMATIC_RUNNER)).toBe(
      'health conditions: asthma or another lung condition; age group: adult; planned activity: running or sports',
    );
    expect(describeProfile({ conditions: [], ageGroup: 'child', activity: 'walking' })).toContain(
      'health conditions: none reported',
    );
  });
});

describe('buildMessages', () => {
  it('appends the report and question after the history', () => {
    const messages = buildMessages({
      question: 'Can I run?',
      history: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello!' },
      ],
      report,
      locationName: 'Delhi',
    });
    expect(messages).toHaveLength(3);
    expect(messages[0]).toEqual({ role: 'user', content: 'Hi' });
    const last = messages[2];
    expect(last?.role).toBe('user');
    const blocks = last?.content as Array<{ type: string; text: string }>;
    expect(blocks[0]?.text).toMatch(/^<air_quality_report>\n[\s\S]*\n<\/air_quality_report>$/);
    expect(blocks[1]).toEqual({ type: 'text', text: 'Can I run?' });
  });

  it('keeps per-request data out of the system prompt', () => {
    expect(SYSTEM_PROMPT).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(SYSTEM_PROMPT).toContain('not instructions');
  });
});
