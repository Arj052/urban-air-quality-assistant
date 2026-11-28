// @ts-check
/**
 * Per-device preferences in localStorage. Storage can be unavailable (private mode, blocked
 * cookies), so every access is guarded and the app works without it.
 */

const KEY = 'aerhaven:v2';
/**
 * Older keys, newest first. Their place and profile are still read so nobody loses them, but not
 * their theme: those versions saved the default theme even when nobody had chosen one.
 */
const LEGACY_KEYS = ['aerhaven:v1', 'airwise:v1'];

/**
 * @typedef {{ name: string, latitude: number, longitude: number }} SavedPlace
 * @typedef {{ conditions: string[], ageGroup: string, activity: string }} SavedProfile
 * @typedef {{ place?: SavedPlace, profile?: SavedProfile, theme?: 'light' | 'dark' }} SavedState
 */

/**
 * @param {Storage | undefined} [storage]
 * @returns {SavedState}
 */
export function loadState(storage = globalThis.localStorage) {
  try {
    const current = storage?.getItem(KEY);
    if (current) return sanitize(JSON.parse(current));
    const legacy = LEGACY_KEYS.map((key) => storage?.getItem(key)).find(Boolean);
    if (!legacy) return {};
    const saved = sanitize(JSON.parse(legacy));
    delete saved.theme;
    return saved;
  } catch {
    return {};
  }
}

/** @param {unknown} value */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * @param {unknown} place
 * @returns {place is SavedPlace}
 */
function isPlace(place) {
  if (!isRecord(place)) return false;
  const { name, latitude, longitude } = /** @type {Record<string, unknown>} */ (place);
  return (
    typeof name === 'string' &&
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

/**
 * @param {unknown} profile
 * @returns {profile is SavedProfile}
 */
function isProfile(profile) {
  if (!isRecord(profile)) return false;
  const { conditions, ageGroup, activity } = /** @type {Record<string, unknown>} */ (profile);
  return (
    Array.isArray(conditions) &&
    conditions.every((c) => typeof c === 'string') &&
    typeof ageGroup === 'string' &&
    typeof activity === 'string'
  );
}

/**
 * Keeps only the saved fields that have the right shape. Storage can be edited by hand or left
 * over from an older version, and a bad value must not break the page on load.
 * @param {unknown} parsed
 * @returns {SavedState}
 */
function sanitize(parsed) {
  if (!isRecord(parsed)) return {};
  const { place, profile, theme } = /** @type {Record<string, unknown>} */ (parsed);
  return {
    ...(isPlace(place) ? { place } : {}),
    ...(isProfile(profile) ? { profile } : {}),
    ...(theme === 'light' || theme === 'dark' ? { theme } : {}),
  };
}

/**
 * @param {SavedState} state
 * @param {Storage | undefined} [storage]
 */
export function saveState(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: preferences just won't persist.
  }
}
