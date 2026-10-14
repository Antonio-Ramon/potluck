import type { PublicList } from '@potluck/shared';
import sharp from 'sharp';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { describe, expect, it } from 'vitest';
import { createMemoryImageStorage } from '../src/images/memory.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { ItemStatus, Store } from '../src/store/store.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

const LIST_GONE = 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.';

interface CreatedList {
  id: string;
  shareCode: string;
}

// App com um Host logado (Ana) e uma List dela. O Guest chama sem sessão nenhuma.
async function setup(store: Store = createMemoryStore()) {
  const app = buildTestApp({}, store);
  const host = request.agent(app);
  await signInAsHost(host, { sub: 'google-ana', email: 'ana@example.com', name: 'Ana' });
  const res = await host.post('/api/lists').set(ORIGIN).send({
    title: 'Chá da Ana',
    eventAt: '2026-11-20T22:00:00.000Z',
    location: 'Rua das Flores, 10',
    message: 'Venham!',
  });
  expect(res.status).toBe(201);
  return { app, store, host, list: res.body as CreatedList, guest: request(app) };
}

async function createItem(host: TestAgent, listId: string, body: Record<string, unknown>): Promise<{ id: string }> {
  const res = await host.post(`/api/lists/${listId}/items`).set(ORIGIN).send(body);
  expect(res.status).toBe(201);
  return res.body;
}

const itemNames = (body: PublicList) => body.items.map((i) => i.name);

// Store que finge Claims em alguns Items (os Claims ainda não existem no Store):
// `claimed` diz quantas unidades de cada Item, pelo nome, já foram escolhidas.
function storeWithClaims(claimed: Record<string, number>): Store {
  const store = createMemoryStore();
  return {
    ...store,
    async itemStatusesOfList(listId) {
      return (await store.itemStatusesOfList(listId)).map((item): ItemStatus => {
        const quantity = claimed[item.name] ?? 0;
        if (!quantity) return item;
        const group = { guestName: 'Maria', guestNameKey: 'maria', quantity, claims: [{ id: `claim-${item.id}`, quantity }] };
        return { ...item, claimed: quantity, remaining: item.needed - quantity, groups: [group] };
      });
    },
  };
}

describe('GET /api/public/lists/:shareCode', () => {
  it('sem login, devolve o cabeçalho e os Items no formato PublicList', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Jogo de copos', needed: 6, description: 'De vidro' });
    const panela = await createItem(host, list.id, { name: 'Panela', needed: 1 });

    const res = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(res.status).toBe(200);
    const expected: PublicList = {
      title: 'Chá da Ana',
      event_at: '2026-11-20T22:00:00.000Z',
      location: 'Rua das Flores, 10',
      message: 'Venham!',
      cover_url: null,
      closed: false,
      items: [
        {
          id: copos.id,
          list_id: list.id,
          name: 'Jogo de copos',
          description: 'De vidro',
          image_url: null,
          quantity_needed: 6,
          quantity_claimed: 0,
          quantity_remaining: 6,
          sort_order: expect.any(Number),
          groups: [],
        },
        {
          id: panela.id,
          list_id: list.id,
          name: 'Panela',
          description: null,
          image_url: null,
          quantity_needed: 1,
          quantity_claimed: 0,
          quantity_remaining: 1,
          sort_order: expect.any(Number),
          groups: [],
        },
      ],
    };
    expect(res.body).toEqual(expected);
  });

  it('List sem Items e sem campos opcionais', async () => {
    const { host, guest } = await setup();
    const created = (await host.post('/api/lists').set(ORIGIN).send({ title: 'Vazia' })).body as CreatedList;

    const res = await guest.get(`/api/public/lists/${created.shareCode}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      title: 'Vazia',
      event_at: null,
      location: null,
      message: null,
      cover_url: null,
      closed: false,
      items: [],
    });
  });

  it('mostra Needed, Claimed, Remaining e os chips de Guest name', async () => {
    const { host, list, guest } = await setup(storeWithClaims({ Copos: 2 }));
    await createItem(host, list.id, { name: 'Copos', needed: 6 });

    const res = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({
      quantity_needed: 6,
      quantity_claimed: 2,
      quantity_remaining: 4,
      groups: [{ guest_name: 'Maria', guest_name_key: 'maria', quantity: 2, claims: [{ id: expect.any(String), quantity: 2 }] }],
    });
  });

  it('segue a ordem do Host', async () => {
    const { host, list, guest } = await setup();
    await createItem(host, list.id, { name: 'Copos', needed: 1 });
    await createItem(host, list.id, { name: 'Pratos', needed: 1 });
    const talheres = await createItem(host, list.id, { name: 'Talheres', needed: 1 });
    await host.post(`/api/items/${talheres.id}/move`).set(ORIGIN).send({ direction: -1 });

    const res = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(itemNames(res.body)).toEqual(['Copos', 'Talheres', 'Pratos']);
  });

  it('Items com Remaining > 0 primeiro e depois os Complete, cada grupo na ordem do Host', async () => {
    const { host, list, guest } = await setup(storeWithClaims({ Copos: 2, Talheres: 1, Panela: 1 }));
    for (const [name, needed] of [['Copos', 2], ['Pratos', 3], ['Talheres', 4], ['Panela', 1], ['Tapete', 1]] as const) {
      await createItem(host, list.id, { name, needed });
    }

    const res = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(res.status).toBe(200);
    // Copos e Panela estão Complete; Talheres tem Claim mas ainda tem Remaining
    expect(itemNames(res.body)).toEqual(['Pratos', 'Talheres', 'Tapete', 'Copos', 'Panela']);
    expect(res.body.items.map((i: { quantity_remaining: number }) => i.quantity_remaining)).toEqual([3, 3, 1, 0, 0]);
  });

  it('List Closed continua visível, com closed = true', async () => {
    const memory = createMemoryStore();
    // Ainda não há rota para encerrar a List: o Store devolve a List como Closed
    const store: Store = {
      ...memory,
      async findListByShareCode(shareCode) {
        const list = await memory.findListByShareCode(shareCode);
        return list && { ...list, closedAt: new Date() };
      },
    };
    const { list, guest } = await setup(store);

    const res = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(res.status).toBe(200);
    expect(res.body.closed).toBe(true);
  });

  it.each([
    ['inexistente', 'abcdefghij012345'],
    ['curto demais', 'abc'],
    ['com maiúsculas', 'ABCDEFGHIJ012345'],
    ['com caracteres fora de [a-z0-9]', 'abcdefghij01234-'],
  ])('Share code %s responde 404 com a mensagem para o Guest', async (_case, code) => {
    const { guest } = await setup();
    const res = await guest.get(`/api/public/lists/${code}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: LIST_GONE });
  });

  it('o Share link de uma List apagada responde 404', async () => {
    const { host, list, guest } = await setup();
    await host.delete(`/api/lists/${list.id}`).set(ORIGIN).send({ confirmTitle: 'Chá da Ana' });

    const res = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe(LIST_GONE);
  });

  it('cada Share link mostra só a própria List', async () => {
    const { host, list, guest } = await setup();
    const other = (await host.post('/api/lists').set(ORIGIN).send({ title: 'Outra' })).body as CreatedList;
    await createItem(host, list.id, { name: 'Copos', needed: 1 });
    await createItem(host, other.id, { name: 'Vassoura', needed: 1 });

    const res = await guest.get(`/api/public/lists/${other.shareCode}`);
    expect(res.body.title).toBe('Outra');
    expect(itemNames(res.body)).toEqual(['Vassoura']);
  });

  it('não expõe host_id, e-mail do Host nem hash de token', async () => {
    const { store, host, list, guest } = await setup(storeWithClaims({ Copos: 1 }));
    await createItem(host, list.id, { name: 'Copos', needed: 2 });
    const owner = (await store.findList(list.id))!;

    const res = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(res.status).toBe(200);
    const raw = res.text;
    expect(raw).not.toContain(owner.hostId);
    expect(raw).not.toContain('ana@example.com');
    expect(raw).not.toMatch(/host|email|hash|token/i);
    // Nem o id da List nem o Share code vão no cabeçalho
    expect(Object.keys(res.body).sort()).toEqual(['closed', 'cover_url', 'event_at', 'items', 'location', 'message', 'title']);
  });

  it('traz as URLs públicas da capa e das imagens dos Items enviadas pelo Host', async () => {
    const images = createMemoryImageStorage();
    const app = buildTestApp({}, createMemoryStore(), images);
    const host = request.agent(app);
    await signInAsHost(host, { sub: 'google-ana' });
    const list = (await host.post('/api/lists').set(ORIGIN).send({ title: 'Chá da Ana' })).body as CreatedList;
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 1 });
    await createItem(host, list.id, { name: 'Panela', needed: 1 });
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#4a9' } }).png().toBuffer();
    const file = { filename: 'foto.png', contentType: 'image/png' };
    const cover = await host.put(`/api/lists/${list.id}/cover`).set(ORIGIN).attach('image', png, file);
    const image = await host.put(`/api/items/${copos.id}/image`).set(ORIGIN).attach('image', png, file);
    expect(cover.status).toBe(200);
    expect(image.status).toBe(200);

    const res = await request(app).get(`/api/public/lists/${list.shareCode}`);
    expect(res.status).toBe(200);
    expect(res.body.cover_url).toBe(cover.body.coverUrl);
    expect(res.body.cover_url).toMatch(/^memory:\/\/images\/lists\//);
    expect(res.body.items.map((i: { name: string; image_url: string | null }) => [i.name, i.image_url])).toEqual([
      ['Copos', image.body.imageUrl],
      ['Panela', null],
    ]);
  });
});
