// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  byId,
  h,
  renderReport,
  renderRichText,
  renderSearchMessage,
  renderSearchResults,
  setResultAqi,
} from '../../public/js/render.js';
import { makeHourly, makeSnapshot } from '../fixtures.ts';
import { loadPage, sampleReport } from './dom.js';

beforeEach(() => {
  loadPage();
});

describe('h', () => {
  it('creates elements without interpreting HTML', () => {
    const node = h('p', {
      className: 'x',
      text: '<img src=x onerror=alert(1)>',
      attrs: { id: 'p1' },
      dataset: { a: 'b' },
    });
    expect(node.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(node.querySelector('img')).toBeNull();
    expect(node.id).toBe('p1');
    expect(node.dataset.a).toBe('b');
  });

  it('throws for missing elements', () => {
    expect(() => byId(document, 'does-not-exist')).toThrow(/Missing element/);
  });
});

describe('renderRichText', () => {
  it('renders paragraphs, bullet lists and bold text', () => {
    const container = document.createElement('div');
    renderRichText(
      container,
      '## Short answer\nNot right now.\n\n- Wear an **N95**\n* Close windows\n1. Rest\nThanks',
    );
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs[0]?.textContent).toBe('Short answer');
    expect(container.querySelectorAll('li')).toHaveLength(3);
    expect(container.querySelector('strong')?.textContent).toBe('N95');
    expect(paragraphs[paragraphs.length - 1]?.textContent).toBe('Thanks');
  });

  it('never creates elements from model output', () => {
    const container = document.createElement('div');
    renderRichText(container, '<script>alert(1)</script> **<b>x</b>**');
    expect(container.querySelector('script, b')).toBeNull();
    expect(container.textContent).toContain('<script>');
  });
});

describe('renderSearchResults', () => {
  const DELHIS = [
    {
      id: 1,
      name: 'Delhi',
      region: 'National Capital Territory of Delhi',
      country: 'India',
      latitude: 28.65,
      longitude: 77.23,
    },
    {
      id: 2,
      name: 'Delhi',
      region: 'California',
      country: 'United States',
      latitude: 37.43,
      longitude: -120.78,
    },
  ];

  it('renders one listbox option per place and reports the selection', () => {
    const list = byId(document, 'search-results');
    const onSelect = vi.fn();
    const [first, second] = renderSearchResults(list, DELHIS, onSelect);
    expect(list.querySelectorAll('[role="option"]')).toHaveLength(2);
    expect(first?.id).toBe('search-option-0');
    expect(first?.getAttribute('aria-selected')).toBe('false');
    expect(first?.querySelector('.result__name')?.textContent).toBe('Delhi');
    expect(first?.querySelector('.result__where')?.textContent).toBe('India');
    expect(second?.querySelector('.result__where')?.textContent).toBe('California, United States');
    second?.click();
    expect(onSelect).toHaveBeenCalledWith({
      name: 'Delhi, California, United States',
      latitude: 37.43,
      longitude: -120.78,
    });
  });

  it('fills in a live AQI preview once it loads, per row', () => {
    const list = byId(document, 'search-results');
    const [first, second] = renderSearchResults(list, DELHIS, vi.fn());
    if (!first || !second) throw new Error('expected two rows');
    expect(first.querySelector('.result__aqi')?.textContent).toBe('');
    setResultAqi(first, { aqi: 197, category: { id: 'unhealthy', label: 'Unhealthy' } });
    const aqi = first.querySelector('.result__aqi');
    expect(aqi?.textContent).toBe('AQI 197 Unhealthy');
    expect(aqi?.querySelector('.result__aqi-value')?.textContent).toBe('197');
    expect(aqi?.getAttribute('data-category')).toBe('unhealthy');

    setResultAqi(first, null);
    expect(first.querySelector('.result__aqi')?.textContent).toBe('');
    expect(first.querySelector('.result__aqi')?.hasAttribute('data-category')).toBe(false);
    setResultAqi(second, null);
    expect(second.querySelector('.result__aqi')?.textContent).toBe('');
  });

  it('shows a message row that is not selectable', () => {
    const list = byId(document, 'search-results');
    renderSearchMessage(list, 'No places match "zzz"');
    const row = list.querySelector('[role="option"]');
    expect(row?.textContent).toBe('No places match "zzz"');
    expect(row?.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('renderReport', () => {
  it('fills in the reading, advice, forecast and pollutants', () => {
    renderReport(document, sampleReport(), 'Delhi, India');

    expect(document.body.dataset.air).toBe('unhealthy');
    expect(byId(document, 'empty-state').hidden).toBe(true);
    expect(byId(document, 'place-name').textContent).toBe('Delhi, India');
    expect(byId(document, 'aqi-value').textContent).toBe('182');
    expect(byId(document, 'aqi-category').textContent).toBe('Unhealthy');
    // The giant background word is decoration: drawn by CSS, never part of the page's text.
    expect(byId(document, 'hero-ghost').dataset.label).toBe('Unhealthy');
    expect(byId(document, 'hero-ghost').textContent).toBe('');
    expect(byId(document, 'observed-at').getAttribute('datetime')).toBe('2026-11-26T16:00');
    expect(byId(document, 'dominant').textContent).toBe(
      'Main pollutant: fine particles (PM2.5), 7.3× the WHO guideline.',
    );

    expect(byId(document, 'advice').hidden).toBe(false);
    expect(byId(document, 'risk-badge').textContent).toBe('Very high risk');
    expect(byId(document, 'risk-badge').dataset.risk).toBe('very_high');
    expect(byId(document, 'recommendations').children.length).toBeGreaterThan(2);

    const bars = byId(document, 'ribbon').querySelectorAll('li');
    expect(bars).toHaveLength(24);
    expect(bars[0]?.dataset.category).toBe('unhealthy');
    expect(bars[0]?.querySelector('.visually-hidden')?.textContent).toBe(
      '16:00 today: AQI 182, Unhealthy',
    );
    const best = byId(document, 'ribbon').querySelectorAll('li[data-best]');
    expect(best).toHaveLength(2);
    expect(best[0]?.textContent).toContain('part of the best window');
    expect(byId(document, 'best-window').textContent).toMatch(/tomorrow 08:00–10:00/);
    expect(byId(document, 'forecast-rows').querySelectorAll('tr')).toHaveLength(24);

    const rows = byId(document, 'pollutant-rows').querySelectorAll('tr');
    expect(rows).toHaveLength(6);
    expect(rows[0]?.querySelector('th')?.textContent).toBe('PM2.5Fine particles');
    expect(rows[0]?.querySelector('.ratio')?.getAttribute('data-level')).toBe('far_above');
  });

  it('copes with missing data', () => {
    const report = sampleReport(
      makeSnapshot({
        pollutants: [{ id: 'pm2_5', concentration: null, aqi: null }],
        hourly: makeHourly(undefined, 72, (h) => (h === 17 ? null : 40)),
        aqi: 40,
      }),
    );
    renderReport(document, report, 'Nowhere');
    expect(byId(document, 'dominant').textContent).toBe('Main pollutant: not reported.');
    const bars = byId(document, 'ribbon').querySelectorAll('li');
    expect(bars[1]?.dataset.category).toBeUndefined();
    expect(bars[1]?.textContent).toContain('AQI unknown, no data');
    expect(byId(document, 'forecast-rows').textContent).toContain('No data');
  });

  it('omits the guideline note when the main pollutant is within it', () => {
    const report = sampleReport(
      makeSnapshot({ aqi: 30, pollutants: [{ id: 'pm2_5', concentration: 7, aqi: 30 }] }),
    );
    renderReport(document, report, 'Clean town');
    expect(byId(document, 'dominant').textContent).toBe('Main pollutant: fine particles (PM2.5).');
  });
});
