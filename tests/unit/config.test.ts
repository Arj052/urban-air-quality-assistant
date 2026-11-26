import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../src/config.js';

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    expect(loadConfig({})).toEqual({
      port: 8080,
      isProduction: false,
      logLevel: 'info',
      anthropicApiKey: undefined,
      anthropicModel: 'claude-opus-5-5',
      trustProxy: 0,
      cacheTtlMs: 600_000,
    });
  });

  it('reads and coerces values', () => {
    const config = loadConfig({
      PORT: '3000',
      NODE_ENV: 'production',
      ANTHROPIC_API_KEY: 'sk-test',
      ANTHROPIC_MODEL: 'claude-sonnet-5-5',
      TRUST_PROXY: '1',
      CACHE_TTL_SECONDS: '60',
      LOG_LEVEL: 'warn',
    });
    expect(config).toMatchObject({
      port: 3000,
      isProduction: true,
      anthropicApiKey: 'sk-test',
      anthropicModel: 'claude-sonnet-5-5',
      trustProxy: 1,
      cacheTtlMs: 60_000,
      logLevel: 'warn',
    });
  });

  it('treats blank values as unset', () => {
    const config = loadConfig({ PORT: '', ANTHROPIC_API_KEY: '   ' });
    expect(config.port).toBe(8080);
    expect(config.anthropicApiKey).toBeUndefined();
  });

  it('silences logs in tests by default', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).logLevel).toBe('silent');
  });

  it('fails fast on invalid values', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
