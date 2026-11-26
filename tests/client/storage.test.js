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
    storage.setItem('airwise:v1', '{not json');
    expect(loadState(storage)).toEqual({});
    storage.setItem('airwise:v1', '42');
    expect(loadState(storage)).toEqual({});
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
