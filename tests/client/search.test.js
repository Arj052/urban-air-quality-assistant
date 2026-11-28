// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { byId } from '../../public/js/render.js';
import { SearchBox } from '../../public/js/search.js';
import { loadPage } from './dom.js';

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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @param {Partial<ConstructorParameters<typeof SearchBox>[0]>} [overrides] */
function setup(overrides = {}) {
  loadPage();
  const input = /** @type {HTMLInputElement} */ (byId(document, 'search-input'));
  const panel = byId(document, 'search-results-wrap');
  const list = byId(document, 'search-results');
  const options = {
    input,
    panel,
    list,
    search: vi.fn(async () => DELHIS),
    preview: vi.fn(async ({ latitude }) => ({
      aqi: latitude > 30 ? 40 : 205,
      category:
        latitude > 30
          ? { id: /** @type {const} */ ('good'), label: 'Good' }
          : { id: /** @type {const} */ ('very_unhealthy'), label: 'Very unhealthy' },
    })),
    onSelect: vi.fn(),
    announce: vi.fn(),
    delay: 0,
    ...overrides,
  };
  const box = new SearchBox(options);
  /** @param {string} value */
  const type = async (value) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await flush();
    await flush();
  };
  /** @param {string} key */
  const press = (key) => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  return { box, input, panel, list, options, type, press };
}

beforeEach(() => {
  // jsdom has no layout, so scrollIntoView is missing.
  Element.prototype.scrollIntoView = () => {};
});

describe('search combobox: suggestions', () => {
  it('suggests places as you type, each with its own live AQI', async () => {
    const { input, panel, list, options, type } = setup();
    await type('del');
    expect(options.search).toHaveBeenCalledWith('del', expect.anything());
    expect(panel.hidden).toBe(false);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    const rows = list.querySelectorAll('[role="option"]');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector('.result__aqi-value')?.textContent).toBe('205');
    expect(rows[1]?.querySelector('.result__aqi-value')?.textContent).toBe('40');
    expect(options.announce).toHaveBeenCalledWith('2 places. Use the arrow keys to choose.');
  });

  it('waits for two letters and closes when the query gets shorter', async () => {
    const { panel, options, type } = setup();
    await type('d');
    expect(options.search).not.toHaveBeenCalled();
    await type('de');
    expect(panel.hidden).toBe(false);
    await type('d');
    expect(panel.hidden).toBe(true);
  });
});

describe('search combobox: keyboard and choosing a place', () => {
  it('moves through suggestions with the arrow keys and wraps around', async () => {
    const { input, list, type, press } = setup();
    await type('delhi');
    const rows = list.querySelectorAll('[role="option"]');
    press('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe('search-option-0');
    expect(rows[0]?.getAttribute('aria-selected')).toBe('true');
    press('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe('search-option-1');
    press('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe('search-option-0');
    press('ArrowUp');
    expect(input.getAttribute('aria-activedescendant')).toBe('search-option-1');
  });

  it('starts from the last suggestion when you press up first', async () => {
    const { input, type, press } = setup();
    await type('delhi');
    press('ArrowUp');
    expect(input.getAttribute('aria-activedescendant')).toBe('search-option-1');
  });

  it('picks the highlighted suggestion on submit', async () => {
    const { input, panel, options, type, press, box } = setup();
    await type('delhi');
    press('ArrowDown');
    press('ArrowDown');
    expect(await box.submit()).toBe(true);
    expect(options.onSelect).toHaveBeenCalledWith({
      name: 'Delhi, California, United States',
      latitude: 37.43,
      longitude: -120.78,
    });
    expect(input.value).toBe('Delhi, California, United States');
    expect(panel.hidden).toBe(true);
  });

  it('picks the top suggestion on submit, searching first if needed', async () => {
    const { input, options, box } = setup();
    input.value = 'delhi';
    expect(await box.submit()).toBe(true);
    expect(options.onSelect).toHaveBeenCalledWith({
      name: 'Delhi, India',
      latitude: 28.65,
      longitude: 77.23,
    });
  });

  it('refuses to submit a one-letter query', async () => {
    const { input, options, box } = setup();
    input.value = 'd';
    expect(await box.submit()).toBe(false);
    expect(options.search).not.toHaveBeenCalled();
  });

  it('closes on Escape and on blur, and reopens on focus', async () => {
    const { input, panel, type, press } = setup();
    await type('delhi');
    press('Escape');
    expect(panel.hidden).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    input.dispatchEvent(new Event('focus'));
    expect(panel.hidden).toBe(false);
    input.dispatchEvent(new Event('blur'));
    expect(panel.hidden).toBe(true);
  });
});

describe('search combobox: empty results, errors and caching', () => {
  it('says so when nothing matches', async () => {
    const { list, panel, options, type, box } = setup({ search: vi.fn(async () => []) });
    await type('zzqq');
    expect(panel.hidden).toBe(false);
    expect(list.textContent).toBe('No places match "zzqq"');
    expect(options.announce).toHaveBeenCalledWith('No places found.');
    expect(await box.submit()).toBe(false);
  });

  it('shows the API message for API errors and a generic one otherwise', async () => {
    const apiError = Object.assign(new Error('Too many requests. Please wait a minute.'), {
      name: 'ApiError',
    });
    const first = setup({ search: vi.fn(async () => Promise.reject(apiError)) });
    await first.type('delhi');
    expect(first.list.textContent).toBe('Too many requests. Please wait a minute.');

    const second = setup({ search: vi.fn(async () => Promise.reject(new TypeError('boom'))) });
    await second.type('delhi');
    expect(second.list.textContent).toBe('Search failed. Try again.');
  });

  it('remembers results and AQI previews instead of fetching them twice', async () => {
    const { options, type } = setup();
    await type('delhi');
    await type('delh');
    await type('delhi');
    expect(options.search).toHaveBeenCalledTimes(2);
    expect(options.preview).toHaveBeenCalledTimes(2);
  });

  it('ignores an older search that finishes after a newer one', async () => {
    /** @type {(value: typeof DELHIS) => void} */
    let finishOld = () => {};
    const search = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (finishOld = resolve)))
      .mockImplementation(async () => [DELHIS[1]]);
    const { list, type } = setup({ search });
    await type('del');
    await type('delhi');
    finishOld(DELHIS);
    await flush();
    expect(list.querySelectorAll('[role="option"]')).toHaveLength(1);
  });

  it('leaves the AQI blank when a preview fails', async () => {
    const { list, type } = setup({ preview: vi.fn(async () => Promise.reject(new Error('down'))) });
    await type('delhi');
    expect(list.querySelector('.result__aqi')?.textContent).toBe('');
  });
});
