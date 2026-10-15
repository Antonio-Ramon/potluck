import type { PublicList } from '@potluck/shared';
import { createHash } from 'node:crypto';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { describe, expect, it } from 'vitest';
import { openApiDocument } from '../src/openapi.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { NewClaim, Store } from '../src/store/store.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

const LIST_GONE = 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.';
const NAME_ERROR = 'Informe seu nome, com 2 a 80 caracteres.';
const QUANTITY_ERROR = 'Informe a quantidade: um número inteiro a partir de 1.';
const unavailable = (remaining: number) => `Quantidade indisponível. Restam apenas ${remaining} unidade(s).`;
const protectedClaims = (claimed: number) => `Já há ${claimed} unidade(s) escolhida(s). Cancele as escolhas antes.`;

interface CreatedList {
  id: string;
  shareCode: string;
}

// App com um Host logado (Ana) e uma List dela. O Guest chama sem sessão nenhuma.
async function setup(store: Store = createMemoryStore()) {
  const app = buildTestApp({}, store);
  const host = request.agent(app);
  await signInAsHost(host, { sub: 'google-ana', email: 'ana@example.com', name: 'Ana' });
  const res = await host.post('/api/lists').set(ORIGIN).send({ title: 'Chá da Ana' });
  expect(res.status).toBe(201);
  return { app, store, host, list: res.body as CreatedList, guest: request(app) };
}

async function createItem(host: TestAgent, listId: string, body: Record<string, unknown>): Promise<{ id: string }> {
  const res = await host.post(`/api/lists/${listId}/items`).set(ORIGIN).send(body);
  expect(res.status).toBe(201);
  return res.body;
}

type Guest = ReturnType<typeof request>;

function claim(guest: Guest, shareCode: string, itemId: string, body: unknown) {
  return guest
    .post(`/api/public/lists/${shareCode}/items/${itemId}/claims`)
    .set(ORIGIN)
    .send(body as object);
}

async function publicList(guest: Guest, shareCode: string): Promise<PublicList> {
  const res = await guest.get(`/api/public/lists/${shareCode}`);
  expect(res.status).toBe(200);
  return res.body;
}

async function publicItem(guest: Guest, shareCode: string, itemId: string) {
  const item = (await publicList(guest, shareCode)).items.find((i) => i.id === itemId);
  expect(item).toBeDefined();
  return item!;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

describe('POST /api/public/lists/:shareCode/items/:itemId/claims', () => {
  it('sem login, cria o Claim e devolve { claimId, cancelToken }', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });

    const res = await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 2 });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ claimId: expect.any(String), cancelToken: expect.any(String) });

    const item = await publicItem(guest, list.shareCode, copos.id);
    expect(item.groups).toEqual([
      { guest_name: 'Maria', guest_name_key: 'maria', quantity: 2, claims: [{ id: res.body.claimId, quantity: 2 }] },
    ]);
  });

  it('o cancelToken é aleatório e só o hash SHA-256 chega ao Store', async () => {
    const memory = createMemoryStore();
    const received: NewClaim[] = [];
    const store: Store = {
      ...memory,
      async claimItem(input) {
        received.push(input);
        return memory.claimItem(input);
      },
    };
    const { host, list, guest } = await setup(store);
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });

    const first = await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 1 });
    const second = await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 1 });
    const tokens = [first.body.cancelToken as string, second.body.cancelToken as string];

    expect(tokens[0]).not.toBe(tokens[1]);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes em base64url
    expect(received.map((c) => c.cancelTokenHash)).toEqual(tokens.map(sha256));
    expect(JSON.stringify(received)).not.toContain(tokens[0]);
    expect(JSON.stringify(received)).not.toContain(tokens[1]);

    // O token não volta em nenhuma leitura
    const raw = (await guest.get(`/api/public/lists/${list.shareCode}`)).text;
    for (const token of tokens) {
      expect(raw).not.toContain(token);
      expect(raw).not.toContain(sha256(token));
    }
  });

  it('um Claim de 1 de 3 deixa Remaining 2', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 3 });

    expect((await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 1 })).status).toBe(201);
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({
      quantity_needed: 3,
      quantity_claimed: 1,
      quantity_remaining: 2,
    });
  });

  it('três Claims de 1 deixam o Item Complete, e ele vai para o fim da ordem do Guest', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 3 });
    await createItem(host, list.id, { name: 'Pratos', needed: 2 });
    await createItem(host, list.id, { name: 'Talheres', needed: 1 });

    for (const guestName of ['Maria', 'João', 'Bia']) {
      expect((await claim(guest, list.shareCode, copos.id, { guestName, quantity: 1 })).status).toBe(201);
    }

    const body = await publicList(guest, list.shareCode);
    expect(body.items.map((i) => i.name)).toEqual(['Pratos', 'Talheres', 'Copos']);
    expect(body.items[2]).toMatchObject({ quantity_claimed: 3, quantity_remaining: 0 });
    expect(body.items[2]!.groups.map((g) => [g.guest_name, g.quantity])).toEqual([
      ['Maria', 1],
      ['João', 1],
      ['Bia', 1],
    ]);

    // Complete não aceita mais Claims
    const refused = await claim(guest, list.shareCode, copos.id, { guestName: 'Lia', quantity: 1 });
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: unavailable(0) });
  });

  it('quantidade acima do Remaining responde 409 com o que resta, e nada é gravado', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 3 });
    await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 1 });

    const res = await claim(guest, list.shareCode, copos.id, { guestName: 'João', quantity: 3 });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: unavailable(2) });
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({ quantity_claimed: 1, quantity_remaining: 2 });

    // O que resta ainda pode ser escolhido
    expect((await claim(guest, list.shareCode, copos.id, { guestName: 'João', quantity: 2 })).status).toBe(201);
  });

  it('quantidade acima do Needed também responde 409', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 2 });

    const res = await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 1000 });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: unavailable(2) });
  });

  it('dois Claims em paralelo pela última unidade: só um vence', async () => {
    const { host, list, guest } = await setup();
    const panela = await createItem(host, list.id, { name: 'Panela', needed: 1 });

    const results = await Promise.all([
      claim(guest, list.shareCode, panela.id, { guestName: 'Maria', quantity: 1 }),
      claim(guest, list.shareCode, panela.id, { guestName: 'João', quantity: 1 }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body).toEqual({ error: unavailable(0) });
    expect(await publicItem(guest, list.shareCode, panela.id)).toMatchObject({ quantity_claimed: 1, quantity_remaining: 0 });
  });

  it('muitos Claims em paralelo nunca passam do Needed', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 5 });

    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => claim(guest, list.shareCode, copos.id, { guestName: `Guest ${i}`, quantity: 2 })),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    const item = await publicItem(guest, list.shareCode, copos.id);
    expect(item.quantity_claimed).toBe(4);
    expect(item.quantity_claimed).toBeLessThanOrEqual(item.quantity_needed);
  });

  it('o mesmo Guest name, com diferença de maiúsculas, acentos e espaços, vira um chip só com o primeiro nome digitado', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 10 });

    const first = await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 1 });
    const second = await claim(guest, list.shareCode, copos.id, { guestName: 'maria ', quantity: 1 });
    const other = await claim(guest, list.shareCode, copos.id, { guestName: 'José  Silva', quantity: 1 });
    const third = await claim(guest, list.shareCode, copos.id, { guestName: ' MÁRIA', quantity: 2 });
    const sameJose = await claim(guest, list.shareCode, copos.id, { guestName: 'jose silva', quantity: 1 });

    const item = await publicItem(guest, list.shareCode, copos.id);
    expect(item.groups).toEqual([
      {
        guest_name: 'Maria',
        guest_name_key: 'maria',
        quantity: 4,
        claims: [
          { id: first.body.claimId, quantity: 1 },
          { id: second.body.claimId, quantity: 1 },
          { id: third.body.claimId, quantity: 2 },
        ],
      },
      {
        guest_name: 'José Silva',
        guest_name_key: 'jose silva',
        quantity: 2,
        claims: [
          { id: other.body.claimId, quantity: 1 },
          { id: sameJose.body.claimId, quantity: 1 },
        ],
      },
    ]);
  });

  it('o mesmo Guest name em Items diferentes vira um chip em cada Item', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 2 });
    const pratos = await createItem(host, list.id, { name: 'Pratos', needed: 2 });
    await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 1 });
    await claim(guest, list.shareCode, pratos.id, { guestName: 'maria', quantity: 2 });

    const body = await publicList(guest, list.shareCode);
    expect(body.items.map((i) => [i.name, i.groups.map((g) => `${g.guest_name} (${g.quantity})`)])).toEqual([
      ['Copos', ['Maria (1)']],
      ['Pratos', ['maria (2)']],
    ]);
  });

  it.each([
    ['com 2 caracteres', 'Lu', 'Lu'],
    ['com 80 caracteres', 'a'.repeat(80), 'a'.repeat(80)],
    // Contados em caracteres (code points), como char_length no banco, e não em unidades UTF-16
    ['com 80 emojis', '😀'.repeat(80), '😀'.repeat(80)],
    ['com espaços nas pontas e repetidos', '  Ana   Clara  ', 'Ana Clara'],
  ])('aceita Guest name %s', async (_case, guestName, shown) => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 2 });

    expect((await claim(guest, list.shareCode, copos.id, { guestName, quantity: 1 })).status).toBe(201);
    expect((await publicItem(guest, list.shareCode, copos.id)).groups[0]!.guest_name).toBe(shown);
  });

  it.each([
    ['sem Guest name', { quantity: 1 }, NAME_ERROR],
    ['Guest name em branco', { guestName: '   ', quantity: 1 }, NAME_ERROR],
    ['Guest name com 1 caractere', { guestName: ' A ', quantity: 1 }, NAME_ERROR],
    ['Guest name com 81 caracteres', { guestName: 'a'.repeat(81), quantity: 1 }, NAME_ERROR],
    ['Guest name com 1 emoji', { guestName: '😀', quantity: 1 }, NAME_ERROR],
    ['Guest name com 81 emojis', { guestName: '😀'.repeat(81), quantity: 1 }, NAME_ERROR],
    ['Guest name que não é texto', { guestName: 42, quantity: 1 }, NAME_ERROR],
    ['sem quantidade', { guestName: 'Maria' }, QUANTITY_ERROR],
    ['quantidade zero', { guestName: 'Maria', quantity: 0 }, QUANTITY_ERROR],
    ['quantidade negativa', { guestName: 'Maria', quantity: -1 }, QUANTITY_ERROR],
    ['quantidade fracionada', { guestName: 'Maria', quantity: 1.5 }, QUANTITY_ERROR],
    ['quantidade em texto', { guestName: 'Maria', quantity: '1' }, QUANTITY_ERROR],
    ['corpo que não é objeto', ['Maria', 1], 'Envie os dados como um objeto JSON.'],
  ])('recusa %s com 400 e nada é gravado', async (_case, body, message) => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 2 });

    const res = await claim(guest, list.shareCode, copos.id, body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: message });
    expect((await publicItem(guest, list.shareCode, copos.id)).quantity_claimed).toBe(0);
  });

  it.each([
    ['inexistente', 'abcdefghij012345'],
    ['fora do formato', 'ABC'],
  ])('Share code %s responde 404 com a mensagem para o Guest', async (_case, code) => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 2 });

    const res = await claim(guest, code, copos.id, { guestName: 'Maria', quantity: 1 });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: LIST_GONE });
  });

  it('Item inexistente, apagado ou de outra List responde 404', async () => {
    const { host, list, guest } = await setup();
    const other = (await host.post('/api/lists').set(ORIGIN).send({ title: 'Outra' })).body as CreatedList;
    const vassoura = await createItem(host, other.id, { name: 'Vassoura', needed: 1 });
    const apagado = await createItem(host, list.id, { name: 'Apagado', needed: 1 });
    await host.delete(`/api/items/${apagado.id}`).set(ORIGIN);

    for (const itemId of ['nao-existe', '00000000-0000-4000-8000-000000000000', apagado.id, vassoura.id]) {
      const res = await claim(guest, list.shareCode, itemId, { guestName: 'Maria', quantity: 1 });
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Item não encontrado.' });
    }
    expect((await publicItem(guest, other.shareCode, vassoura.id)).quantity_claimed).toBe(0);
  });

  it('sem o Origin do app responde 403', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 2 });

    const res = await guest
      .post(`/api/public/lists/${list.shareCode}/items/${copos.id}/claims`)
      .send({ guestName: 'Maria', quantity: 1 });
    expect(res.status).toBe(403);
    expect((await publicItem(guest, list.shareCode, copos.id)).quantity_claimed).toBe(0);
  });

  it('está documentada no Swagger', () => {
    const path = openApiDocument.paths['/api/public/lists/{shareCode}/items/{itemId}/claims'];
    expect(path?.post?.responses).toHaveProperty('201');
    expect(path?.post?.responses).toHaveProperty('409');
  });
});

describe('proteção dos Claims (regra 11)', () => {
  // Item "Copos" com Needed 5 e 3 unidades escolhidas
  async function itemWithClaims() {
    const ctx = await setup();
    const copos = await createItem(ctx.host, ctx.list.id, { name: 'Copos', needed: 5, description: 'De vidro' });
    await claim(ctx.guest, ctx.list.shareCode, copos.id, { guestName: 'Maria', quantity: 2 });
    await claim(ctx.guest, ctx.list.shareCode, copos.id, { guestName: 'João', quantity: 1 });
    return { ...ctx, copos };
  }

  it('baixar o Needed abaixo do Claimed responde 409 e o Item continua igual', async () => {
    const { host, guest, list, copos } = await itemWithClaims();

    const res = await host.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ needed: 2 });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: protectedClaims(3) });
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({ quantity_needed: 5, quantity_claimed: 3 });
  });

  it('nada muda quando o PATCH com Needed baixo demais também renomeia', async () => {
    const { host, guest, list, copos } = await itemWithClaims();

    const res = await host.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ name: 'Taças', needed: 1 });
    expect(res.status).toBe(409);
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({ name: 'Copos', quantity_needed: 5 });
  });

  it('baixar o Needed até o Claimed é permitido e deixa o Item Complete', async () => {
    const { host, guest, list, copos } = await itemWithClaims();

    const res = await host.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ needed: 3 });
    expect(res.status).toBe(200);
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({ quantity_needed: 3, quantity_remaining: 0 });
  });

  it('subir o Needed é livre', async () => {
    const { host, guest, list, copos } = await itemWithClaims();

    expect((await host.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ needed: 9 })).status).toBe(200);
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({ quantity_needed: 9, quantity_remaining: 6 });
  });

  it('renomear e editar a descrição continuam livres', async () => {
    const { host, guest, list, copos } = await itemWithClaims();

    const res = await host.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ name: 'Taças', description: 'De cristal' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Taças', description: 'De cristal', needed: 5 });
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({ name: 'Taças', quantity_claimed: 3 });
  });

  it('apagar Item com Claims responde 409 e o Item continua lá', async () => {
    const { host, guest, list, copos } = await itemWithClaims();

    const res = await host.delete(`/api/items/${copos.id}`).set(ORIGIN);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: protectedClaims(3) });
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({ quantity_claimed: 3 });
  });

  it('apagar Item sem Claims continua permitido', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 2 });

    expect((await host.delete(`/api/items/${copos.id}`).set(ORIGIN)).status).toBe(204);
    expect((await publicList(guest, list.shareCode)).items).toEqual([]);
  });

  it('apagar a List leva junto os Items com Claims', async () => {
    const { store, host, list, copos } = await itemWithClaims();

    const res = await host.delete(`/api/lists/${list.id}`).set(ORIGIN).send({ confirmTitle: 'Chá da Ana' });
    expect(res.status).toBe(204);
    expect(await store.findItem(copos.id)).toBeNull();
    expect(await store.itemStatusesOfList(list.id)).toEqual([]);
  });
});

describe('GET /api/lists conta os Items Complete', () => {
  it('completeItemCount é o X de "X de Y Items completos"', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 2 });
    const pratos = await createItem(host, list.id, { name: 'Pratos', needed: 3 });
    const panela = await createItem(host, list.id, { name: 'Panela', needed: 1 });
    const other = (await host.post('/api/lists').set(ORIGIN).send({ title: 'Outra' })).body as CreatedList;
    await createItem(host, other.id, { name: 'Vassoura', needed: 1 });

    await claim(guest, list.shareCode, copos.id, { guestName: 'Maria', quantity: 2 });
    await claim(guest, list.shareCode, pratos.id, { guestName: 'João', quantity: 2 });
    await claim(guest, list.shareCode, panela.id, { guestName: 'Bia', quantity: 1 });

    const res = await host.get('/api/lists');
    expect(res.status).toBe(200);
    expect(res.body.map((l: { title: string; itemCount: number; completeItemCount: number }) => [l.title, l.itemCount, l.completeItemCount])).toEqual([
      ['Outra', 1, 0],
      ['Chá da Ana', 3, 2],
    ]);
  });

  it('guestCount conta os Guests distintos da List pelo Guest name', async () => {
    const { host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 5 });
    const pratos = await createItem(host, list.id, { name: 'Pratos', needed: 5 });
    const other = (await host.post('/api/lists').set(ORIGIN).send({ title: 'Outra' })).body as CreatedList;

    await claim(guest, list.shareCode, copos.id, { guestName: 'José', quantity: 1 });
    // Mesmo Guest name (maiúsculas, acento e espaços) em outro Item conta uma vez só
    await claim(guest, list.shareCode, pratos.id, { guestName: '  jose ', quantity: 1 });
    await claim(guest, list.shareCode, pratos.id, { guestName: 'Maria', quantity: 2 });

    const res = await host.get('/api/lists');
    expect(res.body.map((l: { id: string; guestCount: number }) => [l.id, l.guestCount])).toEqual([
      [other.id, 0],
      [list.id, 2],
    ]);
  });
});
