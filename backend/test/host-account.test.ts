import sharp from 'sharp';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { describe, expect, it } from 'vitest';
import { createMemoryImageStorage } from '../src/images/memory.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { Store } from '../src/store/store.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

interface CreatedList {
  id: string;
  title: string;
  shareCode: string;
}

// App com Store e armazenamento de imagens à mão e dois Hosts logados: Ana (que exclui a conta) e Bia
async function setup(store: Store = createMemoryStore(), images = createMemoryImageStorage()) {
  const app = buildTestApp({}, store, images);
  const ana = request.agent(app);
  await signInAsHost(ana, { sub: 'google-ana' });
  const bia = request.agent(app);
  await signInAsHost(bia, { sub: 'google-bia' });
  return { app, store, images, ana, bia };
}

async function createList(agent: TestAgent, title: string): Promise<CreatedList> {
  const res = await agent.post('/api/lists').set(ORIGIN).send({ title });
  expect(res.status).toBe(201);
  return res.body;
}

async function createItem(agent: TestAgent, listId: string, name = 'Jogo de copos'): Promise<{ id: string }> {
  const res = await agent.post(`/api/lists/${listId}/items`).set(ORIGIN).send({ name, needed: 2 });
  expect(res.status).toBe(201);
  return res.body;
}

async function smallPng() {
  return sharp({ create: { width: 40, height: 30, channels: 3, background: '#4a9' } }).png().toBuffer();
}

async function putCover(agent: TestAgent, listId: string) {
  const res = await agent
    .put(`/api/lists/${listId}/cover`)
    .set(ORIGIN)
    .attach('image', await smallPng(), { filename: 'capa.png', contentType: 'image/png' });
  expect(res.status).toBe(200);
}

async function putItemImage(agent: TestAgent, itemId: string) {
  const res = await agent
    .put(`/api/items/${itemId}/image`)
    .set(ORIGIN)
    .attach('image', await smallPng(), { filename: 'item.png', contentType: 'image/png' });
  expect(res.status).toBe(200);
}

// Exclui a conta confirmando com o e-mail do próprio Host
async function deleteAccount(agent: TestAgent) {
  const { email } = (await agent.get('/api/me')).body as { email: string };
  return agent.delete('/api/me').set(ORIGIN).send({ confirmEmail: email });
}

describe('excluir a conta do Host', () => {
  it('apaga o Host com as Lists e os Items dele, e mantém os dos outros Hosts', async () => {
    const { store, ana, bia } = await setup();
    const anaId = (await ana.get('/api/me')).body.id as string;
    const first = await createList(ana, 'Chá da Ana');
    const second = await createList(ana, 'Churrasco da Ana');
    const item = await createItem(ana, first.id);
    const biaList = await createList(bia, 'Chá da Bia');
    const biaItem = await createItem(bia, biaList.id);

    const res = await deleteAccount(ana);

    expect(res.status).toBe(204);
    expect(await store.findHost(anaId)).toBeNull();
    expect(await store.findList(first.id)).toBeNull();
    expect(await store.findList(second.id)).toBeNull();
    expect(await store.findItem(item.id)).toBeNull();
    expect(await store.listsOfHost(anaId)).toEqual([]);
    // A Bia não perde nada
    expect((await bia.get('/api/me')).status).toBe(200);
    expect((await bia.get(`/api/lists/${biaList.id}`)).status).toBe(200);
    expect(await store.findItem(biaItem.id)).not.toBeNull();
  });

  it('apaga também as Lists com Claims, e os Claims nas Lists dos outros Hosts continuam', async () => {
    const { app, store, ana, bia } = await setup();
    const list = await createList(ana, 'Chá da Ana');
    const item = await createItem(ana, list.id);
    const biaList = await createList(bia, 'Chá da Bia');
    const biaItem = await createItem(bia, biaList.id);
    const guest = request(app);
    for (const [shareCode, itemId] of [
      [list.shareCode, item.id],
      [biaList.shareCode, biaItem.id],
    ]) {
      const res = await guest
        .post(`/api/public/lists/${shareCode}/items/${itemId}/claims`)
        .set(ORIGIN)
        .send({ guestName: 'Maria', quantity: 1 });
      expect(res.status).toBe(201);
    }

    // Os Claims não travam a exclusão: saem em cascata com as Lists
    expect((await deleteAccount(ana)).status).toBe(204);
    expect(await store.findList(list.id)).toBeNull();
    expect(await store.findItem(item.id)).toBeNull();
    const [biaStatus] = await store.itemStatusesOfList(biaList.id);
    expect(biaStatus).toMatchObject({ claimed: 1, remaining: 1 });
  });

  it('apaga as imagens (capas e imagens dos Items) de todas as Lists do Host, e só as dele', async () => {
    const { images, ana, bia } = await setup();
    const first = await createList(ana, 'Chá da Ana');
    const second = await createList(ana, 'Churrasco da Ana');
    const item = await createItem(ana, first.id);
    await putCover(ana, first.id);
    await putCover(ana, second.id);
    await putItemImage(ana, item.id);
    const biaList = await createList(bia, 'Chá da Bia');
    await putCover(bia, biaList.id);
    const biaPaths = images.paths().filter((p) => p.startsWith(`lists/${biaList.id}/`));
    expect(biaPaths).toHaveLength(1);
    expect(images.paths()).toHaveLength(4);

    expect((await deleteAccount(ana)).status).toBe(204);
    expect(images.paths()).toEqual(biaPaths);
  });

  it('apaga as imagens antes de apagar o Host e as Lists', async () => {
    const store = createMemoryStore();
    const images = createMemoryImageStorage();
    // Registra, para cada prefixo removido, se a List ainda existia naquele momento
    const listExistedWhenRemoving: boolean[] = [];
    const removePrefix = images.removePrefix.bind(images);
    images.removePrefix = async (prefix) => {
      const listId = prefix.split('/')[1]!;
      listExistedWhenRemoving.push((await store.findList(listId)) !== null);
      await removePrefix(prefix);
    };
    const { ana } = await setup(store, images);
    await createList(ana, 'Chá da Ana');
    await createList(ana, 'Churrasco da Ana');

    expect((await deleteAccount(ana)).status).toBe(204);
    expect(listExistedWhenRemoving).toEqual([true, true]);
  });

  it('se a remoção das imagens falha, nada é apagado e a sessão continua', async () => {
    const store = createMemoryStore();
    const images = createMemoryImageStorage();
    images.removePrefix = async () => {
      throw new Error('Storage fora do ar');
    };
    const { ana } = await setup(store, images);
    const list = await createList(ana, 'Chá da Ana');

    expect((await deleteAccount(ana)).status).toBe(500);
    expect((await ana.get('/api/me')).status).toBe(200);
    expect(await store.findList(list.id)).not.toBeNull();
  });

  it('Host sem Lists também consegue excluir a conta', async () => {
    const { ana } = await setup();
    expect((await deleteAccount(ana)).status).toBe(204);
    expect((await ana.get('/api/me')).status).toBe(401);
  });
});

describe('sessão depois de excluir a conta', () => {
  it('a sessão é encerrada e /api/me passa a responder 401', async () => {
    const { ana } = await setup();
    await createList(ana, 'Chá da Ana');

    const res = await deleteAccount(ana);

    expect(res.status).toBe(204);
    // O cookie de sessão é limpo na própria resposta
    const sid = (res.get('Set-Cookie') ?? []).find((c) => c.startsWith('sid='));
    expect(sid).toBeDefined();
    expect(new Date(/expires=([^;]+)/i.exec(sid!)![1]!).getTime()).toBeLessThan(Date.now());
    expect((await ana.get('/api/me')).status).toBe(401);
    expect((await ana.get('/api/lists')).status).toBe(401);
  });

  it('o cookie antigo, reenviado, não vale mais', async () => {
    const { app } = await setup();
    const login = await signInAsHost(request.agent(app), { sub: 'google-cris' });
    const cookies = (login.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]!);

    const res = await request(app).delete('/api/me').set(ORIGIN).set('Cookie', cookies).send({ confirmEmail: 'google-cris@example.com' });
    expect(res.status).toBe(204);
    expect((await request(app).get('/api/me').set('Cookie', cookies)).status).toBe(401);
  });

  it('entrar de novo com a mesma conta Google cria um Host novo, sem as Lists antigas', async () => {
    const { app, ana } = await setup();
    const oldId = (await ana.get('/api/me')).body.id as string;
    await createList(ana, 'Chá da Ana');
    await deleteAccount(ana);

    const again = request.agent(app);
    await signInAsHost(again, { sub: 'google-ana' });

    expect((await again.get('/api/me')).body.id).not.toBe(oldId);
    expect((await again.get('/api/lists')).body).toEqual([]);
  });
});

describe('Share links depois de excluir a conta', () => {
  it('os Share links das Lists apagadas passam a responder 404', async () => {
    const { app, ana, bia } = await setup();
    const first = await createList(ana, 'Chá da Ana');
    const second = await createList(ana, 'Churrasco da Ana');
    const biaList = await createList(bia, 'Chá da Bia');
    const guest = request(app);
    expect((await guest.get(`/api/public/lists/${first.shareCode}`)).status).toBe(200);

    await deleteAccount(ana);

    for (const list of [first, second]) {
      const res = await guest.get(`/api/public/lists/${list.shareCode}`);
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.');
    }
    expect((await guest.get(`/api/public/lists/${biaList.shareCode}`)).status).toBe(200);
  });
});

describe('proteções de DELETE /api/me', () => {
  it('sem sessão responde 401', async () => {
    const res = await request(buildTestApp()).delete('/api/me').set(ORIGIN);
    expect(res.status).toBe(401);
    expect(res.body.error).toBeTruthy();
  });

  it.each([
    ['sem confirmEmail', {}, 'Digite o seu e-mail para confirmar.'],
    ['com e-mail de outra conta', { confirmEmail: 'outra@example.com' }, 'O e-mail digitado não confere com o da sua conta.'],
    ['com corpo que não é objeto', [], 'Envie os dados como um objeto JSON.'],
  ])('%s responde 400 e não apaga nada', async (_case, body, error) => {
    const { ana } = await setup();
    const list = await createList(ana, 'Chá da Ana');

    const res = await ana.delete('/api/me').set(ORIGIN).send(body);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
    expect((await ana.get('/api/me')).status).toBe(200);
    expect((await ana.get(`/api/lists/${list.id}`)).status).toBe(200);
  });

  it('aceita o e-mail com maiúsculas e espaços em volta', async () => {
    const { ana } = await setup();
    const { email } = (await ana.get('/api/me')).body as { email: string };

    const res = await ana.delete('/api/me').set(ORIGIN).send({ confirmEmail: `  ${email.toUpperCase()} ` });

    expect(res.status).toBe(204);
  });

  it('recusa pedido vindo de outra origem e não apaga nada', async () => {
    const { ana } = await setup();
    const list = await createList(ana, 'Chá da Ana');

    const res = await ana.delete('/api/me').set({ Origin: 'https://evil.test' });

    expect(res.status).toBe(403);
    expect((await ana.get('/api/me')).status).toBe(200);
    expect((await ana.get(`/api/lists/${list.id}`)).status).toBe(200);
  });
});
