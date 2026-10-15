import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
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

describe('ENABLE_API_DOCS na config', () => {
  // As variáveis que a produção exige (valores fictícios)
  const prod = {
    NODE_ENV: 'production',
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secret',
    SESSION_SECRET: 'x'.repeat(32),
    PUBLIC_BASE_URL: 'https://potluck.example',
  };

  it('fica ligado por padrão fora de produção', () => {
    expect(loadConfig({}).enableApiDocs).toBe(true);
  });

  it('fica desligado por padrão em produção', () => {
    expect(loadConfig(prod).enableApiDocs).toBe(false);
  });

  it('segue o valor explícito, em qualquer ambiente', () => {
    expect(loadConfig({ ENABLE_API_DOCS: 'false' }).enableApiDocs).toBe(false);
    expect(loadConfig({ ...prod, ENABLE_API_DOCS: 'true' }).enableApiDocs).toBe(true);
  });
});
