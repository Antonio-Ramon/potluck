import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { ConfigError, loadConfig } from '../src/config.js';
import { createMemoryImageStorage } from '../src/images/memory.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { Config } from '../src/config.js';
import { buildTestApp, testConfig } from './helpers.js';

// App sem Google configurado, como no desenvolvimento local sem credenciais
function appWithoutGoogle(overrides: Partial<Config> = {}) {
  return createApp({ config: testConfig(overrides), store: createMemoryStore(), googleStrategy: null, images: createMemoryImageStorage() });
}

describe('login de desenvolvimento ligado', () => {
  it('cria a sessão de um Host padrão e redireciona para Minhas listas', async () => {
    const agent = request.agent(buildTestApp({ devLogin: true }));

    const res = await agent.get('/auth/dev-login');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/minhas-listas');

    const me = await agent.get('/api/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ email: 'dev@potluck.local', name: 'Host de desenvolvimento', avatarUrl: null });
  });

  it('aceita e-mail e nome, para simular mais de um Host', async () => {
    const app = buildTestApp({ devLogin: true });
    const ana = request.agent(app);
    const bia = request.agent(app);
    await ana.get('/auth/dev-login').query({ email: 'ana@example.com', name: 'Ana' });
    await bia.get('/auth/dev-login').query({ email: 'bia@example.com', name: 'Bia' });

    const anaMe = (await ana.get('/api/me')).body;
    const biaMe = (await bia.get('/api/me')).body;
    expect(anaMe).toMatchObject({ email: 'ana@example.com', name: 'Ana' });
    expect(biaMe).toMatchObject({ email: 'bia@example.com', name: 'Bia' });
    expect(anaMe.id).not.toBe(biaMe.id);
  });

  it('o mesmo e-mail volta para o mesmo Host', async () => {
    const app = buildTestApp({ devLogin: true });
    const first = request.agent(app);
    const second = request.agent(app);
    await first.get('/auth/dev-login').query({ email: 'ana@example.com' });
    await second.get('/auth/dev-login').query({ email: 'ana@example.com' });

    expect((await second.get('/api/me')).body.id).toBe((await first.get('/api/me')).body.id);
  });

  it('não se confunde com o Host do Google de mesmo e-mail', async () => {
    const app = buildTestApp({ devLogin: true });
    const google = request.agent(app);
    await google.get('/auth/google/callback').query({ sub: 'google-1', email: 'ana@example.com' });
    const dev = request.agent(app);
    await dev.get('/auth/dev-login').query({ email: 'ana@example.com' });

    expect((await dev.get('/api/me')).body.id).not.toBe((await google.get('/api/me')).body.id);
  });

  it('recusa e-mail inválido com 400', async () => {
    const agent = request.agent(buildTestApp({ devLogin: true }));
    const res = await agent.get('/auth/dev-login').query({ email: 'não é e-mail' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
    expect((await agent.get('/api/me')).status).toBe(401);
  });

  it('sem Google configurado, /auth/google leva ao login de desenvolvimento', async () => {
    const res = await request(appWithoutGoogle({ devLogin: true })).get('/auth/google');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/auth/dev-login');
  });
});

describe('login de desenvolvimento desligado', () => {
  it('responde 404 e não cria sessão', async () => {
    const agent = request.agent(buildTestApp());
    const res = await agent.get('/auth/dev-login');
    expect(res.status).toBe(404);
    expect(res.body.error).toBeTruthy();
    expect((await agent.get('/api/me')).status).toBe(401);
  });

  it('em produção não funciona nem com a flag ligada (defesa extra além da config)', async () => {
    const agent = request.agent(buildTestApp({ devLogin: true, production: true }));
    expect((await agent.get('/auth/dev-login')).status).toBe(404);
    expect((await agent.get('/api/me')).status).toBe(401);
  });

  it('sem Google e sem a flag, /auth/google continua respondendo 503', async () => {
    expect((await request(appWithoutGoogle()).get('/auth/google')).status).toBe(503);
  });
});

describe('DEV_LOGIN na config', () => {
  it('fica desligado por padrão', () => {
    expect(loadConfig({}).devLogin).toBe(false);
  });

  it('liga com DEV_LOGIN=true fora de produção', () => {
    expect(loadConfig({ DEV_LOGIN: 'true' }).devLogin).toBe(true);
  });

  it('recusa DEV_LOGIN=true em produção', () => {
    const prod = {
      NODE_ENV: 'production',
      DEV_LOGIN: 'true',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      SESSION_SECRET: 'x'.repeat(32),
      PUBLIC_BASE_URL: 'https://potluck.example',
    };
    expect(() => loadConfig(prod)).toThrow(ConfigError);
    expect(() => loadConfig(prod)).toThrow(/DEV_LOGIN/);
  });
});
