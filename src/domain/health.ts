import { getAqiCategory } from './aqi.js';
import { POLLUTANTS } from './pollutants.js';
import type { PollutantId } from './types.js';

export const HEALTH_CONDITIONS = ['respiratory', 'cardiovascular', 'pregnancy'] as const;
export const AGE_GROUPS = ['child', 'adult', 'older_adult'] as const;
export const ACTIVITIES = ['walking', 'commuting', 'cycling', 'running', 'outdoor_work'] as const;

export type HealthCondition = (typeof HEALTH_CONDITIONS)[number];
export type AgeGroup = (typeof AGE_GROUPS)[number];
export type Activity = (typeof ACTIVITIES)[number];

export interface UserProfile {
  conditions: readonly HealthCondition[];
  ageGroup: AgeGroup;
  activity: Activity;
}

export const DEFAULT_PROFILE: UserProfile = Object.freeze({
  conditions: [],
  ageGroup: 'adult',
  activity: 'walking',
});

type Exertion = 'light' | 'moderate' | 'vigorous';

interface ActivityInfo {
  label: string;
  exertion: Exertion;
  /** Long continuous exposure, e.g. a work shift outdoors. */
  prolonged: boolean;
}

export const ACTIVITY_INFO: Readonly<Record<Activity, ActivityInfo>> = Object.freeze({
  walking: { label: 'a walk', exertion: 'light', prolonged: false },
  commuting: { label: 'your commute', exertion: 'light', prolonged: false },
  cycling: { label: 'cycling', exertion: 'moderate', prolonged: false },
  running: { label: 'running or sports', exertion: 'vigorous', prolonged: false },
  outdoor_work: { label: 'outdoor work', exertion: 'moderate', prolonged: true },
});

export const RISK_LEVELS = ['low', 'moderate', 'high', 'very_high'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const RISK_LABELS: Readonly<Record<RiskLevel, string>> = Object.freeze({
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  very_high: 'Very high',
});

const HEADLINES: Readonly<Record<RiskLevel, string>> = Object.freeze({
  low: 'Low risk for you right now',
  moderate: 'Moderate risk: take it easy outdoors',
  high: 'High risk: limit time outdoors',
  very_high: 'Very high risk: stay indoors if you can',
});

/**
 * Base risk index (0 = low ... 3 = very high) per AQI category level, following the
 * US EPA activity guidance for the general public and for sensitive groups.
 */
const BASE_RISK = {
  general: [0, 0, 0, 1, 2, 3],
  sensitive: [0, 1, 1, 2, 3, 3],
} as const;

/** People the EPA counts as sensitive: lung or heart disease, pregnancy, children, older adults. */
export function isSensitive(profile: UserProfile): boolean {
  return profile.conditions.length > 0 || profile.ageGroup !== 'adult';
}

/** Personal risk for a planned activity at a given AQI. */
export function assessRisk(aqi: number, profile: UserProfile): RiskLevel {
  const { level } = getAqiCategory(aqi);
  const group = isSensitive(profile) ? 'sensitive' : 'general';
  let risk: number = BASE_RISK[group][level] ?? 3;
  const activity = ACTIVITY_INFO[profile.activity];
  // Heavier breathing or longer exposure means a bigger inhaled dose.
  if (activity.exertion === 'vigorous' && level >= 1) risk += 1;
  else if (activity.prolonged && level >= 2) risk += 1;
  return RISK_LEVELS[Math.min(risk, RISK_LEVELS.length - 1)] as RiskLevel;
}

export interface HealthAdvice {
  riskLevel: RiskLevel;
  riskLabel: string;
  headline: string;
  sensitive: boolean;
  recommendations: string[];
  seekHelp: string;
}

const ACTIVITY_GUIDANCE: Readonly<Record<RiskLevel, (activity: string) => string>> = {
  low: (activity) => `Conditions are suitable for ${activity}.`,
  moderate: (activity) => `Keep ${activity} shorter or lighter than usual and take regular breaks.`,
  high: (activity) => `Reschedule ${activity} to a cleaner time of day or move it indoors.`,
  very_high: (activity) => `Avoid ${activity} outdoors; stay inside and keep physical effort low.`,
};

export const SEEK_HELP_MESSAGE =
  'Seek urgent medical help for severe breathlessness, chest pain, fainting or confusion.';

/** What every advice rule gets to look at. */
interface AdviceContext {
  level: number;
  riskLevel: RiskLevel;
  dominant: PollutantId | null;
  profile: UserProfile;
}

/**
 * Personalised advice, in the order it is shown. Each rule pairs who/when it applies with the
 * advice: masks and windows once the air is unhealthy for sensitive groups, pollutant-specific
 * timing, commuting, and extra care for health conditions and age groups.
 */
const ADVICE_RULES: ReadonlyArray<{
  applies: (context: AdviceContext) => boolean;
  advice: string | ((context: AdviceContext) => string);
}> = [
  {
    applies: ({ riskLevel }) => riskLevel !== 'low',
    advice:
      'Stop and rest if you notice coughing, wheezing, chest tightness or shortness of breath.',
  },
  {
    applies: ({ level, dominant }) => level >= 2 && dominant !== null,
    advice: ({ dominant }) => {
      const info = POLLUTANTS[dominant as PollutantId];
      return info.kind === 'particle'
        ? 'If you must go out, a well-fitted N95 or FFP2 respirator cuts particle exposure; cloth masks do little.'
        : `Masks do not filter gases such as ${info.shortName}; reducing time outside is more effective.`;
    },
  },
  {
    applies: ({ level }) => level >= 2,
    advice:
      'Keep windows closed while pollution is high and run a HEPA air purifier if you have one.',
  },
  {
    applies: ({ level, dominant }) => level >= 1 && dominant === 'ozone',
    advice: 'Ozone usually peaks in the afternoon, so mornings tend to be cleaner.',
  },
  {
    applies: ({ level, dominant }) => level >= 1 && dominant === 'nitrogen_dioxide',
    advice: 'Avoid busy roads and rush hour, where nitrogen dioxide is highest.',
  },
  {
    applies: ({ level, profile }) => level >= 1 && profile.activity === 'commuting',
    advice:
      'Driving? Keep windows shut with ventilation on recirculate. Walking or cycling? Use quieter side streets.',
  },
  {
    applies: ({ level, profile }) => level >= 1 && profile.conditions.includes('respiratory'),
    advice: 'Carry your reliever inhaler and follow your asthma or COPD action plan.',
  },
  {
    applies: ({ level, profile }) => level >= 1 && profile.conditions.includes('cardiovascular'),
    advice: 'Watch for chest pain, palpitations or unusual tiredness and avoid strenuous effort.',
  },
  {
    applies: ({ level, profile }) => level >= 1 && profile.ageGroup === 'child',
    advice: 'Children breathe more air for their size: keep outdoor play short and calm.',
  },
  {
    applies: ({ level, profile }) => level >= 1 && profile.ageGroup === 'older_adult',
    advice: 'Plan lighter activity with more rest; older adults feel effects sooner.',
  },
  {
    applies: ({ level, profile }) => level >= 2 && profile.conditions.includes('pregnancy'),
    advice: 'Limit time outdoors: pollution exposure in pregnancy is linked to low birth weight.',
  },
];

/** Builds personalised, actionable guidance from the current AQI, main pollutant and profile. */
export function buildHealthAdvice(
  aqi: number,
  dominant: PollutantId | null,
  profile: UserProfile,
): HealthAdvice {
  const riskLevel = assessRisk(aqi, profile);
  const context: AdviceContext = { level: getAqiCategory(aqi).level, riskLevel, dominant, profile };
  const recommendations = [
    ACTIVITY_GUIDANCE[riskLevel](ACTIVITY_INFO[profile.activity].label),
    ...ADVICE_RULES.filter((rule) => rule.applies(context)).map((rule) =>
      typeof rule.advice === 'string' ? rule.advice : rule.advice(context),
    ),
  ];
  return {
    riskLevel,
    riskLabel: RISK_LABELS[riskLevel],
    headline: HEADLINES[riskLevel],
    sensitive: isSensitive(profile),
    recommendations,
    seekHelp: SEEK_HELP_MESSAGE,
  };
}
