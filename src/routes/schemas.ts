import { z } from 'zod';
import { ACTIVITIES, AGE_GROUPS, HEALTH_CONDITIONS } from '../domain/health.js';

// Control characters (except tab/newline) have no place in user text.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const cleanText = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(CONTROL_CHARS, '').trim())
    .pipe(z.string().min(1).max(max));

/** Letters (any script), digits, spaces and common punctuation in place names. */
const PLACE_NAME = /^[\p{L}\p{M}\p{N} ,.'’()-]+$/u;
const NOT_PLACE_NAME_CHARS = /[^\p{L}\p{M}\p{N} ,.'’()-]+/gu;

/**
 * A display name sent by the client. It goes into the assistant's prompt, so anything that isn't
 * part of a place name (tags such as `</air_quality_report>`, quotes, symbols) becomes a space.
 */
const placeLabel = cleanText(120)
  .transform((value) => value.replace(NOT_PLACE_NAME_CHARS, ' ').replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1));

/** Turns must alternate user, assistant, user, … and end with an answer, as the model expects. */
const alternates = (turns: readonly { role: 'user' | 'assistant' }[]): boolean =>
  turns.length % 2 === 0 &&
  turns.every((turn, i) => turn.role === (i % 2 === 0 ? 'user' : 'assistant'));

const numberFromQuery = (min: number, max: number) =>
  z.string().trim().min(1).transform(Number).pipe(z.number().min(min).max(max));

export const latitude = z.number().min(-90).max(90);
export const longitude = z.number().min(-180).max(180);

const conditionsList = z.array(z.enum(HEALTH_CONDITIONS)).max(HEALTH_CONDITIONS.length);
const unique = <T>(values: T[]): T[] => [...new Set(values)];

export const profileSchema = z.object({
  conditions: conditionsList.default([]).transform(unique),
  ageGroup: z.enum(AGE_GROUPS).default('adult'),
  activity: z.enum(ACTIVITIES).default('walking'),
});

export const locationsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(PLACE_NAME, 'Use letters, numbers and basic punctuation only'),
});

export const airQualityQuerySchema = z.object({
  lat: numberFromQuery(-90, 90),
  lon: numberFromQuery(-180, 180),
  // Comma-separated in the query string, e.g. conditions=respiratory,pregnancy
  conditions: z
    .string()
    .optional()
    .transform((value) => (value ? value.split(',').filter(Boolean) : []))
    .pipe(conditionsList)
    .transform(unique),
  ageGroup: z.enum(AGE_GROUPS).default('adult'),
  activity: z.enum(ACTIVITIES).default('walking'),
});

export const chatBodySchema = z
  .object({
    question: cleanText(500),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          content: cleanText(2000),
        }),
      )
      .max(10)
      .default([])
      .refine(alternates, {
        message: 'History must alternate user and assistant turns, starting with the user',
      }),
    location: z.object({
      latitude,
      longitude,
      name: placeLabel.optional(),
    }),
    profile: profileSchema.default({ conditions: [], ageGroup: 'adult', activity: 'walking' }),
  })
  .strict();

export type ChatBody = z.infer<typeof chatBodySchema>;
