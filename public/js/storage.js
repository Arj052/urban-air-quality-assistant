// @ts-check
/**
 * Per-device preferences in localStorage. Storage can be unavailable (private mode, blocked
 * cookies), so every access is guarded and the app works without it.
 */

const KEY = 'airwise:v1';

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
    const raw = storage?.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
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
