import type { PublicList } from '@potluck/shared';
import { createHash } from 'node:crypto';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { describe, expect, it } from 'vitest';
import { openApiDocument } from '../src/openapi.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { ReduceClaim, Store } from '../src/store/store.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

const NOT_YOURS = 'Você não pode alterar esta escolha.';
const CLAIM_NOT_FOUND = 'Escolha não encontrada.';

interface CreatedList {
  id: string;
  shareCode: string;
}

interface CreatedClaim {
  claimId: string;
  cancelToken: string;
}

type Guest = ReturnType<typeof request>;

// App com um Host logado (Ana), uma List dela e o Item "Copos" (Needed 10). O Guest chama sem sessão nenhuma.
async function setup(store: Store = createMemoryStore()) {
  const app = buildTestApp({}, store);
  const host = request.agent(app);
  await signInAsHost(host, { sub: 'google-ana', email: 'ana@example.com', name: 'Ana' });
  const listRes = await host.post('/api/lists').set(ORIGIN).send({ title: 'Chá da Ana' });
  expect(listRes.status).toBe(201);
  const list = listRes.body as CreatedList;
  const copos = await createItem(host, list.id, { name: 'Copos', needed: 10 });
  return { app, store, host, list, copos, guest: request(app) };
}

async function createItem(host: TestAgent, listId: string, body: Record<string, unknown>): Promise<{ id: string }> {
  const res = await host.post(`/api/lists/${listId}/items`).set(ORIGIN).send(body);
  expect(res.status).toBe(201);
  return res.body;
}

async function claim(guest: Guest, shareCode: string, itemId: string, guestName: string, quantity: number) {
  const res = await guest
    .post(`/api/public/lists/${shareCode}/items/${itemId}/claims`)
    .set(ORIGIN)
    .send({ guestName, quantity });
  expect(res.status).toBe(201);
  return res.body as CreatedClaim;
}

// Reduction do Guest; `body` undefined = sem corpo
function guestReduce(guest: Guest, claimId: string, body?: unknown) {
  const req = guest.post(`/api/public/claims/${claimId}/reduce`).set(ORIGIN);
  return body === undefined ? req : req.send(body as object);
}

function hostReduce(host: TestAgent, claimId: string) {
  return host.post(`/api/claims/${claimId}/reduce`).set(ORIGIN);
}

async function publicItem(guest: Guest, shareCode: string, itemId: string) {
  const res = await guest.get(`/api/public/lists/${shareCode}`);
  expect(res.status).toBe(200);
  const item = (res.body as PublicList).items.find((i) => i.id === itemId);
  expect(item).toBeDefined();
  return item!;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

describe('POST /api/public/claims/:claimId/reduce', () => {
  it('com o cancelToken, tira 1 unidade do Claim', async () => {
    const { list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 3);

    const res = await guestReduce(guest, maria.claimId, { cancelToken: maria.cancelToken });
    expect(res.status).toBe(204);

    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({
      quantity_claimed: 2,
      quantity_remaining: 8,
      groups: [{ guest_name: 'Maria', quantity: 2, claims: [{ id: maria.claimId, quantity: 2 }] }],
    });
  });

  it('na última unidade é Cancellation: o Claim é apagado', async () => {
    const { list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);

    expect((await guestReduce(guest, maria.claimId, { cancelToken: maria.cancelToken })).status).toBe(204);
    expect((await guestReduce(guest, maria.claimId, { cancelToken: maria.cancelToken })).status).toBe(204);

    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({
      quantity_claimed: 0,
      quantity_remaining: 10,
      groups: [],
    });

    // Apagado, o Claim não existe mais
    const again = await guestReduce(guest, maria.claimId, { cancelToken: maria.cancelToken });
    expect(again.status).toBe(404);
    expect(again.body).toEqual({ error: CLAIM_NOT_FOUND });
  });

  it('só mexe no Claim do token, mesmo com outro Claim no mesmo chip', async () => {
    const { list, copos, guest } = await setup();
    // Maria fez 1 no celular e 1 no notebook: "Maria (2)", mas cada aparelho só reduz o seu
    const celular = await claim(guest, list.shareCode, copos.id, 'Maria', 1);
    const notebook = await claim(guest, list.shareCode, copos.id, 'maria', 1);

    expect((await guestReduce(guest, celular.claimId, { cancelToken: celular.cancelToken })).status).toBe(204);

    expect((await publicItem(guest, list.shareCode, copos.id)).groups).toEqual([
      { guest_name: 'maria', guest_name_key: 'maria', quantity: 1, claims: [{ id: notebook.claimId, quantity: 1 }] },
    ]);
  });

  it('a Cancellation libera o Item Complete e permite apagá-lo', async () => {
    const { host, list, guest } = await setup();
    const panela = await createItem(host, list.id, { name: 'Panela', needed: 1 });
    const maria = await claim(guest, list.shareCode, panela.id, 'Maria', 1);
    expect((await host.delete(`/api/items/${panela.id}`).set(ORIGIN)).status).toBe(409);

    expect((await guestReduce(guest, maria.claimId, { cancelToken: maria.cancelToken })).status).toBe(204);

    expect(await publicItem(guest, list.shareCode, panela.id)).toMatchObject({ quantity_remaining: 1 });
    expect((await host.delete(`/api/items/${panela.id}`).set(ORIGIN)).status).toBe(204);
  });

  it('só o hash SHA-256 do token chega ao Store, como Reduction de Guest', async () => {
    const memory = createMemoryStore();
    const received: ReduceClaim[] = [];
    const store: Store = {
      ...memory,
      async reduceClaim(input) {
        received.push(input);
        return memory.reduceClaim(input);
      },
    };
    const { list, copos, guest } = await setup(store);
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);

    expect((await guestReduce(guest, maria.claimId, { cancelToken: maria.cancelToken })).status).toBe(204);
    expect(received).toEqual([{ claimId: maria.claimId, cancelTokenHash: sha256(maria.cancelToken), asHost: false }]);
  });

  it.each([
    ['sem corpo', undefined],
    ['sem cancelToken', {}],
    ['com cancelToken null', { cancelToken: null }],
    ['com cancelToken vazio', { cancelToken: '' }],
    ['com cancelToken que não é texto', { cancelToken: 42 }],
    ['com cancelToken errado', { cancelToken: 'x'.repeat(43) }],
    ['com o hash do token no lugar do token', 'HASH'],
    ['com o token de outro Claim', 'OTHER'],
  ])('%s responde 403 com "Você não pode alterar esta escolha." e nada muda', async (_case, body) => {
    const { list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);
    const joao = await claim(guest, list.shareCode, copos.id, 'João', 1);
    const sent =
      body === 'HASH' ? { cancelToken: sha256(maria.cancelToken) } : body === 'OTHER' ? { cancelToken: joao.cancelToken } : body;

    const res = await guestReduce(guest, maria.claimId, sent);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: NOT_YOURS });
    expect((await publicItem(guest, list.shareCode, copos.id)).groups.map((g) => [g.guest_name, g.quantity])).toEqual([
      ['Maria', 2],
      ['João', 1],
    ]);
  });

  it('corpo que não é objeto responde 400', async () => {
    const { list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);

    const res = await guestReduce(guest, maria.claimId, [maria.cancelToken]);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Envie os dados como um objeto JSON.' });
    expect((await publicItem(guest, list.shareCode, copos.id)).quantity_claimed).toBe(2);
  });

  it.each([
    ['inexistente', '00000000-0000-4000-8000-000000000000'],
    ['fora do formato', 'nao-existe'],
  ])('Claim %s responde 404', async (_case, claimId) => {
    const { guest } = await setup();

    const res = await guestReduce(guest, claimId, { cancelToken: 'x'.repeat(43) });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: CLAIM_NOT_FOUND });
  });

  it('sem o Origin do app responde 403 e nada muda', async () => {
    const { list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);

    const res = await guest.post(`/api/public/claims/${maria.claimId}/reduce`).send({ cancelToken: maria.cancelToken });
    expect(res.status).toBe(403);
    expect((await publicItem(guest, list.shareCode, copos.id)).quantity_claimed).toBe(2);
  });

  it('está documentada no Swagger', () => {
    const path = openApiDocument.paths['/api/public/claims/{claimId}/reduce'];
    expect(path?.post?.responses).toHaveProperty('204');
    expect(path?.post?.responses).toHaveProperty('403');
    expect(path?.post?.responses).toHaveProperty('404');
    expect(path?.post?.responses).toHaveProperty('409');
  });
});

describe('POST /api/claims/:id/reduce (Host)', () => {
  it('o Host reduz sem token, e na última unidade apaga o Claim', async () => {
    const { host, list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);

    expect((await hostReduce(host, maria.claimId)).status).toBe(204);
    expect((await publicItem(guest, list.shareCode, copos.id)).groups).toEqual([
      { guest_name: 'Maria', guest_name_key: 'maria', quantity: 1, claims: [{ id: maria.claimId, quantity: 1 }] },
    ]);

    expect((await hostReduce(host, maria.claimId)).status).toBe(204);
    expect(await publicItem(guest, list.shareCode, copos.id)).toMatchObject({ quantity_claimed: 0, groups: [] });

    const again = await hostReduce(host, maria.claimId);
    expect(again.status).toBe(404);
    expect(again.body).toEqual({ error: CLAIM_NOT_FOUND });
  });

  it('chega ao Store como Reduction de Host, sem token', async () => {
    const memory = createMemoryStore();
    const received: ReduceClaim[] = [];
    const store: Store = {
      ...memory,
      async reduceClaim(input) {
        received.push(input);
        return memory.reduceClaim(input);
      },
    };
    const { host, list, copos, guest } = await setup(store);
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 1);

    expect((await hostReduce(host, maria.claimId)).status).toBe(204);
    expect(received).toEqual([{ claimId: maria.claimId, cancelTokenHash: null, asHost: true }]);
  });

  it('Claim de List de outro Host responde 404 como não encontrado, e nada muda', async () => {
    const { app, list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);
    const beto = request.agent(app);
    await signInAsHost(beto, { sub: 'google-beto', email: 'beto@example.com', name: 'Beto' });

    const res = await hostReduce(beto, maria.claimId);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: CLAIM_NOT_FOUND });
    expect((await publicItem(guest, list.shareCode, copos.id)).quantity_claimed).toBe(2);
  });

  it.each([
    ['inexistente', '00000000-0000-4000-8000-000000000000'],
    ['fora do formato', 'nao-existe'],
  ])('Claim %s responde 404', async (_case, claimId) => {
    const { host } = await setup();

    const res = await hostReduce(host, claimId);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: CLAIM_NOT_FOUND });
  });

  it('sem sessão responde 401 e nada muda', async () => {
    const { list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);

    const res = await guest.post(`/api/claims/${maria.claimId}/reduce`).set(ORIGIN);
    expect(res.status).toBe(401);
    expect((await publicItem(guest, list.shareCode, copos.id)).quantity_claimed).toBe(2);
  });

  it('sem o Origin do app responde 403 e nada muda', async () => {
    const { host, list, copos, guest } = await setup();
    const maria = await claim(guest, list.shareCode, copos.id, 'Maria', 2);

    expect((await host.post(`/api/claims/${maria.claimId}/reduce`)).status).toBe(403);
    expect((await publicItem(guest, list.shareCode, copos.id)).quantity_claimed).toBe(2);
  });

  it('está documentada no Swagger', () => {
    const path = openApiDocument.paths['/api/claims/{id}/reduce'];
    expect(path?.post?.responses).toHaveProperty('204');
    expect(path?.post?.responses).toHaveProperty('401');
    expect(path?.post?.responses).toHaveProperty('404');
  });
});
