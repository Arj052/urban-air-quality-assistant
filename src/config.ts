import { z } from 'zod';
import type { LogLevel } from './utils/logger.js';

/** Treats blank values (e.g. `PORT=` in a .env file) as unset so defaults apply. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema,
  );

const envSchema = z.object({
  PORT: optional(z.coerce.number().int().min(1).max(65535).default(8080)),
  NODE_ENV: optional(z.enum(['development', 'production', 'test']).default('development')),
  LOG_LEVEL: optional(z.enum(['debug', 'info', 'warn', 'error', 'silent']).optional()),
  ANTHROPIC_API_KEY: optional(z.string().trim().optional()),
  ANTHROPIC_MODEL: optional(z.string().trim().min(1).default('claude-opus-5-5')),
  TRUST_PROXY: optional(z.coerce.number().int().min(0).max(10).default(0)),
  CACHE_TTL_SECONDS: optional(z.coerce.number().int().min(0).max(86_400).default(600)),
});

export interface AppConfig {
  port: number;
  isProduction: boolean;
  logLevel: LogLevel;
  /** Present only when the Claude assistant should be enabled. */
  anthropicApiKey: string | undefined;
  anthropicModel: string;
  trustProxy: number;
  cacheTtlMs: number;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** Validates environment variables once at startup; fails fast with a readable message. */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new ConfigError(`Invalid configuration: ${problems.join('; ')}`);
  }
  const e = parsed.data;
  return {
    port: e.PORT,
    isProduction: e.NODE_ENV === 'production',
    logLevel: e.LOG_LEVEL ?? (e.NODE_ENV === 'test' ? 'silent' : 'info'),
    anthropicApiKey: e.ANTHROPIC_API_KEY,
    anthropicModel: e.ANTHROPIC_MODEL,
    trustProxy: e.TRUST_PROXY,
    cacheTtlMs: e.CACHE_TTL_SECONDS * 1000,
  };
}
