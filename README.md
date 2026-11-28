# Aerhaven: Urban Air Quality Assistant

Aerhaven turns live air-pollution and weather data for any city into a personal decision: **is it safe for
me to go outside right now, what should I do about it, and when is the air cleanest today?**
It combines a deterministic health-risk engine with a Claude-powered chat assistant that answers
follow-up questions using the same live data.

![CI](https://github.com/Arj052/urban-air-quality-assistant/actions/workflows/ci.yml/badge.svg)

![Aerhaven on desktop: Delhi at AQI 238 on a clear night, with the live view of the skyline fading into smog, and the weather strip below](docs/screenshot-desktop.png)

<img src="docs/screenshot-mobile.png" alt="Aerhaven on a phone: the same Delhi reading, view and weather stacked in one column" width="300">

---

## Chosen vertical

**Challenge 6: Urban Air Quality Assistant.**

**Persona.** A city resident who checks the air before acting. They might be a commuter deciding
whether to walk or cycle, a parent deciding whether children can play outside, a runner planning
a workout, an outdoor worker, someone with asthma or heart disease, an older adult, or someone
who is pregnant. They don't want to interpret "PM2.5 = 110 µg/m³". They want to know what to do.

**Problem.** AQI numbers on their own don't tell people what to do. The same AQI of 160 means
"take more breaks" for a healthy adult walking and "move it indoors" for an asthmatic runner.
The cleanest hour of the day is often only a few hours away, but nobody tells you when.

## What it does

| Feature                           | What the user gets                                                                                                                                                                                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| City search and "use my location" | Live air quality and weather for any place worldwide. Suggestions appear as you type, each with its state/country and its own live AQI, so the real Delhi is obvious among five towns of that name; arrow keys and Enter to choose, `/` to jump to search from anywhere |
| Live view                         | A rendered skyline that follows the data: sky colour from the live weather and local time, and smog layered between near and far buildings by the AQI, so dirty air hides the distant towers first, as on a real polluted day                                           |
| Current reading                   | US AQI on a six-band colour scale, EPA category, plain-language summary, PM2.5 and PM10, and the main pollutant against the WHO guideline                                                                                                                               |
| Weather now                       | Temperature, feels-like, humidity, wind speed and direction, and UV index                                                                                                                                                                                               |
| Weather and the air               | Rule-based notes on how the weather is shaping the air: still wind trapping pollution, rain washing particles out, fog, humidity haze, heat, strong UV                                                                                                                  |
| Shareable links                   | The address bar always points at the current place (`?lat=…&lon=…&name=…`), and a Share button sends or copies it                                                                                                                                                       |
| Personal risk                     | A risk level (low, moderate, high, very high) for _this person and this activity_, with a short list of specific actions                                                                                                                                                |
| Best time to go outside           | The cleanest 2-hour daytime window in the next 36 hours, plus the trend over the next 6 hours and the day's peak                                                                                                                                                        |
| 24-hour forecast ribbon           | One bar per hour, coloured by AQI category, with the best window outlined. Also available as a data table                                                                                                                                                               |
| Pollutant breakdown               | PM2.5, PM10, NO₂, O₃, SO₂ and CO compared with the WHO 2021 guidelines                                                                                                                                                                                                  |
| Ask Aerhaven (chat)               | Free-form questions ("Can my kids play outside?", "Should I wear a mask?") answered by Claude, grounded in the live report and the user's profile, streamed as it writes; opens from a round button in the bottom-left corner, out of the way until you need it         |
| Always works                      | Without an API key, or if the model is unavailable, a rule-based assistant answers from the same data, so users still get an answer                                                                                                                                     |

## Approach and logic

The design principle: **decisions come from transparent, tested rules; the language model explains
and personalises them.** The risk level and recommendations never depend on the LLM, so they are
deterministic, auditable and unit-tested. Claude adds conversational flexibility on top.

### 1. Air-quality index

- The overall US AQI and per-pollutant sub-indices come from Open-Meteo.
- If the overall AQI is missing, it is **recomputed from raw PM2.5/PM10 concentrations** with the
  EPA piecewise-linear formula, using the 2024 PM2.5 breakpoints and EPA truncation rules
  (`src/domain/aqi.ts`).
- The **main pollutant** is the one with the highest sub-index.

### 2. Personal risk (`src/domain/health.ts`)

Base risk follows US EPA activity guidance for the general public and for sensitive groups.
Sensitive means lung or heart disease, pregnancy, children or older adults.

| AQI category                             | General public | Sensitive groups |
| ---------------------------------------- | -------------- | ---------------- |
| Good (0–50)                              | Low            | Low              |
| Moderate (51–100)                        | Low            | Moderate         |
| Unhealthy for sensitive groups (101–150) | Low            | Moderate         |
| Unhealthy (151–200)                      | Moderate       | High             |
| Very unhealthy (201–300)                 | High           | Very high        |
| Hazardous (301+)                         | Very high      | Very high        |

**Exposure adjustment:** heavier breathing means a bigger inhaled dose, so

- **vigorous exercise** (running, sports) raises the risk one level from _Moderate_ AQI upwards;
- **prolonged exposure** (outdoor work) raises it one level from _Unhealthy for sensitive groups_ upwards.

**Recommendations** are then selected by rules that combine the category, main pollutant, profile
and activity. For example:

- Particles dominate and AQI ≥ 101: recommend an N95/FFP2 respirator.
- A gas dominates (ozone, NO₂): explain that masks don't filter gases.
- Ozone: mornings are cleaner. NO₂: avoid busy roads and rush hour.
- Commuting: recirculate car air, or take side streets on foot or bike.
- Asthma: carry a reliever inhaler. Heart disease: watch for chest pain. Plus guidance for children, older adults and pregnancy.
- An emergency line ("seek urgent help for severe breathlessness, chest pain…") is always shown.

### 3. Forecast logic (`src/domain/forecast.ts`)

- **Best window:** slide a 2-hour window over the next 36 hourly forecasts, keep windows that are
  fully in daytime (06:00–21:00), contiguous and free of gaps, and pick the lowest average AQI.
  Ties go to the earliest window.
- **Trend:** compare the current AQI with the next 6 hours' average. A change of ±10 or more is
  improving or worsening; otherwise stable.
- **Peak:** the worst hour in the next 24 hours.

### 4. Weather and the air (`src/domain/weather.ts`)

Weather changes what the same AQI means for the next few hours, so it feeds the decisions too.
WMO weather codes are grouped into eight skies (clear, partly cloudy, overcast, fog, drizzle,
rain, snow, thunderstorm), UV uses the WHO bands, and wind direction is reduced to eight compass
points. Then up to three notes are chosen, most important first:

| Rule                                                          | Note shown                                              |
| ------------------------------------------------------------- | ------------------------------------------------------- |
| Fog and AQI above 100                                         | Fog is holding pollution close to the ground            |
| Wind under 6 km/h and AQI above 100                           | Still air lets pollution build up rather than blow away |
| Wind of 20 km/h or more and AQI above 50                      | A steady breeze is spreading pollution out              |
| Rain, drizzle or thunderstorm and AQI above 50                | Rain is washing particles out, for as long as it lasts  |
| Humidity of 80% or more, particles dominant and AQI above 100 | Humidity can thicken fine-particle haze                 |
| 35 °C or hotter and AQI above 100                             | Heat and polluted air together strain heart and lungs   |
| Daytime UV high or above                                      | Cover up and use sunscreen                              |

Weather is optional: if its request fails, the report still arrives with `weather: null`, the
weather sections hide, and the scene guesses day or night from the local clock.

### 5. The assistant (`src/services/assistant/`)

1. The browser sends the question, the selected coordinates, the profile and the last few turns.
2. The **server fetches the air-quality data itself** and builds the full report. The client
   cannot supply numbers to the model.
3. Claude (`claude-opus-5-5`, low effort, bounded output) receives a fixed system prompt plus the
   report inside `<air_quality_report>` tags, and is told to treat it as data rather than
   instructions. It must quote real values and times, tailor advice to the profile, stay under
   about 150 words, avoid diagnosis, and decline off-topic requests.
4. The answer streams back as NDJSON (`source`, `delta`, `done` events).
5. **Fallback:** Anthropic's server-side fallback handles model refusals. If Claude fails anyway
   (network error, rate limit, refusal), the server sends `reset` and streams the **rule-based
   answer** instead. That assistant detects intent (exercise, mask, indoor air, children, weather,
   timing, pollutant, summary), puts urgent-symptom advice first, and composes an answer from the
   same report.
6. Both assistants see the current weather and the weather notes, so "Is the weather making it
   worse?" gets a grounded answer.

## How it works

```
 Browser (vanilla JS modules, no framework)
   │  GET /api/locations?q=…         GET /api/air-quality?lat&lon&profile…      POST /api/chat
   ▼
 Express 5 ── helmet/CSP ── rate limits ── Zod validation ── central error handler
   │
   ├── CachedAirQualityProvider (TTL + LRU cache, request coalescing, ~1 km rounding)
   │      └── OpenMeteoProvider: air quality + weather in parallel (timeouts, schema-validated;
   │                             a weather failure never blocks the air-quality report)
   │
   ├── domain/ (pure functions: AQI, health risk, forecast, weather, report)  ◄── all decisions
   │
   └── assistant/ ClaudeAssistant ──(fails)──► RuleBasedAssistant      streamed as NDJSON
```

```
src/
  domain/        Pure, framework-free logic: aqi, pollutants (WHO data), health, forecast, weather, report
  services/      Data provider, cache, HTTP client, assistants (Claude, rules, fallback stream)
  routes/        API router and Zod request schemas
  middleware/    Security headers, rate limits, request logging, error handling
  app.ts         App factory (dependency injection, so tests need no network)
  server.ts      Entry point: config, wiring, graceful shutdown
public/          index.html (with the inline SVG scene and icons), CSS (sectioned, no inline styles), ES-module
                 JS (type-checked with // @ts-check), self-hosted fonts
tests/           unit/ (domain and services), integration/ (HTTP API and security), client/ (jsdom and axe)
```

### API

| Method and path                                                                                   | Purpose                                                                                                    |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                                                                                 | Liveness and which assistant is active (`claude` or `rules`)                                               |
| `GET /api/locations?q=Delhi`                                                                      | Up to 5 matching places                                                                                    |
| `GET /api/air-quality?lat=28.61&lon=77.21&conditions=respiratory&ageGroup=adult&activity=running` | Full personalised report                                                                                   |
| `POST /api/chat`                                                                                  | `{ question, history?, location: { latitude, longitude, name? }, profile? }`, answered as an NDJSON stream |

Errors are always JSON: `{ "error": { "code", "message", "details?" } }`.

## Running it

Requires Node.js 22.12 or later.

```bash
npm install
```

```bash
cp .env.example .env
```

Add `ANTHROPIC_API_KEY` to `.env` to enable Claude. Without it, the rule-based assistant answers.

```bash
npm run build && npm start
```

Then open http://localhost:8080. For development with auto-reload, run `npm run dev`.

With Docker:

```bash
docker build -t aerhaven . && docker run -p 8080:8080 --env-file .env aerhaven
```

### Deploying it

`render.yaml` is a [Render](https://render.com) Blueprint: connect this repository on Render and
it builds the existing `Dockerfile` with sensible defaults (`TRUST_PROXY=1` for Render's proxy,
a health check on `/api/health`). `ANTHROPIC_API_KEY` is left for you to fill in on Render's
dashboard; everything works without it, using the rule-based assistant instead.

### Configuration

| Variable            | Default           | Purpose                                                                   |
| ------------------- | ----------------- | ------------------------------------------------------------------------- |
| `PORT`              | `8080`            | HTTP port                                                                 |
| `NODE_ENV`          | `development`     | `production` enables HSTS, `upgrade-insecure-requests` and static caching |
| `ANTHROPIC_API_KEY` | unset             | Enables the Claude assistant                                              |
| `ANTHROPIC_MODEL`   | `claude-opus-5-5` | Model used by the assistant                                               |
| `TRUST_PROXY`       | `0`               | Number of reverse proxies (for correct client IPs in rate limiting)       |
| `CACHE_TTL_SECONDS` | `600`             | How long readings are cached (places: 24× longer)                         |
| `LOG_LEVEL`         | `info`            | `debug`, `info`, `warn`, `error` or `silent`                              |

All variables are validated at startup; the server refuses to start with invalid values.

## Quality

### Testing

```bash
npm run check
```

That one command runs lint, formatting, type checks, and tests with coverage thresholds.

- **347 tests in 28 files**, run in CI on every push.
- **Unit tests:** AQI boundaries and EPA formula, risk matrix, recommendations, best window
  (daytime limits, gaps, ties), trend and peak, cache (TTL, LRU, coalescing), Open-Meteo mapping
  and validation, weather codes, UV bands, compass points and every weather-on-air rule, weather
  failing without breaking the report, config, prompt building, the Claude client (with a fake
  SDK), the rule assistant (including weather questions), and fallback streaming.
- **Integration tests** (Supertest against the real app): every endpoint, validation errors,
  upstream failures, no-data responses, generic 500s that don't leak details, NDJSON streaming,
  model fallback, security headers, rate limits, body limits and compression.
- **Client tests** (jsdom): formatting, API client and NDJSON parser, DOM rendering of a full
  report, the scene's sky, time of day and text alternative, the AQI scale position, the weather
  strip with missing values, shareable links (including rejecting bad coordinates), chat flow
  (streaming, reset, errors, keyboard shortcuts, history trimming), the search combobox, storage
  failures and bad saved data, and an
  **axe-core audit** of the page before and after a report renders.
- **Coverage:** 98.8% statements, 94.3% branches, 99.3% functions, 99.7% lines. CI fails below
  90/85/90.

### Code quality

- **TypeScript in strict mode** on the server; the browser code is plain ES modules type-checked
  with `// @ts-check` and JSDoc, so there is no build step for the client.
- **Limits enforced by ESLint**, not just followed: app code fails the build above cyclomatic
  complexity 10, nesting depth 3, 4 parameters or 50-line functions.
- **Small, pure domain modules** with no framework imports; rules such as health advice and
  weather notes are data tables, not long if-chains.
- **Dependency injection** throughout (data provider, assistant, logger, clock, fetch), so every
  part is tested without the network.
- **Prettier and EditorConfig** for one consistent style; CI runs the same `npm run check`.

### Security

Strict CSP with no inline code, Helmet headers, Zod validation of every input, body-size and rate
limits, schema validation of upstream data, server-side grounding against prompt injection,
safe error messages, secrets only in environment variables, coordinate rounding, and a non-root
container. See [SECURITY.md](SECURITY.md) for the full list.

### Efficiency

- **Caching:** readings are cached for 10 minutes and place searches for 4 hours, keyed by
  coordinates rounded to ~1 km so nearby users share entries. Concurrent identical requests share
  one upstream call. HTTP `Cache-Control` lets browsers and CDNs reuse responses: fonts and
  images for a day, while the page, scripts and styles are re-checked by ETag on each visit (a
  304 when unchanged), so a new deploy reaches everyone immediately.
- **Lean frontend:** no framework and no bundle. Native ES modules, two self-hosted variable
  fonts (34 KB and 50 KB), and gzip compression. The view and icons are inline SVG, so
  the scene costs no image downloads, and its animations only move `transform` and `opacity`.
- **LLM cost control:** low effort, bounded output, a 10/min chat rate limit, and only the last
  8 turns of history are sent. The chat stream is never buffered, so the first words appear
  immediately.
- **Upstream calls:** two Open-Meteo requests run in parallel: one for the current reading and a
  3-day hourly forecast, one for current weather. Both are cached together and time out after
  8 seconds.

### Accessibility (WCAG 2.2 AA)

- Semantic landmarks, a skip link, one `h1` per state, and labels on every control.
- Results, errors and chat answers are announced through polite live regions.
- **Colour is never the only signal:** categories always carry text labels, the forecast has a
  screen-reader description per hour and a data-table alternative, and risk badges are worded.
- Category text colours are chosen to pass contrast on the official EPA colours. axe-core passes
  with no violations. Colour contrast of every text style was measured in Chromium in light and
  dark mode, and in all six AQI colours for the big number: everything passes AA (lowest 5.3:1).
- The live view has a text alternative that updates with the data, for example "View of Delhi,
  India: clear night, heavy smog, only the nearest buildings clear." Decorative icons are hidden
  from assistive tech.
- Fully keyboard operable, visible focus rings, 44 px targets, a `/` shortcut to search, and focus
  moves to the result after a place is chosen. Search is an ARIA combobox: arrow keys move through
  suggestions, Enter picks one, Escape closes the list, and the suggestion count is announced.
- All motion (drifting clouds, rain, particles, the counting number) runs only
  when the visitor hasn't asked for reduced motion. Also respects forced-colours mode. The layout
  works on a 375 px phone with no horizontal scrolling.
- The page opens in dark mode, with the current AQI colour washed into the background as a soft
  gradient that fades as you scroll and changes when the reading does. A toggle in the header
  switches to light and remembers the choice (`localStorage`). The tint is capped so text keeps
  at least 5:1 contrast in every AQI category.
- Typefaces: **Atkinson Hyperlegible Next** for body text, designed by the Braille Institute for
  low-vision readers, and **Unbounded** for headings and numbers, including a giant, low-opacity
  repeat of the current AQI category behind the reading.

## Assumptions and limitations

- **US EPA AQI** is used as the common scale because Open-Meteo provides it globally. National
  indices such as India's NAQI use different breakpoints, so numbers can differ from local apps.
- Data comes from the **CAMS atmospheric model** (about 10 to 40 km resolution), not ground
  monitors. Values are estimates, and street-level conditions near traffic can be worse.
- WHO guideline comparisons set the **current hourly** concentration against 24-hour or 8-hour
  guideline values. This is an indicator, not a compliance measurement.
- "Daytime" for the best window is 06:00 to 21:00 local time, and the window length is 2 hours.
- Weather comes from Open-Meteo's forecast model for the same point. The weather-on-air notes are
  well-established rules of thumb (stagnant air, wet deposition, fog, humidity, heat), not a
  dispersion model, so they describe likely effects rather than measured ones.
- The view is a generic skyline, not the real one of the chosen city. It shows the sky, time of
  day and how far you could see through the air.
- "Your location" is rounded to about 1 km. There is no reverse geocoding, so it is labelled
  "Your location".
- Advice is general public-health guidance based on EPA and WHO materials, **not medical advice**.
  The app says so and always shows when to seek urgent care.
- The profile and last place are stored only in the user's browser (`localStorage`). There are no
  accounts and no server-side storage of personal data or chat history.

## Credits

- Air-quality, weather and geocoding data: [Open-Meteo](https://open-meteo.com/) (Copernicus CAMS, CC BY 4.0)
- AQI categories and activity guidance: US EPA AirNow. Guideline values: WHO Global Air Quality Guidelines (2021)
- Fonts: Atkinson Hyperlegible Next and Unbounded (SIL Open Font License, see
  `public/fonts/OFL-LICENSE.txt` and `public/fonts/UNBOUNDED-OFL-LICENSE.txt`)
- The city view, the app mark and the icon set were drawn for Aerhaven as hand-written SVG.
- Licensed under the [MIT License](LICENSE).
