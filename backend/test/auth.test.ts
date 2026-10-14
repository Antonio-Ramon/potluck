import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createGoogleStrategy } from '../src/auth/google.js';
import { createMemoryImageStorage } from '../src/images/memory.js';
import { createMemoryStore } from '../src/store/memory.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost, testConfig } from './helpers.js';

describe('login do Host', () => {
  it('no primeiro login cria o Host e /api/me devolve os dados dele', async () => {
    const agent = request.agent(buildTestApp());
    await signInAsHost(agent, { sub: 'google-1', email: 'ana@example.com', name: 'Ana', avatarUrl: 'https://img/ana.png' });

    const res = await agent.get('/api/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Ana',
      email: 'ana@example.com',
      avatarUrl: 'https://img/ana.png',
      maxLists: 5,
    });
  });

  it('/api/me informa o limite de Lists por Host, para o front bloquear "Nova lista"', async () => {
    const agent = request.agent(buildTestApp({ maxListsPerHost: 3 }));
    await signInAsHost(agent, { sub: 'google-1' });
    expect((await agent.get('/api/me')).body.maxLists).toBe(3);
  });

  it('o callback redireciona para Minhas listas', async () => {
    const res = await signInAsHost(request.agent(buildTestApp()), { sub: 'google-1' });
    expect(res.headers.location).toBe('/minhas-listas');
  });

  it('nos logins seguintes reaproveita o mesmo Host e atualiza os dados do Google', async () => {
    const app = buildTestApp();
    const first = request.agent(app);
    await signInAsHost(first, { sub: 'google-1', name: 'Ana' });
    const second = request.agent(app);
    await signInAsHost(second, { sub: 'google-1', name: 'Ana Maria' });

    const before = (await first.get('/api/me')).body;
    const after = (await second.get('/api/me')).body;
    expect(after.id).toBe(before.id);
    expect(after.name).toBe('Ana Maria');
  });

  it('outra conta Google vira outro Host', async () => {
    const app = buildTestApp();
    const ana = request.agent(app);
    await signInAsHost(ana, { sub: 'google-1' });
    const bia = request.agent(app);
    await signInAsHost(bia, { sub: 'google-2' });
    expect((await bia.get('/api/me')).body.id).not.toBe((await ana.get('/api/me')).body.id);
  });

  it('login recusado no Google volta para a página inicial sem sessão', async () => {
    const agent = request.agent(buildTestApp());
    // Sem perfil na query, a estratégia simulada age como um login cancelado
    const res = await agent.get('/auth/google/callback');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
    expect((await agent.get('/api/me')).status).toBe(401);
  });
});

describe('/api/me', () => {
  it('sem sessão responde 401', async () => {
    const res = await request(buildTestApp()).get('/api/me');
    expect(res.status).toBe(401);
    expect(res.body.error).toBeTruthy();
  });
});

describe('cookie de sessão', () => {
  // Em produção o Cloud Run recebe HTTPS e repassa em HTTP com X-Forwarded-Proto
  async function sessionCookies(proto: 'https' | 'http') {
    const res = await request(buildTestApp())
      .get('/auth/google/callback')
      .set('X-Forwarded-Proto', proto)
      .query({ sub: 'google-1', email: 'ana@example.com' });
    const cookies = res.get('Set-Cookie') ?? [];
    return {
      sid: cookies.find((c) => c.startsWith('sid='))!,
      signature: cookies.find((c) => c.startsWith('sid.sig=')),
    };
  }

  it('é sid, httpOnly, SameSite=Lax, dura 30 dias e é assinado', async () => {
    const { sid, signature } = await sessionCookies('https');
    expect(sid).toMatch(/;\s*httponly/i);
    expect(sid).toMatch(/;\s*samesite=lax/i);
    expect(sid).toMatch(/;\s*secure/i);
    const expires = new Date(/expires=([^;]+)/i.exec(sid)![1]!).getTime();
    const days = (expires - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    expect(signature).toBeDefined();
  });

  it('guarda só o id do Host', async () => {
    const { sid } = await sessionCookies('https');
    const value = /^sid=([^;]+)/.exec(sid)![1]!;
    const content = JSON.parse(Buffer.from(value, 'base64').toString());
    expect(Object.keys(content)).toEqual(['hostId']);
  });

  it('em HTTP puro (desenvolvimento local) não é marcado como secure', async () => {
    const { sid } = await sessionCookies('http');
    expect(sid).not.toMatch(/;\s*secure/i);
  });
});

describe('sessão entre processos', () => {
  // Cookies da sessão como o navegador os reenviaria
  async function signedInCookies(app: ReturnType<typeof buildTestApp>) {
    const res = await signInAsHost(request.agent(app), { sub: 'google-1' });
    return (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]!);
  }

  it('continua valendo em outro processo com o mesmo segredo (Cloud Run trocou a instância)', async () => {
    const store = createMemoryStore();
    const cookies = await signedInCookies(buildTestApp({}, store));

    const res = await request(buildTestApp({}, store)).get('/api/me').set('Cookie', cookies);
    expect(res.status).toBe(200);
  });

  it('não vale com outro segredo', async () => {
    const store = createMemoryStore();
    const cookies = await signedInCookies(buildTestApp({}, store));

    const res = await request(buildTestApp({ sessionSecret: 'outro-segredo' }, store)).get('/api/me').set('Cookie', cookies);
    expect(res.status).toBe(401);
  });

  it('não vale se o conteúdo do cookie for trocado', async () => {
    const store = createMemoryStore();
    const app = buildTestApp({}, store);
    const cookies = await signedInCookies(app);
    const bia = await signInAsHost(request.agent(app), { sub: 'google-2' });
    // Troca o conteúdo pelo de outro Host, mantendo a assinatura original
    const otherSid = (bia.get('Set-Cookie') ?? []).find((c) => c.startsWith('sid='))!.split(';')[0]!;
    const forged = cookies.map((c) => (c.startsWith('sid=') ? otherSid : c));

    expect((await request(app).get('/api/me').set('Cookie', forged)).status).toBe(401);
  });
});

describe('logout', () => {
  it('encerra a sessão', async () => {
    const agent = request.agent(buildTestApp());
    await signInAsHost(agent, { sub: 'google-1' });

    const res = await agent.post('/auth/logout').set('Origin', TEST_BASE_URL);
    expect(res.status).toBe(204);
    expect((await agent.get('/api/me')).status).toBe(401);
  });

  it('sem sessão também responde 204', async () => {
    const res = await request(buildTestApp()).post('/auth/logout').set('Origin', TEST_BASE_URL);
    expect(res.status).toBe(204);
  });
});

describe('início do login com o Google de verdade', () => {
  it('redireciona ao Google pedindo openid, email e profile, com o callback na origem pública', async () => {
    const config = testConfig({ google: { clientId: 'client-id', clientSecret: 'client-secret' } });
    const googleStrategy = createGoogleStrategy(config.google!, config.publicBaseUrl);
    const app = createApp({ config, store: createMemoryStore(), googleStrategy, images: createMemoryImageStorage() });

    const res = await request(app).get('/auth/google');
    expect(res.status).toBe(302);
    const location = new URL(res.headers.location!);
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.searchParams.get('scope')?.split(' ').sort()).toEqual(['email', 'openid', 'profile']);
    expect(location.searchParams.get('redirect_uri')).toBe(`${TEST_BASE_URL}/auth/google/callback`);
    expect(location.searchParams.get('client_id')).toBe('client-id');
  });

  it('responde 503 quando o login com Google não está configurado', async () => {
    const app = createApp({ config: testConfig(), store: createMemoryStore(), googleStrategy: null, images: createMemoryImageStorage() });
    expect((await request(app).get('/auth/google')).status).toBe(503);
    expect((await request(app).get('/auth/google/callback')).status).toBe(503);
  });
});
