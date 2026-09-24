import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from './helpers.js';

describe('documentação da API (Swagger)', () => {
  it('serve o Swagger UI em /docs quando ligada', async () => {
    const res = await request(buildTestApp({ enableApiDocs: true })).get('/docs/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger-ui');
  });

  it('serve o documento OpenAPI 3 quando ligada', async () => {
    const res = await request(buildTestApp({ enableApiDocs: true })).get('/docs/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toMatch(/^3\./);
    expect(res.body.paths['/api/health']).toBeDefined();
  });

  it('não existe quando desligada', async () => {
    const app = buildTestApp({ enableApiDocs: false });
    expect((await request(app).get('/docs/')).status).toBe(404);
    expect((await request(app).get('/docs/openapi.json')).status).toBe(404);
  });
});
