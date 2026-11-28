// @ts-check
/**
 * DOM rendering. Text is only ever set through textContent or created nodes, never parsed
 * as HTML, so data from the API or the language model cannot inject markup.
 */
import {
  CATEGORY_LABELS,
  barHeight,
  clockTime,
  describeBestWindow,
  describeScene,
  describeTrend,
  formatConcentration,
  formatHumidity,
  formatPlaceName,
  formatRatio,
  formatTemperature,
  formatUv,
  formatWind,
  hourOf,
  isDaytime,
  ratioLevel,
  relativeDay,
  scalePosition,
  weatherIcon,
  windLevel,
} from './format.js';

/**
 * Creates an element without parsing HTML.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {{ className?: string, text?: string, attrs?: Record<string, string>, dataset?: Record<string, string> }} [props]
 * @param {Array<Node | string>} [children]
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) node.setAttribute(name, value);
  Object.assign(node.dataset, props.dataset ?? {});
  node.append(...children);
  return node;
}

/**
 * @param {Document} doc
 * @param {string} id
 * @returns {HTMLElement}
 */
export function byId(doc, id) {
  const node = doc.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node;
}

/**
 * @typedef {import('./format.js').CategoryId} CategoryId
 * @typedef {{ time: string, aqi: number | null, categoryId: CategoryId | null }} ForecastPoint
 * @typedef {{
 *   id: string, name: string, shortName: string, concentration: number | null,
 *   aqi: number | null, whoGuideline: number, whoAveraging: string, whoRatio: number | null
 * }} PollutantSummary
 * @typedef {{
 *   observedAt: string,
 *   aqi: number,
 *   category: { id: CategoryId, label: string, summary: string },
 *   dominantPollutant: { id: string, name: string, shortName: string } | null,
 *   pollutants: PollutantSummary[],
 *   forecast: {
 *     points: ForecastPoint[],
 *     bestWindow: import('./format.js').OutdoorWindow | null,
 *     trend: { direction: 'improving'|'worsening'|'stable', nextAverage: number } | null,
 *     peak: { time: string, aqi: number } | null
 *   },
 *   advice: { riskLevel: string, riskLabel: string, headline: string, recommendations: string[], seekHelp: string },
 *   weather: Weather | null
 * }} Report
 * @typedef {{
 *   temperature: number | null, apparentTemperature: number | null, humidity: number | null,
 *   windSpeed: number | null, windDirection: number | null, uvIndex: number | null, isDay: boolean,
 *   condition: { id: import('./format.js').SkyId, label: string } | null,
 *   uv: { level: string, label: string } | null,
 *   windFrom: string | null,
 *   insights: string[]
 * }} Weather
 */

const NEUTRAL_WEATHER_NOTE = "The weather isn't pushing the air quality up or down right now.";

/**
 * Splits **bold** markers into text and <strong> nodes.
 * @param {string} text
 * @returns {Array<Node | string>}
 */
function inlineNodes(text) {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, index) => (index % 2 === 1 ? h('strong', { text: part }) : part))
    .filter((part) => part !== '');
}

/**
 * Renders the small Markdown subset the assistant uses (paragraphs, bullet lists, bold)
 * as DOM nodes. Anything else is shown as plain text.
 * @param {HTMLElement} container
 * @param {string} text
 */
export function renderRichText(container, text) {
  /** @type {HTMLElement[]} */
  const blocks = [];
  /** @type {HTMLUListElement | null} */
  let list = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') {
      list = null;
      continue;
    }
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      if (!list) {
        list = h('ul');
        blocks.push(list);
      }
      list.append(h('li', {}, inlineNodes(bullet[1] ?? '')));
      continue;
    }
    list = null;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    blocks.push(h('p', {}, inlineNodes(heading ? (heading[1] ?? '') : line)));
  }
  container.replaceChildren(...blocks);
}

/**
 * Suggestions for the search combobox: one `role="option"` row per place, the place on the left
 * and its own live AQI on the right once {@link setResultAqi} fills it in.
 * @param {HTMLElement} list the `role="listbox"` element
 * @param {Array<{ id: number, name: string, region: string | null, country: string | null, latitude: number, longitude: number }>} results
 * @param {(place: { name: string, latitude: number, longitude: number }) => void} onSelect
 * @returns {HTMLLIElement[]} one option per result, in order
 */
export function renderSearchResults(list, results, onSelect) {
  const options = results.map((result, index) => {
    const name = formatPlaceName(result);
    const where = name.slice(result.name.length + 2);
    const option = h(
      'li',
      {
        className: 'result',
        attrs: { role: 'option', id: `search-option-${index}`, 'aria-selected': 'false' },
      },
      [
        h('span', { className: 'result__place' }, [
          h('span', { className: 'result__name', text: result.name }),
          h('span', { className: 'result__where', text: where }),
        ]),
        h('span', { className: 'result__aqi' }),
      ],
    );
    // Keep focus in the input while the pointer is down, so the list doesn't close mid-click.
    option.addEventListener('mousedown', (event) => event.preventDefault());
    option.addEventListener('click', () =>
      onSelect({ name, latitude: result.latitude, longitude: result.longitude }),
    );
    return option;
  });
  list.replaceChildren(...options);
  return options;
}

/**
 * A single, unselectable row explaining why there are no suggestions.
 * @param {HTMLElement} list
 * @param {string} message
 */
export function renderSearchMessage(list, message) {
  list.replaceChildren(
    h('li', {
      className: 'result result--message',
      text: message,
      attrs: { role: 'option', 'aria-disabled': 'true' },
    }),
  );
}

/**
 * Fills in a suggestion's live AQI once it has loaded.
 * @param {HTMLElement} option one of the rows {@link renderSearchResults} returned
 * @param {{ aqi: number, category: { id: CategoryId, label: string } } | null} preview `null` if
 *   the preview failed to load; the row is still fully usable without it
 */
export function setResultAqi(option, preview) {
  const aqi = /** @type {HTMLElement | null} */ (option.querySelector('.result__aqi'));
  if (!aqi) return;
  if (!preview) {
    aqi.replaceChildren();
    delete aqi.dataset.category;
    return;
  }
  aqi.dataset.category = preview.category.id;
  aqi.replaceChildren(
    h('span', { className: 'visually-hidden', text: 'AQI ' }),
    h('span', { className: 'result__aqi-value', text: String(preview.aqi) }),
    ' ',
    h('span', { className: 'result__aqi-label', text: preview.category.label }),
  );
}

/**
 * Current reading: place, AQI figure, category and main pollutant.
 * @param {Document} doc
 * @param {Report} report
 * @param {string} placeName
 */
export function renderReading(doc, report, placeName) {
  doc.body.dataset.air = report.category.id;
  byId(doc, 'empty-state').hidden = true;
  byId(doc, 'reading-content').hidden = false;
  byId(doc, 'place-name').textContent = placeName;
  const observed = byId(doc, 'observed-at');
  observed.setAttribute('datetime', report.observedAt);
  observed.textContent = clockTime(report.observedAt);
  byId(doc, 'aqi-value').textContent = String(report.aqi);
  byId(doc, 'aqi-category').textContent = report.category.label;
  byId(doc, 'aqi-summary').textContent = report.category.summary;
  byId(doc, 'hero-ghost').textContent = report.category.label;

  const dominant = report.dominantPollutant;
  const reading = dominant ? report.pollutants.find((p) => p.id === dominant.id) : undefined;
  let text = 'Main pollutant: not reported.';
  if (dominant) {
    text = `Main pollutant: ${dominant.name.toLowerCase()} (${dominant.shortName})`;
    text +=
      reading && reading.whoRatio !== null && reading.whoRatio > 1
        ? `, ${reading.whoRatio}× the WHO guideline.`
        : '.';
  }
  byId(doc, 'dominant').textContent = text;

  byId(doc, 'aqi-marker').style.setProperty('--pos', String(scalePosition(report.aqi)));
  byId(doc, 'hero-levels').replaceChildren(
    ...report.pollutants
      .filter((p) => p.id === 'pm2_5' || p.id === 'pm10')
      .map((p) =>
        h('div', {}, [
          h('dt', { text: p.shortName }),
          h(
            'dd',
            {},
            p.concentration === null
              ? ['No data']
              : [formatConcentration(p.concentration), h('span', { text: 'µg/m³' })],
          ),
        ]),
      ),
  );
}

/**
 * What the scene should show. Without weather it falls back to a clear sky and the local clock.
 * @param {Report} report
 */
function sceneState(report) {
  const weather = report.weather;
  if (!weather) {
    return {
      sky: 'clear',
      time: isDaytime(report.observedAt) ? 'day' : 'night',
      wind: windLevel(null),
      label: null,
    };
  }
  return {
    sky: weather.condition?.id ?? 'clear',
    time: weather.isDay ? 'day' : 'night',
    wind: windLevel(weather.windSpeed),
    label: weather.condition?.label ?? null,
  };
}

/**
 * Points the illustration at the live conditions: sky and time of day from the weather (or the
 * local clock when weather is missing). Smog and particles follow body[data-air].
 * @param {Document} doc
 * @param {Report} report
 * @param {string} placeName
 */
export function renderScene(doc, report, placeName) {
  const { sky, time, wind, label } = sceneState(report);
  Object.assign(byId(doc, 'reading').dataset, { sky, time, wind });
  byId(doc, 'scene').setAttribute(
    'aria-label',
    describeScene(report.category.id, label, placeName),
  );
  byId(doc, 'scene-caption').textContent =
    `Drawn from live data at ${clockTime(report.observedAt)}`;
}

/**
 * Weather strip in the hero and the "Weather and the air" panel. Both hide without data.
 * @param {Document} doc
 * @param {Weather | null} weather
 */
export function renderWeather(doc, weather) {
  byId(doc, 'weather').hidden = weather === null;
  byId(doc, 'weather-insights').hidden = weather === null;
  if (!weather) return;

  byId(doc, 'weather-icon').setAttribute(
    'href',
    `#${weatherIcon(weather.condition?.id ?? null, weather.isDay)}`,
  );
  byId(doc, 'weather-temp').textContent = formatTemperature(weather.temperature);
  byId(doc, 'weather-condition').textContent = weather.condition?.label ?? 'Conditions unavailable';
  byId(doc, 'weather-feels').textContent = formatTemperature(weather.apparentTemperature);
  byId(doc, 'weather-humidity').textContent = formatHumidity(weather.humidity);
  byId(doc, 'weather-wind').textContent = formatWind(weather.windSpeed, weather.windFrom);
  const arrow = byId(doc, 'wind-arrow');
  arrow.toggleAttribute('hidden', weather.windDirection === null);
  // The arrow points where the wind is going, the opposite of where it comes from.
  arrow.style.setProperty('--deg', `${((weather.windDirection ?? 0) + 180) % 360}deg`);
  byId(doc, 'weather-uv').textContent = formatUv(weather.uvIndex, weather.uv);

  const notes = weather.insights.length > 0 ? weather.insights : [NEUTRAL_WEATHER_NOTE];
  byId(doc, 'weather-notes').replaceChildren(...notes.map((note) => h('li', { text: note })));
}

/**
 * @param {Document} doc
 * @param {Report['advice']} advice
 */
export function renderAdvice(doc, advice) {
  byId(doc, 'advice').hidden = false;
  const badge = byId(doc, 'risk-badge');
  badge.dataset.risk = advice.riskLevel;
  badge.textContent = `${advice.riskLabel} risk`;
  byId(doc, 'risk-headline').textContent = advice.headline;
  byId(doc, 'recommendations').replaceChildren(
    ...advice.recommendations.map((item) => h('li', { text: item })),
  );
  byId(doc, 'seek-help').textContent = advice.seekHelp;
}

/**
 * Forecast ribbon (one bar per hour), best window, trend and the table alternative.
 * @param {Document} doc
 * @param {Report} report
 */
export function renderForecast(doc, report) {
  const { points, bestWindow, trend } = report.forecast;
  byId(doc, 'forecast').hidden = points.length === 0;
  byId(doc, 'best-window').textContent = describeBestWindow(bestWindow, report.observedAt);
  byId(doc, 'trend').textContent = describeTrend(trend);

  const isBest = (/** @type {string} */ time) =>
    bestWindow !== null && time >= bestWindow.start && time < bestWindow.end;

  byId(doc, 'ribbon').replaceChildren(
    ...points.map((point) => {
      const hour = hourOf(point.time);
      const label = point.categoryId ? CATEGORY_LABELS[point.categoryId] : 'no data';
      const day = relativeDay(point.time, report.observedAt);
      const bar = h('span', { className: 'ribbon__bar', attrs: { 'aria-hidden': 'true' } });
      bar.style.setProperty('--h', String(barHeight(point.aqi)));
      const timeLabel = h('span', {
        className: 'ribbon__time',
        text: hour % 3 === 0 ? clockTime(point.time) : '',
        attrs: { 'aria-hidden': 'true' },
      });
      if (hour % 6 === 0) timeLabel.dataset.major = '';
      const item = h('li', { className: 'ribbon__hour' }, [
        bar,
        timeLabel,
        h('span', {
          className: 'visually-hidden',
          text: `${clockTime(point.time)} ${day}: AQI ${point.aqi ?? 'unknown'}, ${label}${isBest(point.time) ? ', part of the best window' : ''}`,
        }),
      ]);
      if (point.categoryId) item.dataset.category = point.categoryId;
      if (isBest(point.time)) item.dataset.best = '';
      return item;
    }),
  );

  byId(doc, 'forecast-rows').replaceChildren(
    ...points.map((point) =>
      h('tr', {}, [
        h('th', {
          text: `${clockTime(point.time)} ${relativeDay(point.time, report.observedAt)}`,
          attrs: { scope: 'row' },
        }),
        h('td', { text: point.aqi === null ? 'No data' : String(point.aqi) }),
        h('td', { text: point.categoryId ? CATEGORY_LABELS[point.categoryId] : 'No data' }),
      ]),
    ),
  );
}

/**
 * @param {Document} doc
 * @param {PollutantSummary[]} pollutants
 */
export function renderPollutants(doc, pollutants) {
  byId(doc, 'pollutants').hidden = false;
  byId(doc, 'pollutant-rows').replaceChildren(
    ...pollutants.map((p) => {
      const level = ratioLevel(p.whoRatio);
      const fill = h('span', { className: 'ratio__fill' });
      fill.style.setProperty('--fill', String(Math.min((p.whoRatio ?? 0) / 5, 1)));
      return h('tr', {}, [
        h('th', { attrs: { scope: 'row' } }, [
          p.shortName,
          h('span', { className: 'pollutant__name', text: p.name }),
        ]),
        h('td', { text: formatConcentration(p.concentration) }),
        h('td', { text: `${p.whoGuideline} (${p.whoAveraging})` }),
        h('td', {}, [
          h('span', { className: 'ratio', dataset: { level } }, [
            h('span', { className: 'ratio__track', attrs: { 'aria-hidden': 'true' } }, [fill]),
            h('span', { text: formatRatio(p.whoRatio) }),
          ]),
        ]),
      ]);
    }),
  );
}

/**
 * Renders the whole report.
 * @param {Document} doc
 * @param {Report} report
 * @param {string} placeName
 */
export function renderReport(doc, report, placeName) {
  renderReading(doc, report, placeName);
  renderScene(doc, report, placeName);
  renderWeather(doc, report.weather);
  renderAdvice(doc, report.advice);
  renderForecast(doc, report);
  renderPollutants(doc, report.pollutants);
  byId(doc, 'section-nav').hidden = false;
}
