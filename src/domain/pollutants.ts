import type { PollutantId } from './types.js';

export type PollutantKind = 'particle' | 'gas';

export interface PollutantInfo {
  id: PollutantId;
  name: string;
  shortName: string;
  kind: PollutantKind;
  /** WHO 2021 air quality guideline level in µg/m³. */
  whoGuideline: number;
  /** Averaging period the WHO guideline applies to. */
  whoAveraging: '24-hour' | '8-hour';
  sources: string;
  healthEffects: string;
}

/** Reference data. WHO values: WHO global air quality guidelines (2021). */
export const POLLUTANTS: Readonly<Record<PollutantId, PollutantInfo>> = Object.freeze({
  pm2_5: {
    id: 'pm2_5',
    name: 'Fine particles',
    shortName: 'PM2.5',
    kind: 'particle',
    whoGuideline: 15,
    whoAveraging: '24-hour',
    sources: 'vehicle exhaust, burning of fuel, crop residue and waste, industry and construction',
    healthEffects:
      'small enough to reach deep into the lungs and bloodstream; linked to heart and lung disease',
  },
  pm10: {
    id: 'pm10',
    name: 'Coarse particles',
    shortName: 'PM10',
    kind: 'particle',
    whoGuideline: 45,
    whoAveraging: '24-hour',
    sources: 'road dust, construction sites, industry and wind-blown dust',
    healthEffects: 'irritate the nose, throat and airways and worsen asthma',
  },
  nitrogen_dioxide: {
    id: 'nitrogen_dioxide',
    name: 'Nitrogen dioxide',
    shortName: 'NO₂',
    kind: 'gas',
    whoGuideline: 25,
    whoAveraging: '24-hour',
    sources: 'road traffic, especially diesel engines, and power generation',
    healthEffects: 'inflames the airways and makes asthma worse',
  },
  ozone: {
    id: 'ozone',
    name: 'Ground-level ozone',
    shortName: 'O₃',
    kind: 'gas',
    whoGuideline: 100,
    whoAveraging: '8-hour',
    sources: 'traffic and industrial emissions reacting in sunlight, peaking on sunny afternoons',
    healthEffects: 'irritates the airways, reduces lung function and can trigger asthma attacks',
  },
  sulphur_dioxide: {
    id: 'sulphur_dioxide',
    name: 'Sulphur dioxide',
    shortName: 'SO₂',
    kind: 'gas',
    whoGuideline: 40,
    whoAveraging: '24-hour',
    sources: 'burning coal and oil in power plants, industry and shipping',
    healthEffects: 'irritates the airways and can cause wheezing in people with asthma',
  },
  carbon_monoxide: {
    id: 'carbon_monoxide',
    name: 'Carbon monoxide',
    shortName: 'CO',
    kind: 'gas',
    whoGuideline: 4000,
    whoAveraging: '24-hour',
    sources: 'incomplete combustion from traffic, generators and stoves',
    healthEffects:
      'reduces the oxygen the blood can carry; most dangerous for people with heart disease',
  },
});

/** How many times the WHO guideline a concentration is, rounded to one decimal. */
export function whoGuidelineRatio(id: PollutantId, concentration: number | null): number | null {
  if (concentration === null || !Number.isFinite(concentration) || concentration < 0) return null;
  return Math.round((concentration / POLLUTANTS[id].whoGuideline) * 10) / 10;
}
