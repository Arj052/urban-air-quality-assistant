import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';

/**
 * Strict security headers. The CSP allows only same-origin scripts, styles and connections,
 * with no inline code, so injected markup cannot run.
 */
export function securityHeaders({ isProduction }: { isProduction: boolean }): RequestHandler[] {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'"],
    'img-src': ["'self'", 'data:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  if (isProduction) directives['upgrade-insecure-requests'] = [];

  return [
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives },
      strictTransportSecurity: isProduction
        ? { maxAge: 31_536_000, includeSubDomains: true }
        : false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
    (_req, res, next) => {
      // Only this origin may ask for the user's location; everything else is off.
      res.setHeader(
        'Permissions-Policy',
        'geolocation=(self), camera=(), microphone=(), payment=()',
      );
      next();
    },
  ];
}

export interface RateLimitOptions {
  windowMs?: number;
  /**
   * Requests per window for data endpoints. Each search makes one lookup plus up to five AQI
   * previews, so this allows about 20 searches a minute per visitor.
   */
  apiLimit?: number;
  /** Requests per window for the (costlier) chat endpoint. */
  chatLimit?: number;
}

const limitHandler = (message: string): RequestHandler => {
  return (_req, res) => {
    res.status(429).json({ error: { code: 'rate_limited', message } });
  };
};

export function createRateLimiters({
  windowMs = 60_000,
  apiLimit = 120,
  chatLimit = 10,
}: RateLimitOptions = {}): { api: RequestHandler; chat: RequestHandler } {
  const common = { windowMs, standardHeaders: 'draft-8', legacyHeaders: false } as const;
  return {
    api: rateLimit({
      ...common,
      limit: apiLimit,
      handler: limitHandler('Too many requests. Please wait a minute and try again.'),
    }),
    chat: rateLimit({
      ...common,
      limit: chatLimit,
      handler: limitHandler('You are sending messages too quickly. Please wait a minute.'),
    }),
  };
}
