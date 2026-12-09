/**
 * QA-36 — API responses must not be cached. Authenticated JSON holds personal
 * and financial data; with no Cache-Control a browser or shared proxy may keep
 * it. The signed-link file routes set their own private max-age and must keep it.
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

describe('API caching headers', () => {
  const app = createApp();

  it('marks ordinary API answers no-store (success, 401 and 404 alike)', async () => {
    const ok = await request(app).get('/api/health').expect(200);
    const unauth = await request(app).get('/api/users').expect(401);
    const missing = await request(app).get('/api/does-not-exist').expect(404);
    for (const res of [ok, unauth, missing]) {
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });
});
