/** Minimal structured (JSON lines) logger. Never pass user messages or secrets as metadata. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 99,
};

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export function createLogger(
  level: LogLevel = 'info',
  sink: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Logger {
  const threshold = LEVEL_ORDER[level];
  const log =
    (lvl: Exclude<LogLevel, 'silent'>) =>
    (message: string, meta: Record<string, unknown> = {}): void => {
      if (LEVEL_ORDER[lvl] < threshold) return;
      sink(JSON.stringify({ time: new Date().toISOString(), level: lvl, message, ...meta }));
    };
  return { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') };
}

export const silentLogger: Logger = createLogger('silent');
