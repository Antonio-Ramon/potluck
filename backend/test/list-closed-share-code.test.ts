import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { describe, expect, it } from 'vitest';
import { openApiDocument } from '../src/openapi.js';
import { ShareCodeTakenError } from '../src/share-code.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { Store } from '../src/store/store.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

const LIST_CLOSED = 'Esta lista foi encerrada.';
const LIST_GONE = 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.';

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
async function setup() {
  const app = buildTestApp();
  const host = request.agent(app);
  await signInAsHost(host, { sub: 'google-ana', email: 'ana@example.com', name: 'Ana' });
  const listRes = await host.post('/api/lists').set(ORIGIN).send({ title: 'Chá da Ana' });
  expect(listRes.status).toBe(201);
  const list = listRes.body as CreatedList;
  const itemRes = await host.post(`/api/lists/${list.id}/items`).set(ORIGIN).send({ name: 'Copos', needed: 10 });
  expect(itemRes.status).toBe(201);
  return { app, host, list, copos: itemRes.body as { id: string }, guest: request(app) };
}

// Outro Host (Bia), com sessão própria no mesmo app
async function otherHost(app: ReturnType<typeof buildTestApp>) {
  const agent = request.agent(app);
  await signInAsHost(agent, { sub: 'google-bia', email: 'bia@example.com', name: 'Bia' });
  return agent;
}

function claim(guest: Guest, shareCode: string, itemId: string, guestName: string, quantity: number) {
  return guest.post(`/api/public/lists/${shareCode}/items/${itemId}/claims`).set(ORIGIN).send({ guestName, quantity });
}

async function claimOk(guest: Guest, shareCode: string, itemId: string, guestName: string, quantity: number) {
  const res = await claim(guest, shareCode, itemId, guestName, quantity);
  expect(res.status).toBe(201);
  return res.body as CreatedClaim;
}

function close(host: TestAgent, listId: string) {
  return host.post(`/api/lists/${listId}/close`).set(ORIGIN);
}

function reopen(host: TestAgent, listId: string) {
  return host.post(`/api/lists/${listId}/reopen`).set(ORIGIN);
}

describe('POST /api/lists/:id/close e /reopen', () => {
  it('encerra a List: a resposta e a visão pública mostram closed = true', async () => {
    const { host, list, guest } = await setup();

    const res = await close(host, list.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: list.id, closed: true });

    const pub = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(pub.status).toBe(200);
    expect(pub.body.closed).toBe(true);

    const detail = await host.get(`/api/lists/${list.id}`);
    expect(detail.body.closed).toBe(true);
  });

  it('reabre a List: volta a closed = false', async () => {
    const { host, list, guest } = await setup();
    await close(host, list.id);

    const res = await reopen(host, list.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: list.id, closed: false });

    const pub = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(pub.body.closed).toBe(false);
  });

  it('encerrar duas vezes e reabrir uma List aberta não dá erro', async () => {
    const { host, list } = await setup();
    expect((await close(host, list.id)).status).toBe(200);
    const again = await close(host, list.id);
    expect(again.status).toBe(200);
    expect(again.body.closed).toBe(true);

    expect((await reopen(host, list.id)).status).toBe(200);
    const reopenedAgain = await reopen(host, list.id);
    expect(reopenedAgain.status).toBe(200);
    expect(reopenedAgain.body.closed).toBe(false);
  });

  it.each([
    ['close', close],
    ['reopen', reopen],
  ])('%s: List de outro Host ou inexistente responde 404', async (_route, action) => {
    const { app, list } = await setup();
    const bia = await otherHost(app);

    const res = await action(bia, list.id);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Lista não encontrada.' });

    expect((await action(bia, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await action(bia, 'nao-e-uuid')).status).toBe(404);
  });

  it('List de outro Host continua aberta depois da tentativa', async () => {
    const { app, list, guest } = await setup();
    const bia = await otherHost(app);
    await close(bia, list.id);
    expect((await guest.get(`/api/public/lists/${list.shareCode}`)).body.closed).toBe(false);
  });

  it.each(['close', 'reopen'])('%s: sem sessão responde 401 e sem Origin responde 403', async (route) => {
    const { app, host, list } = await setup();
    expect((await request(app).post(`/api/lists/${list.id}/${route}`).set(ORIGIN)).status).toBe(401);
    expect((await host.post(`/api/lists/${list.id}/${route}`)).status).toBe(403);
  });
});

describe('List Closed para o Guest', () => {
  it('Claim responde 409 "Esta lista foi encerrada." e não grava nada', async () => {
    const { host, list, copos, guest } = await setup();
    await close(host, list.id);

    const res = await claim(guest, list.shareCode, copos.id, 'Maria', 1);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: LIST_CLOSED });

    const pub = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(pub.body.items[0]).toMatchObject({ quantity_claimed: 0, groups: [] });
  });

  it('Reduction (e Cancellation) do Guest responde 409 "Esta lista foi encerrada."', async () => {
    const { host, list, copos, guest } = await setup();
    const maria = await claimOk(guest, list.shareCode, copos.id, 'Maria', 1);
    await close(host, list.id);

    const res = await guest.post(`/api/public/claims/${maria.claimId}/reduce`).set(ORIGIN).send({ cancelToken: maria.cancelToken });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: LIST_CLOSED });

    const pub = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(pub.body.items[0].quantity_claimed).toBe(1);
  });

  it('depois de reabrir, Claim e Reduction voltam a funcionar', async () => {
    const { host, list, copos, guest } = await setup();
    const maria = await claimOk(guest, list.shareCode, copos.id, 'Maria', 2);
    await close(host, list.id);
    await reopen(host, list.id);

    expect((await claim(guest, list.shareCode, copos.id, 'João', 1)).status).toBe(201);
    const reduce = await guest.post(`/api/public/claims/${maria.claimId}/reduce`).set(ORIGIN).send({ cancelToken: maria.cancelToken });
    expect(reduce.status).toBe(204);
  });
});

describe('List Closed para o Host', () => {
  it('o Host continua editando a List', async () => {
    const { host, list } = await setup();
    await close(host, list.id);

    const res = await host.patch(`/api/lists/${list.id}`).set(ORIGIN).send({ title: 'Chá da Ana e do Beto' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: 'Chá da Ana e do Beto', closed: true });
  });

  it('o Host continua criando, editando, movendo e apagando Items', async () => {
    const { host, list, copos } = await setup();
    await close(host, list.id);

    const pratos = await host.post(`/api/lists/${list.id}/items`).set(ORIGIN).send({ name: 'Pratos', needed: 6 });
    expect(pratos.status).toBe(201);

    const edited = await host.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ needed: 12, description: 'De vidro' });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ needed: 12, description: 'De vidro' });

    expect((await host.post(`/api/items/${pratos.body.id}/move`).set(ORIGIN).send({ direction: -1 })).status).toBe(204);
    expect((await host.delete(`/api/items/${pratos.body.id}`).set(ORIGIN)).status).toBe(204);
  });

  it('o Host continua reduzindo Claims, até a Cancellation', async () => {
    const { host, list, copos, guest } = await setup();
    const maria = await claimOk(guest, list.shareCode, copos.id, 'Maria', 2);
    await close(host, list.id);

    expect((await host.post(`/api/claims/${maria.claimId}/reduce`).set(ORIGIN)).status).toBe(204);
    expect((await guest.get(`/api/public/lists/${list.shareCode}`)).body.items[0].quantity_claimed).toBe(1);

    expect((await host.post(`/api/claims/${maria.claimId}/reduce`).set(ORIGIN)).status).toBe(204);
    expect((await guest.get(`/api/public/lists/${list.shareCode}`)).body.items[0].groups).toEqual([]);
  });
});

describe('POST /api/lists/:id/share-code', () => {
  it('gera um novo Share link e devolve a List com ele', async () => {
    const { host, list } = await setup();

    const res = await host.post(`/api/lists/${list.id}/share-code`).set(ORIGIN);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(list.id);
    expect(res.body.shareCode).toMatch(/^[a-z0-9]{16}$/);
    expect(res.body.shareCode).not.toBe(list.shareCode);
    expect(res.body.shareUrl).toBe(`${TEST_BASE_URL}/l/${res.body.shareCode}`);

    const detail = await host.get(`/api/lists/${list.id}`);
    expect(detail.body.shareCode).toBe(res.body.shareCode);
  });

  it('o código antigo passa a responder 404 na hora, e o novo mostra a mesma List', async () => {
    const { host, list, copos, guest } = await setup();
    await claimOk(guest, list.shareCode, copos.id, 'Maria', 1);

    const res = await host.post(`/api/lists/${list.id}/share-code`).set(ORIGIN);
    const newCode = res.body.shareCode as string;

    const old = await guest.get(`/api/public/lists/${list.shareCode}`);
    expect(old.status).toBe(404);
    expect(old.body).toEqual({ error: LIST_GONE });

    const oldClaim = await claim(guest, list.shareCode, copos.id, 'João', 1);
    expect(oldClaim.status).toBe(404);
    expect(oldClaim.body).toEqual({ error: LIST_GONE });

    const current = await guest.get(`/api/public/lists/${newCode}`);
    expect(current.status).toBe(200);
    expect(current.body).toMatchObject({ title: 'Chá da Ana' });
    // Items e Claims continuam na List
    expect(current.body.items[0]).toMatchObject({ name: 'Copos', quantity_claimed: 1 });
    expect((await claim(guest, newCode, copos.id, 'João', 1)).status).toBe(201);
  });

  it('cada troca invalida o código anterior', async () => {
    const { host, list, guest } = await setup();
    const first = (await host.post(`/api/lists/${list.id}/share-code`).set(ORIGIN)).body.shareCode as string;
    const second = (await host.post(`/api/lists/${list.id}/share-code`).set(ORIGIN)).body.shareCode as string;

    expect(second).not.toBe(first);
    expect((await guest.get(`/api/public/lists/${first}`)).status).toBe(404);
    expect((await guest.get(`/api/public/lists/${second}`)).status).toBe(200);
  });

  it('vale também com a List Closed, que continua Closed', async () => {
    const { host, list, guest } = await setup();
    await close(host, list.id);

    const res = await host.post(`/api/lists/${list.id}/share-code`).set(ORIGIN);
    expect(res.status).toBe(200);
    expect(res.body.closed).toBe(true);
    expect((await guest.get(`/api/public/lists/${res.body.shareCode}`)).body.closed).toBe(true);
  });

  it('List de outro Host ou inexistente responde 404, e o código não muda', async () => {
    const { app, list, guest } = await setup();
    const bia = await otherHost(app);

    const res = await bia.post(`/api/lists/${list.id}/share-code`).set(ORIGIN);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Lista não encontrada.' });
    expect((await bia.post('/api/lists/00000000-0000-4000-8000-000000000000/share-code').set(ORIGIN)).status).toBe(404);
    expect((await guest.get(`/api/public/lists/${list.shareCode}`)).status).toBe(200);
  });

  it('código sorteado que já pertence a outra List: sorteia outro', async () => {
    const memory = createMemoryStore();
    const app = buildTestApp({}, memory);
    const host = request.agent(app);
    await signInAsHost(host, { sub: 'google-ana' });
    const a = (await host.post('/api/lists').set(ORIGIN).send({ title: 'A' })).body as CreatedList;
    const b = (await host.post('/api/lists').set(ORIGIN).send({ title: 'B' })).body as CreatedList;
    // Pelo Store em memória, a mesma regra do `unique` do banco: o código de B não serve para A
    await expect(memory.changeShareCode(a.id, b.shareCode)).rejects.toBeInstanceOf(ShareCodeTakenError);

    // A primeira tentativa colide; a rota sorteia de novo
    let attempts = 0;
    const store: Store = {
      ...memory,
      async changeShareCode(id, shareCode) {
        attempts++;
        return memory.changeShareCode(id, attempts === 1 ? b.shareCode : shareCode);
      },
    };
    const retrying = request.agent(buildTestApp({}, store));
    await signInAsHost(retrying, { sub: 'google-ana' });
    const res = await retrying.post(`/api/lists/${a.id}/share-code`).set(ORIGIN);
    expect(res.status).toBe(200);
    expect(attempts).toBe(2);
    expect(res.body.shareCode).not.toBe(b.shareCode);
    expect((await memory.findList(b.id))?.shareCode).toBe(b.shareCode);
  });

  it('sem sessão responde 401 e sem Origin responde 403', async () => {
    const { app, host, list } = await setup();
    expect((await request(app).post(`/api/lists/${list.id}/share-code`).set(ORIGIN)).status).toBe(401);
    expect((await host.post(`/api/lists/${list.id}/share-code`)).status).toBe(403);
  });
});

describe('Swagger', () => {
  it.each(['/api/lists/{id}/close', '/api/lists/{id}/reopen', '/api/lists/{id}/share-code'])(
    'documenta POST %s com as respostas',
    (path) => {
      const responses = openApiDocument.paths[path]?.post?.responses;
      expect(responses).toHaveProperty('200');
      expect(responses).toHaveProperty('401');
      expect(responses).toHaveProperty('403');
      expect(responses).toHaveProperty('404');
    },
  );
});
