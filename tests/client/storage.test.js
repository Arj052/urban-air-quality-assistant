import { describe, expect, it } from 'vitest';
import { loadState, saveState } from '../../public/js/storage.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

describe('storage', () => {
  it('round-trips state', () => {
    const storage = memoryStorage();
    const state = { place: { name: 'Delhi', latitude: 1, longitude: 2 } };
    saveState(state, storage);
    expect(loadState(storage)).toEqual(state);
  });

  it('returns empty state for missing or corrupt data', () => {
    const storage = memoryStorage();
    expect(loadState(storage)).toEqual({});
    storage.setItem('aerhaven:v1', '{not json');
    expect(loadState(storage)).toEqual({});
    storage.setItem('aerhaven:v1', '42');
    expect(loadState(storage)).toEqual({});
  });

  it('drops saved fields with the wrong shape instead of breaking the page', () => {
    const storage = memoryStorage();
    storage.setItem(
      'aerhaven:v1',
      JSON.stringify({
        place: { name: 'Nowhere', latitude: '28', longitude: 77 },
        profile: { conditions: 'asthma', ageGroup: 'adult', activity: 'walking' },
        theme: 'neon',
      }),
    );
    expect(loadState(storage)).toEqual({});
    const good = {
      place: { name: 'Delhi', latitude: 28.65, longitude: 77.23 },
      profile: { conditions: ['respiratory'], ageGroup: 'child', activity: 'running' },
      theme: 'dark',
    };
    storage.setItem('aerhaven:v1', JSON.stringify({ ...good, extra: '<script>' }));
    expect(loadState(storage)).toEqual(good);
    storage.setItem('aerhaven:v1', '[]');
    expect(loadState(storage)).toEqual({});
  });

  it('still reads settings saved under the old app name', () => {
    const storage = memoryStorage();
    storage.setItem('airwise:v1', JSON.stringify({ theme: 'dark' }));
    expect(loadState(storage)).toEqual({ theme: 'dark' });
  });

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadState(broken)).toEqual({});
    expect(() => saveState({}, broken)).not.toThrow();
  });
});
