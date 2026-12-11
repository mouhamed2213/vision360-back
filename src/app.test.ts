import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';

describe('Socle backend — middlewares, validation, erreurs et OpenAPI', () => {
  it('expose GET /api/v1/health avec Helmet, CORS et X-Request-Id', async () => {
    const app = createApp({ frontOrigin: 'http://localhost:5173' });
    const response = await request(app)
      .get('/api/v1/health?verbose=true')
      .set('Origin', 'http://localhost:5173');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toEqual(expect.any(String));
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.body).toEqual({
      status: 'ok',
      timestamp: expect.any(String),
      uptimeSeconds: expect.any(Number),
    });
  });

  it('renvoie le format standard sur une erreur de validation Zod', async () => {
    const app = createApp();
    const response = await request(app).get('/api/v1/health?verbose=invalid');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Les données envoyées sont invalides.',
        details: expect.arrayContaining([
          expect.objectContaining({
            path: 'query.verbose',
            message: expect.any(String),
          }),
        ]),
      },
    });
  });

  it('renvoie le format standard 404 pour une route inconnue', async () => {
    const app = createApp();
    const response = await request(app).get('/api/v1/route-inexistante');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route introuvable.',
        details: [],
      },
    });
  });

  it('applique le rate limiting avec le format d’erreur standard', async () => {
    const app = createApp({ rateLimitMax: 2, rateLimitWindowMs: 60_000 });

    const first = await request(app).get('/health');
    const second = await request(app).get('/health');
    const third = await request(app).get('/health');

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(third.body).toEqual({
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Trop de requêtes, veuillez réessayer plus tard.',
        details: [],
      },
    });
  });

  it('sert la documentation OpenAPI sur /api/docs et /api/docs.json', async () => {
    const app = createApp();

    const specResponse = await request(app).get('/api/docs.json');
    expect(specResponse.status).toBe(200);
    expect(specResponse.body.openapi).toBe('3.0.3');
    expect(specResponse.body.paths['/health']).toBeDefined();
    expect(specResponse.body.paths['/api/v1/health']).toBeDefined();

    const uiResponse = await request(app).get('/api/docs/');
    expect(uiResponse.status).toBe(200);
    expect(uiResponse.text).toContain('Swagger UI');
  });
});
