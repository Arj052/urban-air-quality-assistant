// @ts-check
/** Entry point: wires the page together. Logic lives in the imported modules. */
import { ApiError, fetchAirQuality, searchLocations } from './api.js';
import { Chat } from './chat.js';
import { airQualityQuery, placeFromQuery, placeQuery } from './format.js';
import { byId, renderReport, renderSearchResults, setResultAqi } from './render.js';
import { loadState, saveState } from './storage.js';

/** @typedef {{ name: string, latitude: number, longitude: number }} Place */
/** @typedef {{ conditions: string[], ageGroup: string, activity: string }} Profile */

const doc = document;
const searchForm = /** @type {HTMLFormElement} */ (byId(doc, 'search-form'));
const searchInput = /** @type {HTMLInputElement} */ (byId(doc, 'search-input'));
const searchError = byId(doc, 'search-error');
const resultsWrap = byId(doc, 'search-results-wrap');
const resultsList = byId(doc, 'search-results');
const locateButton = /** @type {HTMLButtonElement} */ (byId(doc, 'locate-button'));
const themeToggle = /** @type {HTMLButtonElement} */ (byId(doc, 'theme-toggle'));
const themeToggleLabel = byId(doc, 'theme-toggle-label');
const themeColorMeta = /** @type {HTMLMetaElement} */ (byId(doc, 'theme-color-meta'));
const profileForm = /** @type {HTMLFormElement} */ (byId(doc, 'profile-form'));
const status = byId(doc, 'status');
const loading = byId(doc, 'reading-loading');
const errorBox = byId(doc, 'reading-error');
const errorMessage = byId(doc, 'reading-error-message');
const placeHeading = byId(doc, 'place-name');
const aqiValue = byId(doc, 'aqi-value');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/**
 * Counts the big AQI number up from the last value shown. Purely visual: the final value is
 * already in the DOM, and screen readers get the result through the status message.
 * @param {number} target
 */
function countUp(target) {
  const from = Number(aqiValue.dataset.shown ?? 0);
  aqiValue.dataset.shown = String(target);
  if (reducedMotion.matches || from === target) return;
  const started = performance.now();
  const duration = 900;
  /** @param {number} now */
  const step = (now) => {
    const progress = Math.min(1, (now - started) / duration);
    const eased = 1 - (1 - progress) ** 3;
    aqiValue.textContent = String(Math.round(from + (target - from) * eased));
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const shareButton = /** @type {HTMLButtonElement} */ (byId(doc, 'share-button'));
const shareLabel = byId(doc, 'share-label');

const saved = loadState();
/**
 * @type {{ place: Place | null, profile: Profile, report: unknown,
 *   controller: AbortController | null, theme: 'light' | 'dark' }}
 */
const state = {
  // A shared link wins over the place saved on this device.
  place: placeFromQuery(location.search) ?? saved.place ?? null,
  profile: saved.profile ?? { conditions: [], ageGroup: 'adult', activity: 'walking' },
  report: null,
  controller: null,
  // Light by default, regardless of the system theme; dark is an explicit, remembered choice.
  theme: saved.theme === 'dark' ? 'dark' : 'light',
};

/** @param {string} message */
function announce(message) {
  status.textContent = message;
}

/** @param {string} message empty string clears */
function showSearchError(message) {
  searchError.textContent = message;
  searchError.hidden = message === '';
  searchInput.setAttribute('aria-invalid', message === '' ? 'false' : 'true');
}

function persist() {
  saveState({
    ...(state.place ? { place: state.place } : {}),
    profile: state.profile,
    theme: state.theme,
  });
}

/** @param {'light' | 'dark'} theme */
function applyTheme(theme) {
  doc.documentElement.dataset.theme = theme;
  themeColorMeta.content = theme === 'dark' ? '#0e1418' : '#ece6dc';
  themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
  themeToggleLabel.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
}

applyTheme(state.theme);
themeToggle.addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  applyTheme(state.theme);
  persist();
});

/** @returns {Profile} */
function readProfile() {
  const data = new FormData(profileForm);
  return {
    conditions: data.getAll('conditions').map(String),
    ageGroup: String(data.get('ageGroup') ?? 'adult'),
    activity: String(data.get('activity') ?? 'walking'),
  };
}

/** @param {Profile} profile */
function writeProfile(profile) {
  const age = /** @type {HTMLSelectElement} */ (byId(doc, 'age-group'));
  const activity = /** @type {HTMLSelectElement} */ (byId(doc, 'activity'));
  age.value = profile.ageGroup;
  activity.value = profile.activity;
  for (const box of profileForm.querySelectorAll('input[name="conditions"]')) {
    const input = /** @type {HTMLInputElement} */ (box);
    input.checked = profile.conditions.includes(input.value);
  }
}

/**
 * Loads and renders the report for the current place and profile.
 * @param {{ focus?: boolean }} [options] move focus to the result (after a user picks a place)
 */
async function loadReport({ focus = false } = {}) {
  const place = state.place;
  if (!place) return;
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;

  loading.hidden = false;
  errorBox.hidden = true;
  announce(`Getting air quality for ${place.name}.`);
  try {
    const report = await fetchAirQuality(airQualityQuery(place, state.profile), {
      signal: controller.signal,
    });
    state.report = report;
    renderReport(doc, report, place.name);
    countUp(report.aqi);
    // Keep the address bar pointing at this place, so the page can be bookmarked or shared.
    history.replaceState(null, '', `?${placeQuery(place)}`);
    announce(
      `${place.name}: US AQI ${report.aqi}, ${report.category.label}. ${report.advice.riskLabel} risk for you.`,
    );
    if (focus) placeHeading.focus();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    const message = error instanceof ApiError ? error.message : 'Could not load air quality.';
    errorMessage.textContent = message;
    errorBox.hidden = false;
    announce(message);
  } finally {
    if (state.controller === controller) loading.hidden = true;
  }
}

/** @param {Place} place */
function selectPlace(place) {
  state.place = place;
  resultsWrap.hidden = true;
  persist();
  void loadReport({ focus: true });
}

/**
 * @param {string} query
 * @param {{ pickFirst?: boolean }} [options]
 */
async function runSearch(query, { pickFirst = false } = {}) {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    showSearchError('Enter at least 2 letters of a city name.');
    searchInput.focus();
    return;
  }
  showSearchError('');
  announce('Searching.');
  try {
    const results = await searchLocations(trimmed);
    if (results.length === 0) {
      showSearchError(`No places match "${trimmed}". Check the spelling or try a nearby city.`);
      announce('No places found.');
      return;
    }
    if (pickFirst || results.length === 1) {
      renderSearchResults(resultsList, results.slice(0, 1), selectPlace);
      selectPlace(placeFrom(results[0]));
      return;
    }
    const buttons = renderSearchResults(resultsList, results, selectPlace);
    resultsWrap.hidden = false;
    announce(`${results.length} places found. Choose one from the list.`);
    loadResultPreviews(results, buttons);
  } catch (error) {
    showSearchError(error instanceof ApiError ? error.message : 'Search failed. Please try again.');
  }
}

/** @type {AbortController | null} */
let previewController = null;

/**
 * Fills in each disambiguation chip with its own live AQI, so identically-named places (a
 * village in Iowa versus a capital of 30 million) are easy to tell apart at a glance.
 * @param {Array<{ latitude: number, longitude: number }>} results
 * @param {HTMLButtonElement[]} buttons same order as `results`, from renderSearchResults
 */
function loadResultPreviews(results, buttons) {
  previewController?.abort();
  const controller = new AbortController();
  previewController = controller;
  for (const [index, result] of results.entries()) {
    const query = new URLSearchParams({
      lat: String(result.latitude),
      lon: String(result.longitude),
    }).toString();
    void fetchAirQuality(query, { signal: controller.signal })
      .then((report) => setResultAqi(buttons[index], report))
      .catch(() => setResultAqi(buttons[index], null));
  }
}

/**
 * @param {{ name: string, region: string | null, country: string | null, latitude: number, longitude: number }} result
 * @returns {Place}
 */
function placeFrom(result) {
  const name = [result.name, result.country].filter(Boolean).join(', ');
  return { name, latitude: result.latitude, longitude: result.longitude };
}

function locate() {
  if (!('geolocation' in navigator)) {
    showSearchError('Your browser cannot share your location. Search for your city instead.');
    return;
  }
  showSearchError('');
  locateButton.disabled = true;
  announce('Finding your location.');
  navigator.geolocation.getCurrentPosition(
    (position) => {
      locateButton.disabled = false;
      selectPlace({
        name: 'Your location',
        latitude: Math.round(position.coords.latitude * 100) / 100,
        longitude: Math.round(position.coords.longitude * 100) / 100,
      });
    },
    (error) => {
      locateButton.disabled = false;
      const messages = {
        1: 'Location access is turned off. Allow it in your browser, or search for your city.',
        2: 'Your location is unavailable right now. Search for your city instead.',
        3: 'Finding your location took too long. Try again or search for your city.',
      };
      showSearchError(messages[/** @type {1|2|3} */ (error.code)] ?? messages[2]);
    },
    { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 },
  );
}

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void runSearch(searchInput.value);
});
searchInput.addEventListener('input', () => showSearchError(''));
searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !resultsWrap.hidden) {
    resultsWrap.hidden = true;
    announce('Search results closed.');
  }
});
// "/" jumps to the search box from anywhere on the page, unless you're typing somewhere.
doc.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]')) {
    return;
  }
  event.preventDefault();
  searchInput.focus();
});
locateButton.addEventListener('click', locate);

/** @param {string} label */
function flashShareLabel(label) {
  shareLabel.textContent = label;
  setTimeout(() => (shareLabel.textContent = 'Share'), 2500);
}

shareButton.addEventListener('click', async () => {
  const url = location.href;
  try {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title: `Air quality in ${state.place?.name ?? 'your area'}`, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    flashShareLabel('Link copied');
    announce('Link to this place copied.');
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    announce('Could not share. Copy the address from your browser instead.');
  }
});
byId(doc, 'retry-button').addEventListener('click', () => void loadReport());
for (const chip of doc.querySelectorAll('.quick-picks .chip')) {
  const button = /** @type {HTMLButtonElement} */ (chip);
  button.addEventListener(
    'click',
    () => void runSearch(button.dataset.city ?? '', { pickFirst: true }),
  );
}
profileForm.addEventListener('change', () => {
  state.profile = readProfile();
  persist();
  void loadReport();
});

new Chat({
  log: byId(doc, 'chat-log'),
  form: /** @type {HTMLFormElement} */ (byId(doc, 'chat-form')),
  input: /** @type {HTMLTextAreaElement} */ (byId(doc, 'chat-input')),
  submit: /** @type {HTMLButtonElement} */ (byId(doc, 'chat-submit')),
  error: byId(doc, 'chat-error'),
  status: byId(doc, 'chat-status'),
  suggestions: /** @type {NodeListOf<HTMLButtonElement>} */ (
    doc.querySelectorAll('.suggestions .chip')
  ),
  getContext: () =>
    state.place && state.report ? { location: { ...state.place }, profile: state.profile } : null,
});

writeProfile(state.profile);
if (state.place) void loadReport();
