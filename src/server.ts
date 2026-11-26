import Anthropic from '@anthropic-ai/sdk';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { CachedAirQualityProvider } from './services/airQualityProvider.js';
import { ClaudeAssistant } from './services/assistant/claudeAssistant.js';
import { RuleBasedAssistant } from './services/assistant/ruleAssistant.js';
import { OpenMeteoProvider } from './services/openMeteo.js';
import { createLogger } from './utils/logger.js';

try {
  process.loadEnvFile();
} catch {
  // No .env file: rely on the real environment.
}

const config = loadConfig(process.env);
const logger = createLogger(config.logLevel);

const provider = new CachedAirQualityProvider(new OpenMeteoProvider(), {
  ttlMs: config.cacheTtlMs,
});
const rules = new RuleBasedAssistant();
const assistant = config.anthropicApiKey
  ? new ClaudeAssistant(new Anthropic({ apiKey: config.anthropicApiKey, timeout: 30_000 }), {
      model: config.anthropicModel,
    })
  : rules;

const app = createApp({
  provider,
  assistant,
  fallbackAssistant: assistant === rules ? null : rules,
  logger,
  trustProxy: config.trustProxy,
  isProduction: config.isProduction,
});

const server = app.listen(config.port, () => {
  logger.info('server started', { port: config.port, assistant: assistant.source });
});

function shutdown(signal: string): void {
  logger.info('shutting down', { signal });
  server.close(() => process.exit(0));
  // Force exit if open connections (e.g. streaming chats) don't finish in time.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
