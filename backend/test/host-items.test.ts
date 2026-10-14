import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../src/store/memory.js';
import type { Store } from '../src/store/store.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

async function hostAgent(app = buildTestApp(), sub = 'google-1') {
  const agent = request.agent(app);
  await signInAsHost(agent, { sub });
  return agent;
}

async function createList(agent: TestAgent, title = 'Chá da Ana'): Promise<{ id: string }> {
  const res = await agent.post('/api/lists').set(ORIGIN).send({ title });
  expect(res.status).toBe(201);
  return res.body;
}

function createItem(agent: TestAgent, listId: string, body: unknown) {
  return agent.post(`/api/lists/${listId}/items`).set(ORIGIN).send(body as object);
}

function moveItem(agent: TestAgent, itemId: string, direction: unknown) {
  return agent.post(`/api/items/${itemId}/move`).set(ORIGIN).send({ direction });
}

// Não há rota de Host que liste os Items (a tela do Host os recebe pelo stream);
// a ordem é conferida direto no Store, a mesma porta que o stream vai ler.
async function itemNames(store: Store, listId: string) {
  return (await store.itemsOfList(listId)).map((i) => i.name);
}

// App com o Store à mão, um Host logado e uma List dele
async function setup(overrides: Parameters<typeof buildTestApp>[0] = {}) {
  const store = createMemoryStore();
  const app = buildTestApp(overrides, store);
  const agent = await hostAgent(app);
  const list = await createList(agent);
  return { store, app, agent, list };
}

describe('criar Item', () => {
  it('cria com nome e Needed e devolve o Item', async () => {
    const { agent, list } = await setup();
    const res = await createItem(agent, list.id, { name: 'Jogo de copos', needed: 2 });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      listId: list.id,
      name: 'Jogo de copos',
      needed: 2,
      description: null,
      imageUrl: null,
      createdAt: expect.any(String),
    });
  });

  it('aceita descrição, e descrição em branco vira null', async () => {
    const { agent, list } = await setup();
    const withDescription = await createItem(agent, list.id, { name: 'Panela', needed: 1, description: '  Inox, 24 cm  ' });
    const blank = await createItem(agent, list.id, { name: 'Tapete', needed: 1, description: '   ' });

    expect(withDescription.status).toBe(201);
    expect(withDescription.body).toMatchObject({ name: 'Panela', description: 'Inox, 24 cm' });
    expect(blank.body.description).toBeNull();
  });

  it('cada Item novo entra no fim da ordem', async () => {
    const { store, agent, list } = await setup();
    for (const name of ['Copos', 'Pratos', 'Talheres']) {
      expect((await createItem(agent, list.id, { name, needed: 1 })).status).toBe(201);
    }
    expect(await itemNames(store, list.id)).toEqual(['Copos', 'Pratos', 'Talheres']);
  });

  it('entra no fim mesmo depois de reordenar e apagar', async () => {
    const { store, agent, list } = await setup();
    const copos = (await createItem(agent, list.id, { name: 'Copos', needed: 1 })).body;
    const pratos = (await createItem(agent, list.id, { name: 'Pratos', needed: 1 })).body;
    await moveItem(agent, pratos.id, -1);
    await agent.delete(`/api/items/${copos.id}`).set(ORIGIN);

    await createItem(agent, list.id, { name: 'Talheres', needed: 1 });
    expect(await itemNames(store, list.id)).toEqual(['Pratos', 'Talheres']);
  });

  it('aceita os limites', async () => {
    const { agent, list } = await setup();
    const max = await createItem(agent, list.id, { name: 'a'.repeat(120), needed: 999, description: 'a'.repeat(500) });
    const min = await createItem(agent, list.id, { name: 'a', needed: 1 });
    expect(max.status).toBe(201);
    expect(min.status).toBe(201);
  });

  it.each([
    ['sem nome', { needed: 1 }, 'Informe o nome.'],
    ['nome em branco', { name: '   ', needed: 1 }, 'Informe o nome.'],
    ['nome com mais de 120 caracteres', { name: 'a'.repeat(121), needed: 1 }, 'O nome pode ter até 120 caracteres.'],
    ['sem Needed', { name: 'Copos' }, 'Informe a quantidade: um número inteiro de 1 a 999.'],
    ['Needed zero', { name: 'Copos', needed: 0 }, 'Informe a quantidade: um número inteiro de 1 a 999.'],
    ['Needed acima de 999', { name: 'Copos', needed: 1000 }, 'Informe a quantidade: um número inteiro de 1 a 999.'],
    ['Needed fracionado', { name: 'Copos', needed: 1.5 }, 'Informe a quantidade: um número inteiro de 1 a 999.'],
    ['Needed em texto', { name: 'Copos', needed: '2' }, 'Informe a quantidade: um número inteiro de 1 a 999.'],
    ['descrição com mais de 500 caracteres', { name: 'Copos', needed: 1, description: 'a'.repeat(501) }, 'A descrição pode ter até 500 caracteres.'],
    ['corpo que não é objeto', ['Copos'], 'Envie os dados como um objeto JSON.'],
  ])('recusa %s com 400 e a mensagem do que corrigir', async (_case, body, error) => {
    const { store, agent, list } = await setup();
    const res = await createItem(agent, list.id, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
    expect(await store.itemsOfList(list.id)).toEqual([]);
  });

  it('o 101º Item é recusado com a mensagem do limite', async () => {
    const { store, agent, list } = await setup();
    for (let i = 1; i <= 100; i++) {
      expect((await createItem(agent, list.id, { name: `Item ${i}`, needed: 1 })).status).toBe(201);
    }

    const res = await createItem(agent, list.id, { name: 'Item 101', needed: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('A lista atingiu o limite de 100 Items. Apague um para adicionar outro.');
    expect(await store.itemsOfList(list.id)).toHaveLength(100);
  });

  it('o limite vem de MAX_ITEMS_PER_LIST e é por List', async () => {
    const { agent, list } = await setup({ maxItemsPerList: 1 });
    const other = await createList(agent, 'Outra');

    expect((await createItem(agent, list.id, { name: 'A', needed: 1 })).status).toBe(201);
    const refused = await createItem(agent, list.id, { name: 'B', needed: 1 });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('A lista atingiu o limite de 1 Items. Apague um para adicionar outro.');
    expect((await createItem(agent, other.id, { name: 'C', needed: 1 })).status).toBe(201);
  });

  it('apagar um Item libera espaço no limite', async () => {
    const { agent, list } = await setup({ maxItemsPerList: 1 });
    const item = (await createItem(agent, list.id, { name: 'A', needed: 1 })).body;
    await agent.delete(`/api/items/${item.id}`).set(ORIGIN);
    expect((await createItem(agent, list.id, { name: 'B', needed: 1 })).status).toBe(201);
  });

  it('List inexistente responde 404', async () => {
    const { agent } = await setup();
    for (const id of ['nao-existe', '00000000-0000-4000-8000-000000000000']) {
      const res = await createItem(agent, id, { name: 'Copos', needed: 1 });
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Lista não encontrada.');
    }
  });
});

describe('editar e apagar Item', () => {
  it('PATCH altera só os campos enviados', async () => {
    const { store, agent, list } = await setup();
    const item = (await createItem(agent, list.id, { name: 'Copos', needed: 2, description: 'De vidro' })).body;

    const res = await agent.patch(`/api/items/${item.id}`).set(ORIGIN).send({ name: 'Jogo de copos', needed: 6 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...item, name: 'Jogo de copos', needed: 6 });
    expect(await store.findItem(item.id)).toMatchObject({ name: 'Jogo de copos', needed: 6, description: 'De vidro' });
  });

  it('PATCH com null apaga a descrição', async () => {
    const { agent, list } = await setup();
    const item = (await createItem(agent, list.id, { name: 'Copos', needed: 2, description: 'De vidro' })).body;

    const res = await agent.patch(`/api/items/${item.id}`).set(ORIGIN).send({ description: null });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Copos', needed: 2, description: null });
  });

  it('PATCH não muda a posição do Item', async () => {
    const { store, agent, list } = await setup();
    const copos = (await createItem(agent, list.id, { name: 'Copos', needed: 1 })).body;
    await createItem(agent, list.id, { name: 'Pratos', needed: 1 });

    await agent.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ name: 'Taças' });
    expect(await itemNames(store, list.id)).toEqual(['Taças', 'Pratos']);
  });

  it.each([
    ['nome em branco', { name: '' }],
    ['nome nulo', { name: null }],
    ['Needed nulo', { needed: null }],
    ['Needed zero', { needed: 0 }],
    ['Needed acima de 999', { needed: 1000 }],
    ['descrição longa demais', { description: 'a'.repeat(501) }],
  ])('PATCH recusa %s com 400 e o Item continua igual', async (_case, body) => {
    const { store, agent, list } = await setup();
    const item = (await createItem(agent, list.id, { name: 'Copos', needed: 2 })).body;

    const res = await agent.patch(`/api/items/${item.id}`).set(ORIGIN).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
    expect(await store.findItem(item.id)).toMatchObject({ name: 'Copos', needed: 2, description: null });
  });

  it('DELETE apaga o Item', async () => {
    const { store, agent, list } = await setup();
    const copos = (await createItem(agent, list.id, { name: 'Copos', needed: 1 })).body;
    await createItem(agent, list.id, { name: 'Pratos', needed: 1 });

    const res = await agent.delete(`/api/items/${copos.id}`).set(ORIGIN);
    expect(res.status).toBe(204);
    expect(await store.findItem(copos.id)).toBeNull();
    expect(await itemNames(store, list.id)).toEqual(['Pratos']);
  });

  it('Item inexistente responde 404 em todas as rotas', async () => {
    const { agent } = await setup();
    for (const id of ['nao-existe', '00000000-0000-4000-8000-000000000000']) {
      const responses = [
        await agent.patch(`/api/items/${id}`).set(ORIGIN).send({ name: 'X' }),
        await agent.delete(`/api/items/${id}`).set(ORIGIN),
        await moveItem(agent, id, 1),
      ];
      for (const res of responses) {
        expect(res.status).toBe(404);
        expect(res.body.error).toBe('Item não encontrado.');
      }
    }
  });

  it('um Item apagado responde 404 depois', async () => {
    const { agent, list } = await setup();
    const item = (await createItem(agent, list.id, { name: 'Copos', needed: 1 })).body;
    await agent.delete(`/api/items/${item.id}`).set(ORIGIN);
    expect((await agent.delete(`/api/items/${item.id}`).set(ORIGIN)).status).toBe(404);
  });
});

describe('ordenar Items com ↑/↓', () => {
  async function threeItems() {
    const ctx = await setup();
    const ids: Record<string, string> = {};
    for (const name of ['Copos', 'Pratos', 'Talheres']) {
      ids[name] = (await createItem(ctx.agent, ctx.list.id, { name, needed: 1 })).body.id;
    }
    return { ...ctx, ids };
  }

  it('direction -1 troca com o vizinho de cima', async () => {
    const { store, agent, list, ids } = await threeItems();
    const res = await moveItem(agent, ids.Talheres!, -1);
    expect(res.status).toBe(204);
    expect(await itemNames(store, list.id)).toEqual(['Copos', 'Talheres', 'Pratos']);
  });

  it('direction 1 troca com o vizinho de baixo', async () => {
    const { store, agent, list, ids } = await threeItems();
    const res = await moveItem(agent, ids.Copos!, 1);
    expect(res.status).toBe(204);
    expect(await itemNames(store, list.id)).toEqual(['Pratos', 'Copos', 'Talheres']);
  });

  it('na ponta, não faz nada', async () => {
    const { store, agent, list, ids } = await threeItems();
    expect((await moveItem(agent, ids.Copos!, -1)).status).toBe(204);
    expect((await moveItem(agent, ids.Talheres!, 1)).status).toBe(204);
    expect(await itemNames(store, list.id)).toEqual(['Copos', 'Pratos', 'Talheres']);
  });

  it('pula o buraco deixado por um Item apagado', async () => {
    const { store, agent, list, ids } = await threeItems();
    await agent.delete(`/api/items/${ids.Pratos}`).set(ORIGIN);
    await moveItem(agent, ids.Talheres!, -1);
    expect(await itemNames(store, list.id)).toEqual(['Talheres', 'Copos']);
  });

  it('não mexe nos Items de outra List', async () => {
    const { store, agent, list, ids } = await threeItems();
    const other = await createList(agent, 'Outra');
    await createItem(agent, other.id, { name: 'Vassoura', needed: 1 });
    await createItem(agent, other.id, { name: 'Balde', needed: 1 });

    await moveItem(agent, ids.Copos!, -1);
    await moveItem(agent, ids.Talheres!, 1);
    expect(await itemNames(store, list.id)).toEqual(['Copos', 'Pratos', 'Talheres']);
    expect(await itemNames(store, other.id)).toEqual(['Vassoura', 'Balde']);
  });

  it.each([
    ['sem direction', undefined],
    ['direction 0', 0],
    ['direction 2', 2],
    ['direction em texto', 'up'],
  ])('recusa %s com 400', async (_case, direction) => {
    const { store, agent, list, ids } = await threeItems();
    const res = await moveItem(agent, ids.Pratos!, direction);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Informe a direção: -1 para subir ou 1 para descer.');
    expect(await itemNames(store, list.id)).toEqual(['Copos', 'Pratos', 'Talheres']);
  });
});

describe('contagem de Items em "Minhas listas"', () => {
  it('GET /api/lists conta os Items de cada List', async () => {
    const { agent, list } = await setup();
    const other = await createList(agent, 'Outra');
    await createList(agent, 'Vazia');
    for (const name of ['Copos', 'Pratos', 'Talheres']) await createItem(agent, list.id, { name, needed: 2 });
    const vassoura = (await createItem(agent, other.id, { name: 'Vassoura', needed: 1 })).body;
    await createItem(agent, other.id, { name: 'Balde', needed: 1 });
    await agent.delete(`/api/items/${vassoura.id}`).set(ORIGIN);

    const res = await agent.get('/api/lists');
    expect(res.status).toBe(200);
    const counts = Object.fromEntries(
      res.body.map((l: { title: string; itemCount: number; completeItemCount: number }) => [l.title, [l.itemCount, l.completeItemCount]]),
    );
    // Sem Claims, nenhum Item está Complete
    expect(counts).toEqual({ 'Chá da Ana': [3, 0], Outra: [1, 0], Vazia: [0, 0] });
  });

  it('apagar a List apaga os Items dela', async () => {
    const { store, agent, list } = await setup();
    const item = (await createItem(agent, list.id, { name: 'Copos', needed: 1 })).body;

    await agent.delete(`/api/lists/${list.id}`).set(ORIGIN).send({ confirmTitle: 'Chá da Ana' });
    expect(await store.findItem(item.id)).toBeNull();
    expect(await store.itemsOfList(list.id)).toEqual([]);
  });
});

describe('isolamento entre Hosts', () => {
  it('os Items da List de outro Host respondem como não encontrados', async () => {
    const { store, app, agent: ana, list } = await setup();
    const bia = await hostAgent(app, 'google-2');
    const copos = (await createItem(ana, list.id, { name: 'Copos', needed: 2 })).body;
    await createItem(ana, list.id, { name: 'Pratos', needed: 1 });

    const create = await createItem(bia, list.id, { name: 'Invasor', needed: 1 });
    expect(create.status).toBe(404);
    expect(create.body.error).toBe('Lista não encontrada.');

    const responses = [
      await bia.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ name: 'Invadido' }),
      await bia.delete(`/api/items/${copos.id}`).set(ORIGIN),
      await moveItem(bia, copos.id, 1),
    ];
    for (const res of responses) {
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Item não encontrado.');
    }

    // Nada mudou para a dona
    expect(await itemNames(store, list.id)).toEqual(['Copos', 'Pratos']);
    expect(await store.findItem(copos.id)).toMatchObject({ name: 'Copos', needed: 2 });
  });

  it('sem sessão, todas as rotas de Item respondem 401', async () => {
    const { app, agent, list } = await setup();
    const item = (await createItem(agent, list.id, { name: 'Copos', needed: 1 })).body;
    const anon = request(app);

    const responses = [
      await anon.post(`/api/lists/${list.id}/items`).set(ORIGIN).send({ name: 'X', needed: 1 }),
      await anon.patch(`/api/items/${item.id}`).set(ORIGIN).send({ name: 'X' }),
      await anon.delete(`/api/items/${item.id}`).set(ORIGIN),
      await anon.post(`/api/items/${item.id}/move`).set(ORIGIN).send({ direction: 1 }),
    ];
    for (const res of responses) expect(res.status).toBe(401);
  });

  it('escrita sem a origem do app é recusada', async () => {
    const { agent, list } = await setup();
    const res = await agent.post(`/api/lists/${list.id}/items`).set('Origin', 'https://evil.test').send({ name: 'X', needed: 1 });
    expect(res.status).toBe(403);
  });
});
