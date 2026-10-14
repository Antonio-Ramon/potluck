import type { PublicList } from '@potluck/shared';
import request from 'supertest';
import type { Response } from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { describe, expect, it } from 'vitest';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

// Ids quaisquer: o limite é montado no app e vale antes de a rota conferir se a List, o Item ou o
// Claim existem (até o limite, essas chamadas chegam aos handlers reais e recebem 404 ou 400)
const SHARE_CODE = 'abcdefghij012345';
const ID = '00000000-0000-4000-8000-000000000000';
const CLAIM_PATH = `/api/public/lists/${SHARE_CODE}/items/${ID}/claims`;
const REDUCE_PATH = `/api/public/claims/${ID}/reduce`;

// IP do Guest como a Vercel informa no rewrite
const fromIp = (ip: string) => ({ 'x-vercel-forwarded-for': ip });

// Faz `times` requisições em sequência e devolve os status
async function statuses(times: number, send: (i: number) => Promise<Response>): Promise<number[]> {
  const result: number[] = [];
  for (let i = 0; i < times; i++) result.push((await send(i)).status);
  return result;
}

describe('limite de Claims e Reductions públicos', () => {
  it('a partir da 11ª escrita no minuto, o mesmo IP recebe 429', async () => {
    const app = buildTestApp();
    const ip = fromIp('203.0.113.10');
    // Claims e Reductions somam no mesmo limite
    const first = await statuses(10, (i) =>
      request(app).post(i % 2 ? REDUCE_PATH : CLAIM_PATH).set(ORIGIN).set(ip).send({}),
    );
    expect(first).not.toContain(429);

    const blocked = await request(app).post(CLAIM_PATH).set(ORIGIN).set(ip).send({ guestName: 'Ana', quantity: 1 });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/tente de novo/i);
    expect((await request(app).post(REDUCE_PATH).set(ORIGIN).set(ip).send({})).status).toBe(429);
  });

  it('Claims de verdade passam até o limite e o 11º recebe 429 sem ser gravado', async () => {
    const app = buildTestApp();
    const host = request.agent(app);
    await signInAsHost(host, { sub: 'google-ana' });
    const list = (await host.post('/api/lists').set(ORIGIN).send({ title: 'Chá da Ana' })).body as { id: string; shareCode: string };
    const item = (await host.post(`/api/lists/${list.id}/items`).set(ORIGIN).send({ name: 'Copos', needed: 20 })).body as { id: string };
    const path = `/api/public/lists/${list.shareCode}/items/${item.id}/claims`;
    const ip = fromIp('203.0.113.10');
    const body = { guestName: 'Bia', quantity: 1 };

    expect(await statuses(10, () => request(app).post(path).set(ORIGIN).set(ip).send(body))).toEqual(Array(10).fill(201));
    expect((await request(app).post(path).set(ORIGIN).set(ip).send(body)).status).toBe(429);

    // O Claim recusado pelo limite não conta no Claimed
    const publicList = await request(app).get(`/api/public/lists/${list.shareCode}`).set(fromIp('203.0.113.20'));
    const publicItem = (publicList.body as PublicList).items.find((i) => i.id === item.id);
    expect(publicItem?.quantity_claimed).toBe(10);
  });

  it('outro IP continua podendo fazer Claims', async () => {
    const app = buildTestApp();
    await statuses(11, () => request(app).post(CLAIM_PATH).set(ORIGIN).set(fromIp('203.0.113.10')).send({}));

    const other = await request(app).post(CLAIM_PATH).set(ORIGIN).set(fromIp('203.0.113.20')).send({});
    expect(other.status).not.toBe(429);
  });

  it('o IP bloqueado nas escritas públicas ainda consegue ver a List', async () => {
    const app = buildTestApp();
    const ip = fromIp('203.0.113.10');
    await statuses(11, () => request(app).post(CLAIM_PATH).set(ORIGIN).set(ip).send({}));

    expect((await request(app).get(`/api/public/lists/${SHARE_CODE}`).set(ip)).status).not.toBe(429);
  });
});

describe('limite de uploads', () => {
  async function hostAgent(app: ReturnType<typeof buildTestApp>, sub: string) {
    const agent = request.agent(app);
    await signInAsHost(agent, { sub });
    return agent;
  }

  const upload = (agent: TestAgent, i: number, ip = '203.0.113.10') =>
    agent
      .put(i % 2 ? `/api/items/${ID}/image` : `/api/lists/${ID}/cover`)
      .set(ORIGIN)
      .set(fromIp(ip));

  it('a partir do 21º upload em 10 minutos, o Host recebe 429, mesmo trocando de IP', async () => {
    const app = buildTestApp();
    const agent = await hostAgent(app, 'google-1');
    // Capa da List e imagem de Item somam no mesmo limite
    expect(await statuses(20, (i) => upload(agent, i))).not.toContain(429);

    const blocked = await upload(agent, 0, '198.51.100.99');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/tente de novo/i);
  });

  it('o limite é por Host: outro Host no mesmo IP continua enviando', async () => {
    const app = buildTestApp();
    const ana = await hostAgent(app, 'google-1');
    await statuses(21, (i) => upload(ana, i));

    const bia = await hostAgent(app, 'google-2');
    expect((await upload(bia, 0)).status).not.toBe(429);
  });

  it('o Host sem uploads sobrando ainda usa as outras rotas', async () => {
    const app = buildTestApp();
    const agent = await hostAgent(app, 'google-1');
    await statuses(21, (i) => upload(agent, i));

    expect((await agent.get('/api/lists').set(fromIp('203.0.113.10'))).status).toBe(200);
  });
});

describe('limite geral', () => {
  it('a partir da 121ª requisição no minuto, o mesmo IP recebe 429', async () => {
    const app = buildTestApp();
    const ip = fromIp('203.0.113.10');
    expect(await statuses(120, () => request(app).get('/api/health').set(ip))).toEqual(Array(120).fill(200));

    const blocked = await request(app).get('/api/health').set(ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/tente de novo/i);
  });

  it('conta todas as rotas juntas e não bloqueia outro IP', async () => {
    const app = buildTestApp();
    const ip = fromIp('203.0.113.10');
    await statuses(120, (i) => request(app).get(i % 2 ? '/api/health' : '/api/me').set(ip));

    expect((await request(app).get('/api/lists').set(ip)).status).toBe(429);
    expect((await request(app).get('/api/health').set(fromIp('203.0.113.20'))).status).toBe(200);
  });
});

describe('IP do cliente', () => {
  // Esgota o limite geral de um cliente e devolve o status da requisição seguinte
  async function afterExhausting(app: ReturnType<typeof buildTestApp>, path: string, exhaust: Record<string, string>, next: Record<string, string>) {
    await statuses(120, () => request(app).get(path).set(exhaust));
    return (await request(app).get(path).set(next)).status;
  }

  it('em /api, lê x-vercel-forwarded-for', async () => {
    const app = buildTestApp();
    expect(await afterExhausting(app, '/api/health', fromIp('203.0.113.10'), fromIp('203.0.113.10'))).toBe(429);
    expect((await request(app).get('/api/health').set(fromIp('203.0.113.20'))).status).toBe(200);
  });

  it('em /api, usa o primeiro endereço de x-vercel-forwarded-for', async () => {
    const app = buildTestApp();
    const status = await afterExhausting(
      app,
      '/api/health',
      fromIp('203.0.113.10, 10.0.0.1'),
      fromIp('203.0.113.10, 10.0.0.2'),
    );
    expect(status).toBe(429);
  });

  it('em /api, sem x-vercel-forwarded-for, lê x-real-ip', async () => {
    const app = buildTestApp();
    const ip = { 'x-real-ip': '203.0.113.10' };
    expect(await afterExhausting(app, '/api/health', ip, ip)).toBe(429);
    expect((await request(app).get('/api/health').set({ 'x-real-ip': '203.0.113.20' })).status).toBe(200);
  });

  it('em /api, x-vercel-forwarded-for vale mais que x-real-ip', async () => {
    const app = buildTestApp();
    const status = await afterExhausting(
      app,
      '/api/health',
      { ...fromIp('203.0.113.10'), 'x-real-ip': '198.51.100.1' },
      { ...fromIp('203.0.113.10'), 'x-real-ip': '198.51.100.2' },
    );
    expect(status).toBe(429);
  });

  it('em /api, ignora o X-Forwarded-For', async () => {
    const app = buildTestApp();
    const status = await afterExhausting(
      app,
      '/api/health',
      { ...fromIp('203.0.113.10'), 'X-Forwarded-For': '198.51.100.1' },
      { ...fromIp('203.0.113.10'), 'X-Forwarded-For': '198.51.100.2' },
    );
    expect(status).toBe(429);
  });

  it('em /auth, lê x-vercel-forwarded-for / x-real-ip', async () => {
    const app = buildTestApp();
    expect(await afterExhausting(app, '/auth/google', fromIp('203.0.113.10'), fromIp('203.0.113.10'))).toBe(429);
    expect((await request(app).get('/auth/google').set(fromIp('203.0.113.20'))).status).not.toBe(429);
    expect((await request(app).get('/auth/google').set({ 'x-real-ip': '203.0.113.30' })).status).not.toBe(429);
  });

  it('em /sse, usa o IP do trust proxy e ignora os cabeçalhos da Vercel', async () => {
    const app = buildTestApp();
    const path = `/sse/lists/${SHARE_CODE}`;
    const status = await afterExhausting(
      app,
      path,
      { 'X-Forwarded-For': '203.0.113.10', ...fromIp('198.51.100.1') },
      { 'X-Forwarded-For': '203.0.113.10', ...fromIp('198.51.100.2'), 'x-real-ip': '198.51.100.3' },
    );
    expect(status).toBe(429);
    // Com trust proxy = 1, o IP é o último endereço do X-Forwarded-For (o que o proxy do Cloud Run acrescenta)
    expect((await request(app).get(path).set({ 'X-Forwarded-For': '198.51.100.1, 203.0.113.20' })).status).not.toBe(429);
  });
});
