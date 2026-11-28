import { getAqiCategory } from '../../domain/aqi.js';
import { ACTIVITY_INFO, assessRisk, RISK_LABELS, SEEK_HELP_MESSAGE } from '../../domain/health.js';
import { POLLUTANTS } from '../../domain/pollutants.js';
import type { AirQualityReport } from '../../domain/report.js';
import type { PollutantId } from '../../domain/types.js';
import { clockTime } from './reportText.js';
import type { Assistant, AssistantRequest } from './types.js';

export type Intent =
  'mask' | 'indoor' | 'children' | 'exercise' | 'weather' | 'timing' | 'pollutant' | 'summary';

/** Checked in order; the first match wins. */
const INTENT_PATTERNS: ReadonlyArray<readonly [Intent, RegExp]> = [
  ['mask', /\b(masks?|n95|ffp2|kn95|respirators?)\b/i],
  ['indoor', /\b(windows?|ventilat\w*|indoors?|inside|purifiers?|hepa|air filters?)\b/i],
  ['children', /\b(kids?|child|children|babies|baby|toddlers?|school)\b/i],
  [
    'exercise',
    /\b(run|running|jog\w*|exercis\w*|workout|gym|sports?|cycl\w*|bike|biking|walk\w*|yoga|outside|outdoors?)\b/i,
  ],
  [
    'weather',
    /\b(weather|rain\w*|drizzle|winds?|windy|breeze|humid\w*|fog\w*|mist\w*|temperature|hot|heat|cold|uv|sunny|storm\w*|snow\w*)\b/i,
  ],
  [
    'timing',
    /\b(when|best time|later|tonight|tomorrow|morning|evening|forecast|improv\w*|worse)\b/i,
  ],
  [
    'pollutant',
    /\b(pm ?2\.?5|pm ?10|ozone|o3|no2|nitrogen|so2|sulph\w*|sulfur\w*|carbon monoxide|pollutants?|what is|why)\b/i,
  ],
];

const POLLUTANT_PATTERNS: ReadonlyArray<readonly [PollutantId, RegExp]> = [
  ['pm2_5', /\bpm ?2\.?5\b/i],
  ['pm10', /\bpm ?10\b/i],
  ['ozone', /\b(ozone|o3)\b/i],
  ['nitrogen_dioxide', /\b(no2|nitrogen)\b/i],
  ['sulphur_dioxide', /\b(so2|sulph\w*|sulfur\w*)\b/i],
  ['carbon_monoxide', /\bcarbon monoxide\b/i],
];

const URGENT_SYMPTOMS =
  /\b(chest pain|can'?t breathe|cannot breathe|struggling to breathe|short(ness)? of breath|breathless|faint\w*|dizz\w*|confus\w*)\b/i;

export function detectIntent(question: string): Intent {
  return INTENT_PATTERNS.find(([, pattern]) => pattern.test(question))?.[0] ?? 'summary';
}

/** "today", "tomorrow" or the ISO date of `target` relative to `reference`. */
export function relativeDay(target: string, reference: string): string {
  const day = target.slice(0, 10);
  const today = reference.slice(0, 10);
  if (day === today) return 'today';
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return day === next.toISOString().slice(0, 10) ? 'tomorrow' : `on ${day}`;
}

function currentSentence(report: AirQualityReport, locationName: string | null): string {
  const where = locationName ? `in ${locationName}` : 'at your location';
  const driver = report.dominantPollutant
    ? `, driven mainly by ${report.dominantPollutant.shortName}`
    : '';
  return `Right now the US AQI ${where} is ${report.aqi} (${report.category.label})${driver}.`;
}

function windowSentence(report: AirQualityReport): string {
  const window = report.forecast.bestWindow;
  if (!window) return 'The forecast does not show a complete clean daytime window yet.';
  const label = getAqiCategory(window.averageAqi).label.toLowerCase();
  return `The cleanest 2-hour window coming up is ${relativeDay(window.start, report.observedAt)} from ${clockTime(window.start)} to ${clockTime(window.end)}, averaging AQI ${window.averageAqi} (${label}).`;
}

function trendSentence(report: AirQualityReport): string {
  const trend = report.forecast.trend;
  if (!trend) return '';
  switch (trend.direction) {
    case 'improving':
      return `It should improve over the next few hours (average AQI ${trend.nextAverage}).`;
    case 'worsening':
      return `It is expected to get worse over the next few hours (average AQI ${trend.nextAverage}).`;
    default:
      return `It should stay about the same for the next few hours (average AQI ${trend.nextAverage}).`;
  }
}

function exerciseAnswer(report: AirQualityReport, name: string | null): string[] {
  const { advice, profile } = report;
  const parts = [
    currentSentence(report, name),
    `For ${ACTIVITY_INFO[profile.activity].label}, your personal risk is ${advice.riskLabel.toLowerCase()}.`,
    advice.recommendations[0] ?? '',
  ];
  if (advice.riskLevel !== 'low') parts.push(windowSentence(report));
  return parts;
}

function maskAnswer(report: AirQualityReport): string[] {
  const dominant = report.dominantPollutant ? POLLUTANTS[report.dominantPollutant.id] : null;
  if (report.category.level < 2) {
    return [
      `A mask isn't necessary at the current AQI of ${report.aqi} (${report.category.label.toLowerCase()}).`,
      'If you are very sensitive, a well-fitted N95 or FFP2 respirator is still the most effective option.',
    ];
  }
  if (dominant?.kind === 'gas') {
    return [
      `A mask won't help much: the main pollutant is ${dominant.shortName}, a gas that particle filters do not remove.`,
      'Cutting the time you spend outside, especially at the busiest or sunniest hours, works better.',
      windowSentence(report),
    ];
  }
  return [
    `Yes. With the AQI at ${report.aqi} (${report.category.label.toLowerCase()}) and particles as the main pollutant, a well-fitted N95 or FFP2 respirator reduces what you breathe in.`,
    'Cloth and loose surgical masks offer little protection against fine particles, so make sure there are no gaps around your nose and cheeks.',
  ];
}

function indoorAnswer(report: AirQualityReport): string[] {
  if (report.category.level < 2) {
    return [
      `Outdoor air is ${report.category.label.toLowerCase()} (AQI ${report.aqi}), so it's fine to open windows and air out your home.`,
    ];
  }
  return [
    `Keep windows and doors closed while the AQI is ${report.aqi} (${report.category.label.toLowerCase()}).`,
    'Run a HEPA air purifier in the room you use most, and avoid indoor smoke from incense, candles or frying.',
    `Air out briefly during cleaner hours. ${windowSentence(report)}`,
  ];
}

function childrenAnswer(report: AirQualityReport): string[] {
  const childRisk = assessRisk(report.aqi, {
    conditions: report.profile.conditions,
    ageGroup: 'child',
    activity: 'running',
  });
  const guidance: Record<typeof childRisk, string> = {
    low: 'Outdoor play is fine.',
    moderate: 'Outdoor play is OK, but keep it shorter and calmer with plenty of breaks.',
    high: 'Move active play indoors, or wait for a cleaner time.',
    very_high: 'Keep children indoors with windows closed and choose calm indoor activities.',
  };
  return [
    currentSentence(report, null),
    `For children playing actively outside, the risk is ${RISK_LABELS[childRisk].toLowerCase()}. ${guidance[childRisk]}`,
    'Children breathe more air for their body size than adults, so they take in more pollution.',
    childRisk === 'low' ? '' : windowSentence(report),
  ];
}

function timingAnswer(report: AirQualityReport, name: string | null): string[] {
  const peak = report.forecast.peak;
  return [
    currentSentence(report, name),
    trendSentence(report),
    windowSentence(report),
    peak
      ? `The worst hour in the next 24 hours is expected ${relativeDay(peak.time, report.observedAt)} at ${clockTime(peak.time)} (AQI ${peak.aqi}).`
      : '',
  ];
}

function pollutantLevelSentence(
  reading: AirQualityReport['pollutants'][number] | undefined,
  info: (typeof POLLUTANTS)[keyof typeof POLLUTANTS],
): string {
  if (reading?.concentration === null || reading?.concentration === undefined) {
    return 'There is no current reading for it here.';
  }
  return `It is at ${reading.concentration} µg/m³ right now, ${reading.whoRatio}× the WHO ${info.whoAveraging} guideline of ${info.whoGuideline} µg/m³.`;
}

function pollutantAnswer(report: AirQualityReport, question: string): string[] {
  const asked = POLLUTANT_PATTERNS.find(([, pattern]) => pattern.test(question))?.[0];
  const id = asked ?? report.dominantPollutant?.id;
  if (!id) return [currentSentence(report, null)];
  const info = POLLUTANTS[id];
  const level = pollutantLevelSentence(
    report.pollutants.find((p) => p.id === id),
    info,
  );
  const isMain = report.dominantPollutant?.id === id ? ' It is the main pollutant here today.' : '';
  return [
    `${info.shortName} (${info.name.toLowerCase()}) comes mainly from ${info.sources}. It ${info.healthEffects}.${isMain}`,
    level,
  ];
}

const COMPASS_NAMES: Record<string, string> = {
  N: 'north',
  NE: 'north-east',
  E: 'east',
  SE: 'south-east',
  S: 'south',
  SW: 'south-west',
  W: 'west',
  NW: 'north-west',
};

function weatherAnswer(report: AirQualityReport, name: string | null): string[] {
  const weather = report.weather;
  if (!weather) {
    return [
      "Current weather data isn't available here, so this is based on the air readings alone.",
      currentSentence(report, name),
    ];
  }
  return [
    weatherOpening(weather, name),
    currentSentence(report, name),
    ...(weather.insights.length > 0
      ? weather.insights
      : ["The weather isn't making the air noticeably better or worse right now."]),
  ];
}

/** Reads like a weather line: "Clear night, 25°C in Pune, with humidity at 45% and …". */
function weatherOpening(weather: NonNullable<AirQualityReport['weather']>, name: string | null) {
  const where = name ? ` in ${name}` : '';
  const details = [
    weather.condition ? weather.condition.label : null,
    weather.temperature === null ? null : `${Math.round(weather.temperature)}°C`,
  ].filter(Boolean);
  const extras = [
    weather.humidity === null ? null : `humidity at ${Math.round(weather.humidity)}%`,
    weather.windSpeed === null
      ? null
      : `wind at ${Math.round(weather.windSpeed)} km/h${weather.windFrom ? ` from the ${COMPASS_NAMES[weather.windFrom]}` : ''}`,
  ].filter(Boolean);
  if (details.length === 0) return '';
  return `${details.join(', ')}${where}${extras.length > 0 ? `, with ${extras.join(' and ')}` : ''}.`;
}

function summaryAnswer(report: AirQualityReport, name: string | null): string[] {
  const { advice } = report;
  return [
    currentSentence(report, name),
    `${advice.headline}.`,
    ...advice.recommendations.slice(0, 2),
    trendSentence(report),
    advice.riskLevel === 'low' ? '' : windowSentence(report),
  ];
}

/** Deterministic answer built only from the report; used offline or when the LLM is unavailable. */
export function composeRuleAnswer(request: AssistantRequest): string {
  const { question, report, locationName } = request;
  const intent = detectIntent(question);
  const parts: string[] = [];
  if (URGENT_SYMPTOMS.test(question)) parts.push(SEEK_HELP_MESSAGE);

  switch (intent) {
    case 'exercise':
      parts.push(...exerciseAnswer(report, locationName));
      break;
    case 'mask':
      parts.push(...maskAnswer(report));
      break;
    case 'indoor':
      parts.push(...indoorAnswer(report));
      break;
    case 'children':
      parts.push(...childrenAnswer(report));
      break;
    case 'timing':
      parts.push(...timingAnswer(report, locationName));
      break;
    case 'weather':
      parts.push(...weatherAnswer(report, locationName));
      break;
    case 'pollutant':
      parts.push(...pollutantAnswer(report, question));
      break;
    default:
      parts.push(...summaryAnswer(report, locationName));
  }
  return parts.filter((part) => part.length > 0).join(' ');
}

/** Rule-based assistant. Streams sentence by sentence so the UI behaves the same as with Claude. */
export class RuleBasedAssistant implements Assistant {
  readonly source = 'rules' as const;

  async *streamAnswer(request: AssistantRequest): AsyncIterable<string> {
    const sentences = composeRuleAnswer(request).split(/(?<=[.!?])\s+/);
    for (const [index, sentence] of sentences.entries()) {
      yield index < sentences.length - 1 ? `${sentence} ` : sentence;
    }
  }
}
