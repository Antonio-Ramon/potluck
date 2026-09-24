import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { TEST_BASE_URL, buildTestApp } from './helpers.js';

// Qualquer escrita serve; o logout é a que existe sem depender de outros dados.
const write = (app: ReturnType<typeof buildTestApp>) => request(app).post('/auth/logout');

describe('checagem de Origin nas escritas', () => {
  it('aceita a origem pública do app', async () => {
    expect((await write(buildTestApp()).set('Origin', TEST_BASE_URL)).status).toBe(204);
  });

  it('recusa outra origem', async () => {
    const res = await write(buildTestApp()).set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.body.error).toBeTruthy();
  });

  it('recusa escrita sem Origin', async () => {
    expect((await write(buildTestApp())).status).toBe(403);
  });

  it('vale para PATCH, PUT e DELETE também', async () => {
    const app = buildTestApp();
    for (const method of ['patch', 'put', 'delete'] as const) {
      const res = await request(app)[method]('/auth/logout').set('Origin', 'https://evil.example');
      expect(res.status, method).toBe(403);
    }
  });

  it('não se aplica a leituras', async () => {
    const res = await request(buildTestApp()).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.status).toBe(200);
  });

  describe('origem do próprio back-end (Swagger)', () => {
    const fromSwagger = (app: ReturnType<typeof buildTestApp>) =>
      write(app).set('Host', 'localhost:3000').set('Origin', 'http://localhost:3000');

    it('é aceita com o Swagger ligado (desenvolvimento)', async () => {
      expect((await fromSwagger(buildTestApp({ enableApiDocs: true }))).status).toBe(204);
    });

    it('é recusada com o Swagger desligado', async () => {
      expect((await fromSwagger(buildTestApp({ enableApiDocs: false }))).status).toBe(403);
    });

    it('é recusada em produção mesmo com o Swagger ligado', async () => {
      expect((await fromSwagger(buildTestApp({ enableApiDocs: true, production: true }))).status).toBe(403);
    });
  });
});
