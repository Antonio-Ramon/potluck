import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { describe, expect, it } from 'vitest';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

async function hostAgent(app = buildTestApp(), sub = 'google-1') {
  const agent = request.agent(app);
  await signInAsHost(agent, { sub });
  return agent;
}

function createList(agent: TestAgent, body: Record<string, unknown>) {
  return agent.post('/api/lists').set(ORIGIN).send(body);
}

describe('criar List', () => {
  it('cria só com o título e devolve a List com um Share link', async () => {
    const agent = await hostAgent();
    const res = await createList(agent, { title: 'Chá da Ana' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      title: 'Chá da Ana',
      eventAt: null,
      location: null,
      message: null,
      shareCode: expect.stringMatching(/^[a-z0-9]{16}$/),
      shareUrl: expect.stringMatching(new RegExp(`^${TEST_BASE_URL}/l/[a-z0-9]{16}$`)),
      closed: false,
      coverUrl: null,
      createdAt: expect.any(String),
    });
    expect(res.body.shareUrl).toBe(`${TEST_BASE_URL}/l/${res.body.shareCode}`);
  });

  it('aceita data e hora, local e mensagem', async () => {
    const agent = await hostAgent();
    const res = await createList(agent, {
      title: 'Chá da Ana',
      eventAt: '2026-11-20T19:00:00.000Z',
      location: 'Rua das Flores, 10',
      message: 'Venham!',
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ eventAt: '2026-11-20T19:00:00.000Z', location: 'Rua das Flores, 10', message: 'Venham!' });
  });

  it('cada List nasce com um Share link diferente', async () => {
    const agent = await hostAgent();
    const a = await createList(agent, { title: 'A' });
    const b = await createList(agent, { title: 'B' });
    expect(a.body.shareCode).not.toBe(b.body.shareCode);
  });

  it.each([
    ['sem título', {}],
    ['título em branco', { title: '   ' }],
    ['título com mais de 120 caracteres', { title: 'a'.repeat(121) }],
    ['local com mais de 200 caracteres', { title: 'A', location: 'a'.repeat(201) }],
    ['mensagem com mais de 1000 caracteres', { title: 'A', message: 'a'.repeat(1001) }],
    ['data e hora inválida', { title: 'A', eventAt: 'amanhã' }],
  ])('recusa %s com 400 e mensagem', async (_case, body) => {
    const agent = await hostAgent();
    const res = await createList(agent, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it.each([
    ['local que não é texto', { title: 'A', location: 123 }, 'O local precisa ser um texto.'],
    ['local longo demais', { title: 'A', location: 'a'.repeat(201) }, 'O local pode ter até 200 caracteres.'],
    ['corpo que não é objeto', ['A'], 'Envie os dados como um objeto JSON.'],
  ])('a mensagem diz o que corrigir: %s', async (_case, body, error) => {
    const agent = await hostAgent();
    const res = await createList(agent, body as Record<string, unknown>);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
  });

  it('aceita os tamanhos máximos', async () => {
    const agent = await hostAgent();
    const res = await createList(agent, { title: 'a'.repeat(120), location: 'a'.repeat(200), message: 'a'.repeat(1000) });
    expect(res.status).toBe(201);
  });

  it('a 6ª List é recusada com a mensagem do limite', async () => {
    const agent = await hostAgent();
    for (let i = 1; i <= 5; i++) expect((await createList(agent, { title: `Lista ${i}` })).status).toBe(201);

    const res = await createList(agent, { title: 'Lista 6' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Você atingiu o limite de 5 listas. Apague uma antiga para criar outra.');
  });

  it('o limite vem de MAX_LISTS_PER_HOST e é por Host', async () => {
    const app = buildTestApp({ maxListsPerHost: 1 });
    const ana = await hostAgent(app, 'google-1');
    const bia = await hostAgent(app, 'google-2');

    expect((await createList(ana, { title: 'A' })).status).toBe(201);
    const refused = await createList(ana, { title: 'B' });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('Você atingiu o limite de 1 listas. Apague uma antiga para criar outra.');
    expect((await createList(bia, { title: 'C' })).status).toBe(201);
  });

  it('apagar uma List libera espaço no limite', async () => {
    const agent = await hostAgent(buildTestApp({ maxListsPerHost: 1 }));
    const list = (await createList(agent, { title: 'A' })).body;
    await agent.delete(`/api/lists/${list.id}`).set(ORIGIN).send({ confirmTitle: 'A' });
    expect((await createList(agent, { title: 'B' })).status).toBe(201);
  });
});

describe('listar as Lists do Host', () => {
  it('devolve só as Lists do Host, da mais nova para a mais antiga, com a contagem de Items', async () => {
    const app = buildTestApp();
    const ana = await hostAgent(app, 'google-1');
    const bia = await hostAgent(app, 'google-2');
    await createList(ana, { title: 'Primeira' });
    await createList(ana, { title: 'Segunda' });
    await createList(bia, { title: 'Da Bia' });

    const res = await ana.get('/api/lists');
    expect(res.status).toBe(200);
    expect(res.body.map((l: { title: string }) => l.title)).toEqual(['Segunda', 'Primeira']);
    expect(res.body[0]).toMatchObject({ itemCount: 0, completeItemCount: 0, closed: false });
    expect(res.body[0].shareCode).toMatch(/^[a-z0-9]{16}$/);
  });

  it('Host sem Lists recebe lista vazia', async () => {
    const res = await (await hostAgent()).get('/api/lists');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe('ver, editar e apagar uma List', () => {
  it('GET devolve a List', async () => {
    const agent = await hostAgent();
    const created = (await createList(agent, { title: 'Chá da Ana', location: 'Casa' })).body;

    const res = await agent.get(`/api/lists/${created.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(created);
  });

  it('PATCH altera só os campos enviados', async () => {
    const agent = await hostAgent();
    const created = (await createList(agent, { title: 'Chá', location: 'Casa', message: 'Oi' })).body;

    const res = await agent.patch(`/api/lists/${created.id}`).set(ORIGIN).send({ title: 'Chá da Ana', eventAt: '2026-11-20T19:00:00.000Z' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...created, title: 'Chá da Ana', eventAt: '2026-11-20T19:00:00.000Z' });
    expect((await agent.get(`/api/lists/${created.id}`)).body).toEqual(res.body);
  });

  it('PATCH com null apaga um campo opcional', async () => {
    const agent = await hostAgent();
    const created = (await createList(agent, { title: 'Chá', location: 'Casa', eventAt: '2026-11-20T19:00:00.000Z' })).body;

    const res = await agent.patch(`/api/lists/${created.id}`).set(ORIGIN).send({ location: null, eventAt: null });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ location: null, eventAt: null, title: 'Chá' });
  });

  it.each([
    ['título em branco', { title: '' }],
    ['título nulo', { title: null }],
    ['local longo demais', { location: 'a'.repeat(201) }],
  ])('PATCH recusa %s com 400', async (_case, body) => {
    const agent = await hostAgent();
    const created = (await createList(agent, { title: 'Chá' })).body;
    const res = await agent.patch(`/api/lists/${created.id}`).set(ORIGIN).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
    expect((await agent.get(`/api/lists/${created.id}`)).body.title).toBe('Chá');
  });

  it('DELETE com o título certo apaga a List', async () => {
    const agent = await hostAgent();
    const created = (await createList(agent, { title: 'Chá da Ana' })).body;

    const res = await agent.delete(`/api/lists/${created.id}`).set(ORIGIN).send({ confirmTitle: 'Chá da Ana' });
    expect(res.status).toBe(204);
    expect((await agent.get(`/api/lists/${created.id}`)).status).toBe(404);
    expect((await agent.get('/api/lists')).body).toEqual([]);
  });

  it.each([
    ['sem confirmTitle', {}],
    ['com título diferente', { confirmTitle: 'Chá da Bia' }],
  ])('DELETE %s é recusado e a List continua', async (_case, body) => {
    const agent = await hostAgent();
    const created = (await createList(agent, { title: 'Chá da Ana' })).body;

    const res = await agent.delete(`/api/lists/${created.id}`).set(ORIGIN).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
    expect((await agent.get(`/api/lists/${created.id}`)).status).toBe(200);
  });

  it('id inexistente responde 404', async () => {
    const agent = await hostAgent();
    expect((await agent.get('/api/lists/nao-existe')).status).toBe(404);
    expect((await agent.get('/api/lists/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});

describe('isolamento entre Hosts', () => {
  it('a List de outro Host responde como não encontrada em todas as rotas', async () => {
    const app = buildTestApp();
    const ana = await hostAgent(app, 'google-1');
    const bia = await hostAgent(app, 'google-2');
    const list = (await createList(ana, { title: 'Chá da Ana' })).body;

    const get = await bia.get(`/api/lists/${list.id}`);
    const patch = await bia.patch(`/api/lists/${list.id}`).set(ORIGIN).send({ title: 'Invadida' });
    const del = await bia.delete(`/api/lists/${list.id}`).set(ORIGIN).send({ confirmTitle: 'Chá da Ana' });
    for (const res of [get, patch, del]) {
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Lista não encontrada.');
    }

    // Nada mudou para a dona
    expect((await ana.get(`/api/lists/${list.id}`)).body).toEqual(list);
  });

  it('sem sessão, todas as rotas de List respondem 401', async () => {
    const app = buildTestApp();
    const list = (await createList(await hostAgent(app), { title: 'Chá' })).body;
    const anon = request(app);

    const responses = [
      await anon.get('/api/lists'),
      await anon.post('/api/lists').set(ORIGIN).send({ title: 'X' }),
      await anon.get(`/api/lists/${list.id}`),
      await anon.patch(`/api/lists/${list.id}`).set(ORIGIN).send({ title: 'X' }),
      await anon.delete(`/api/lists/${list.id}`).set(ORIGIN).send({ confirmTitle: 'Chá' }),
    ];
    for (const res of responses) expect(res.status).toBe(401);
  });
});
