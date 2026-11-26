import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/utils/logger.js';

describe('createLogger', () => {
  it('writes JSON lines at or above the configured level', () => {
    const lines: string[] = [];
    const logger = createLogger('info', (line) => lines.push(line));
    logger.debug('hidden');
    logger.info('shown', { path: '/api' });
    logger.error('failed');
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0] as string);
    expect(first).toMatchObject({ level: 'info', message: 'shown', path: '/api' });
    expect(typeof first.time).toBe('string');
  });

  it('writes nothing when silent', () => {
    const lines: string[] = [];
    const logger = createLogger('silent', (line) => lines.push(line));
    logger.error('nope');
    logger.warn('nope');
    expect(lines).toHaveLength(0);
  });
});
