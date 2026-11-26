import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CHAT_BODY, testApp } from './helpers.js';

describe('security headers', () => {
  it('sets a strict CSP and hardening headers', async () => {
    const res = await request(testApp()).get('/');
    const csp = res.headers['content-security-policy'] as string;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['permissions-policy']).toContain('geolocation=(self)');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });

  it('adds HSTS and upgrades insecure requests in production', async () => {
    const res = await request(testApp({ isProduction: true })).get('/');
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(res.headers['content-security-policy']).toContain('upgrade-insecure-requests');
  });
});

describe('rate limiting', () => {
  it('limits data endpoints per client', async () => {
    const app = testApp({ rateLimit: { apiLimit: 2, chatLimit: 10 } });
    await request(app).get('/api/health').expect(200);
    await request(app).get('/api/health').expect(200);
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('rate_limited');
    expect(res.headers['ratelimit-policy']).toBeDefined();
  });

  it('applies a tighter limit to the chat endpoint', async () => {
    const app = testApp({ rateLimit: { apiLimit: 100, chatLimit: 1 } });
    await request(app).post('/api/chat').send(CHAT_BODY).expect(200);
    const res = await request(app).post('/api/chat').send(CHAT_BODY);
    expect(res.status).toBe(429);
    expect(res.body.error.message).toMatch(/too quickly/);
  });
});

describe('request body handling', () => {
  it('rejects oversized bodies', async () => {
    const res = await request(testApp())
      .post('/api/chat')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ ...CHAT_BODY, question: 'x'.repeat(20_000) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('payload_too_large');
  });

  it('rejects malformed JSON without leaking parser details', async () => {
    const res = await request(testApp())
      .post('/api/chat')
      .set('content-type', 'application/json')
      .send('{"question":');
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({
      code: 'bad_request',
      message: 'The request could not be read.',
    });
  });
});

describe('compression', () => {
  it('compresses JSON responses', async () => {
    const res = await request(testApp())
      .get('/api/air-quality')
      .query({ lat: '1', lon: '1' })
      .set('accept-encoding', 'gzip');
    expect(res.headers['content-encoding']).toBe('gzip');
  });
});
