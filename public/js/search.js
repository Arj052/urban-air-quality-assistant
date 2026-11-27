// @ts-check
/**
 * Place search as an ARIA 1.2 combobox: suggestions appear while you type, arrow keys move
 * through them, Enter picks one, Escape closes the list. Each suggestion fills in its own live
 * AQI so two places with the same name are easy to tell apart.
 */
import { renderSearchMessage, renderSearchResults, setResultAqi } from './render.js';

/**
 * @typedef {{ id: number, name: string, region: string | null, country: string | null, latitude: number, longitude: number }} LocationResult
 * @typedef {{ name: string, latitude: number, longitude: number }} Place
 * @typedef {{ aqi: number, category: { id: import('./format.js').CategoryId, label: string } }} Preview
 */

export const MIN_QUERY = 2;

export class SearchBox {
  /**
   * @param {{
   *   input: HTMLInputElement,
   *   panel: HTMLElement,
   *   list: HTMLElement,
   *   search: (query: string, options: { signal: AbortSignal }) => Promise<LocationResult[]>,
   *   preview: (place: { latitude: number, longitude: number }, options: { signal: AbortSignal }) => Promise<Preview>,
   *   onSelect: (place: Place) => void,
   *   announce: (message: string) => void,
   *   delay?: number,
   * }} options
   */
  constructor({ input, panel, list, search, preview, onSelect, announce, delay = 250 }) {
    this.input = input;
    this.panel = panel;
    this.list = list;
    this.search = search;
    this.preview = preview;
    this.onSelect = onSelect;
    this.announce = announce;
    this.delay = delay;
    /** @type {HTMLLIElement[]} */
    this.options = [];
    this.active = -1;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this.timer = undefined;
    /** @type {AbortController | null} */
    this.controller = null;
    /** @type {Map<string, LocationResult[]>} */
    this.results = new Map();
    /** @type {Map<string, Preview>} */
    this.previews = new Map();

    input.addEventListener('input', () => this.onInput());
    input.addEventListener('keydown', (event) => this.onKeydown(event));
    input.addEventListener('blur', () => this.close());
    input.addEventListener('focus', () => {
      if (this.options.length > 0 && this.input.value.trim().length >= MIN_QUERY) this.open();
    });
  }

  onInput() {
    clearTimeout(this.timer);
    const query = this.input.value.trim();
    if (query.length < MIN_QUERY) {
      this.controller?.abort();
      this.clear();
      return;
    }
    this.timer = setTimeout(() => void this.suggest(query), this.delay);
  }

  /**
   * Fetches and shows suggestions for `query`. Returns them, or an empty list if a newer query
   * replaced this one.
   * @param {string} query
   * @returns {Promise<LocationResult[]>}
   */
  async suggest(query) {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    const key = query.toLowerCase();
    let results = this.results.get(key);
    if (!results) {
      try {
        results = await this.search(query, { signal: controller.signal });
      } catch (error) {
        if (controller.signal.aborted) return [];
        // ApiError messages are written for people (e.g. the rate-limit notice); others aren't.
        const message =
          error instanceof Error && error.name === 'ApiError'
            ? error.message
            : 'Search failed. Try again.';
        this.options = [];
        renderSearchMessage(this.list, message);
        this.open();
        this.announce(message);
        return [];
      }
      this.results.set(key, results);
    }
    if (controller.signal.aborted) return [];
    if (results.length === 0) {
      this.options = [];
      this.active = -1;
      renderSearchMessage(this.list, `No places match "${query}"`);
      this.open();
      this.announce('No places found.');
      return results;
    }
    this.options = renderSearchResults(this.list, results, (place) => this.choose(place));
    this.setActive(-1);
    this.open();
    this.announce(
      `${results.length} ${results.length === 1 ? 'place' : 'places'}. Use the arrow keys to choose.`,
    );
    this.fillPreviews(results, this.options, controller.signal);
    return results;
  }

  /**
   * @param {LocationResult[]} results
   * @param {HTMLLIElement[]} options
   * @param {AbortSignal} signal
   */
  fillPreviews(results, options, signal) {
    for (const [index, result] of results.entries()) {
      const option = options[index];
      if (!option) continue;
      const key = `${result.latitude.toFixed(2)},${result.longitude.toFixed(2)}`;
      const cached = this.previews.get(key);
      if (cached) {
        setResultAqi(option, cached);
        continue;
      }
      this.preview(result, { signal })
        .then((preview) => {
          this.previews.set(key, preview);
          setResultAqi(option, preview);
        })
        .catch(() => setResultAqi(option, null));
    }
  }

  /** @param {KeyboardEvent} event */
  onKeydown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (this.options.length === 0) return;
      event.preventDefault();
      if (this.panel.hidden) this.open();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const count = this.options.length;
      const next =
        this.active === -1 ? (step > 0 ? 0 : count - 1) : (this.active + step + count) % count;
      this.setActive(next);
    } else if (event.key === 'Escape' && !this.panel.hidden) {
      event.preventDefault();
      this.close();
    }
  }

  /**
   * Enter or the form's submit: picks the highlighted suggestion, else the first one, searching
   * right away if the suggestions aren't in yet.
   * @returns {Promise<boolean>} whether a place was chosen
   */
  async submit() {
    clearTimeout(this.timer);
    const query = this.input.value.trim();
    if (query.length < MIN_QUERY) return false;
    const pick = this.options[this.active] ?? this.options[0];
    if (pick && !this.panel.hidden) {
      pick.click();
      return true;
    }
    const results = await this.suggest(query);
    const first = this.options[0];
    if (results.length > 0 && first) {
      first.click();
      return true;
    }
    return false;
  }

  /** @param {Place} place */
  choose(place) {
    this.input.value = place.name;
    this.close();
    this.onSelect(place);
  }

  /** @param {number} index -1 for none */
  setActive(index) {
    this.active = index;
    for (const [i, option] of this.options.entries()) {
      option.setAttribute('aria-selected', String(i === index));
    }
    const current = this.options[index];
    if (current) {
      this.input.setAttribute('aria-activedescendant', current.id);
      current.scrollIntoView({ block: 'nearest' });
    } else {
      this.input.removeAttribute('aria-activedescendant');
    }
  }

  open() {
    this.panel.hidden = false;
    this.input.setAttribute('aria-expanded', 'true');
  }

  close() {
    this.panel.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.setActive(-1);
  }

  clear() {
    this.options = [];
    this.list.replaceChildren();
    this.close();
  }
}
