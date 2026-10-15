import type { PublicList } from '@potluck/shared';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig, type Config } from '../src/config.js';
import { openApiDocument } from '../src/openapi.js';
import { DEFAULT_REALTIME_TIMINGS, type RealtimeTimings } from '../src/realtime.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { Store } from '../src/store/store.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';
import { openStream } from './sse-client.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };

const LIST_GONE = 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.';

// Origem da Vercel liberada no CORS do /sse
const CORS_ORIGIN = 'https://potluck-front.test';

// O SSE é uma resposta que não termina: os testes sobem o app numa porta de verdade
// e leem o stream aos pedaços com fetch. As escritas continuam pelo supertest.
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  }
});

interface CreatedList {
  id: string;
  shareCode: string;
}

// App rodando numa porta, com um Host logado (Ana) e uma List dela
// Store em memória também no modo Supabase: estes testes medem o SSE e o debounce em milissegundos, e o atraso
// do Realtime os deixaria instáveis. O feed do Supabase tem os seus em realtime-supabase.test.ts.
async function setup({
  config = {},
  timings = {},
  store = createMemoryStore(),
}: { config?: Partial<Config>; timings?: Partial<RealtimeTimings>; store?: Store } = {}) {
  const server = buildTestApp({ corsOrigin: CORS_ORIGIN, ...config }, store, undefined, timings).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const host = request.agent(server);
  await signInAsHost(host, { sub: 'google-ana', email: 'ana@example.com', name: 'Ana' });
  const list = await createList(host, 'Chá da Ana');
  return { server, baseUrl, store, host, list, guest: request(server) };
}

type Agent = ReturnType<typeof request.agent>;

async function createList(host: Agent, title: string): Promise<CreatedList> {
  const res = await host.post('/api/lists').set(ORIGIN).send({ title });
  expect(res.status).toBe(201);
  return res.body;
}

async function createItem(host: Agent, listId: string, body: Record<string, unknown>): Promise<{ id: string }> {
  const res = await host.post(`/api/lists/${listId}/items`).set(ORIGIN).send(body);
  expect(res.status).toBe(201);
  return res.body;
}

async function publicList(guest: ReturnType<typeof request>, shareCode: string): Promise<PublicList> {
  const res = await guest.get(`/api/public/lists/${shareCode}`);
  expect(res.status).toBe(200);
  return res.body;
}

describe('GET /sse/lists/:shareCode', () => {
  it('responde text/event-stream e envia o estado completo ao conectar', async () => {
    const { baseUrl, host, list, guest } = await setup();
    await createItem(host, list.id, { name: 'Copos', needed: 6 });

    const stream = await openStream(baseUrl, list.shareCode);
    expect(stream.res.status).toBe(200);
    expect(stream.res.headers.get('content-type')).toMatch(/^text\/event-stream/);
    expect(stream.res.headers.get('cache-control')).toContain('no-cache');

    const state = await stream.nextState();
    expect(state).toEqual(await publicList(guest, list.shareCode));
    expect(state.items.map((i) => i.name)).toEqual(['Copos']);
    stream.close();
  });

  it('Share link inexistente ou malformado: 404 com a mensagem do Guest', async () => {
    const { baseUrl } = await setup();
    for (const code of ['abcdefghij123456', 'curto', 'COM-MAIUSCULAS-XX']) {
      const res = await fetch(`${baseUrl}/sse/lists/${code}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: LIST_GONE });
    }
  });

  it('Claim feito por outra requisição chega como novo estado', async () => {
    const { baseUrl, host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });
    const stream = await openStream(baseUrl, list.shareCode);
    expect((await stream.nextState()).items[0]!.quantity_claimed).toBe(0);

    const res = await guest
      .post(`/api/public/lists/${list.shareCode}/items/${copos.id}/claims`)
      .set(ORIGIN)
      .send({ guestName: 'Maria', quantity: 2 });
    expect(res.status).toBe(201);

    const state = await stream.nextState();
    expect(state).toEqual(await publicList(guest, list.shareCode));
    expect(state.items[0]).toMatchObject({ quantity_claimed: 2, quantity_remaining: 4 });
    expect(state.items[0]!.groups).toEqual([
      { guest_name: 'Maria', guest_name_key: 'maria', quantity: 2, claims: [{ id: res.body.claimId, quantity: 2 }] },
    ]);
    stream.close();
  });

  it('Reduction e Cancellation do Guest geram novo estado', async () => {
    const { baseUrl, host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });
    const claim = await guest
      .post(`/api/public/lists/${list.shareCode}/items/${copos.id}/claims`)
      .set(ORIGIN)
      .send({ guestName: 'Maria', quantity: 2 });
    const stream = await openStream(baseUrl, list.shareCode);
    expect((await stream.nextState()).items[0]!.quantity_claimed).toBe(2);

    const reduce = () =>
      guest.post(`/api/public/claims/${claim.body.claimId}/reduce`).set(ORIGIN).send({ cancelToken: claim.body.cancelToken });
    expect((await reduce()).status).toBe(204);
    expect((await stream.nextState()).items[0]!.quantity_claimed).toBe(1);

    expect((await reduce()).status).toBe(204);
    const state = await stream.nextState();
    expect(state.items[0]).toMatchObject({ quantity_claimed: 0, groups: [] });
    stream.close();
  });

  it('edições do Host (List, Items, Closed e Reduction) geram novo estado', async () => {
    const { baseUrl, host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });
    const stream = await openStream(baseUrl, list.shareCode);
    await stream.nextState();

    expect((await host.patch(`/api/lists/${list.id}`).set(ORIGIN).send({ title: 'Chá novo' })).status).toBe(200);
    expect((await stream.nextState()).title).toBe('Chá novo');

    expect((await host.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ needed: 8 })).status).toBe(200);
    expect((await stream.nextState()).items[0]!.quantity_needed).toBe(8);

    const pratos = await createItem(host, list.id, { name: 'Pratos', needed: 4 });
    expect((await stream.nextState()).items.map((i) => i.name)).toEqual(['Copos', 'Pratos']);

    expect((await host.post(`/api/items/${pratos.id}/move`).set(ORIGIN).send({ direction: -1 })).status).toBe(204);
    expect((await stream.nextState()).items.map((i) => i.name)).toEqual(['Pratos', 'Copos']);

    expect((await host.delete(`/api/items/${pratos.id}`).set(ORIGIN)).status).toBe(204);
    expect((await stream.nextState()).items.map((i) => i.name)).toEqual(['Copos']);

    expect((await host.post(`/api/lists/${list.id}/close`).set(ORIGIN)).status).toBe(200);
    expect((await stream.nextState()).closed).toBe(true);

    const claim = await guest
      .post(`/api/public/lists/${list.shareCode}/items/${copos.id}/claims`)
      .set(ORIGIN)
      .send({ guestName: 'Maria', quantity: 1 });
    expect(claim.status).toBe(409); // Closed: nenhuma mudança, nenhum estado novo
    expect((await host.post(`/api/lists/${list.id}/reopen`).set(ORIGIN)).status).toBe(200);
    expect((await stream.nextState()).closed).toBe(false);

    const maria = await guest
      .post(`/api/public/lists/${list.shareCode}/items/${copos.id}/claims`)
      .set(ORIGIN)
      .send({ guestName: 'Maria', quantity: 1 });
    expect((await stream.nextState()).items[0]!.quantity_claimed).toBe(1);
    expect((await host.post(`/api/claims/${maria.body.claimId}/reduce`).set(ORIGIN)).status).toBe(204);
    expect((await stream.nextState()).items[0]!.quantity_claimed).toBe(0);
    stream.close();
  });

  it('todos os streams da List recebem o novo estado; os de outra List, não', async () => {
    const { baseUrl, host, list, guest } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });
    const other = await createList(host, 'Outra lista');

    const guestStream = await openStream(baseUrl, list.shareCode);
    const hostStream = await openStream(baseUrl, list.shareCode);
    const otherStream = await openStream(baseUrl, other.shareCode);
    await Promise.all([guestStream.nextState(), hostStream.nextState(), otherStream.nextState()]);

    await guest
      .post(`/api/public/lists/${list.shareCode}/items/${copos.id}/claims`)
      .set(ORIGIN)
      .send({ guestName: 'Maria', quantity: 1 });

    expect((await guestStream.nextState()).items[0]!.quantity_claimed).toBe(1);
    expect((await hostStream.nextState()).items[0]!.quantity_claimed).toBe(1);
    await otherStream.expectNoState(400);
    for (const s of [guestStream, hostStream, otherStream]) s.close();
  });

  it('mudanças seguidas na mesma List viram um estado só (debounce por List)', async () => {
    const store = createMemoryStore();
    const { baseUrl, host, list } = await setup({ store, timings: { debounceMs: 300 } });
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });
    const stream = await openStream(baseUrl, list.shareCode);
    await stream.nextState();

    // Três Claims direto no Store, dentro da mesma janela
    for (const guestName of ['Maria', 'João', 'Rita']) {
      await store.claimItem({ listId: list.id, itemId: copos.id, guestName, quantity: 1, cancelTokenHash: 'x' });
    }

    const state = await stream.nextState();
    expect(state.items[0]!.quantity_claimed).toBe(3);
    expect(state.items[0]!.groups.map((g) => g.guest_name)).toEqual(['Maria', 'João', 'Rita']);
    await stream.expectNoState(600);
    stream.close();
  });

  it('o padrão é debounce de 200 ms e ping a cada 25 s', () => {
    expect(DEFAULT_REALTIME_TIMINGS).toEqual({ debounceMs: 200, pingMs: 25_000 });
  });

  it('envia o comentário ": ping" periodicamente', async () => {
    const { baseUrl, list } = await setup({ timings: { pingMs: 50 } });
    const stream = await openStream(baseUrl, list.shareCode);
    await stream.nextState();
    expect(await stream.next()).toEqual({ kind: 'comment', text: 'ping' });
    expect(await stream.next()).toEqual({ kind: 'comment', text: 'ping' });
    stream.close();
  });

  it('encerra os streams do Share code substituído; o código novo funciona', async () => {
    const { baseUrl, host, list, guest } = await setup();
    const stream = await openStream(baseUrl, list.shareCode);
    await stream.nextState();

    const res = await host.post(`/api/lists/${list.id}/share-code`).set(ORIGIN);
    expect(res.status).toBe(200);
    await stream.ended();

    const fresh = await openStream(baseUrl, res.body.shareCode);
    expect(await fresh.nextState()).toEqual(await publicList(guest, res.body.shareCode));
    const old = await fetch(`${baseUrl}/sse/lists/${list.shareCode}`);
    expect(old.status).toBe(404);
    fresh.close();
  });

  it('encerra os streams da List apagada', async () => {
    const { baseUrl, host, list } = await setup();
    const stream = await openStream(baseUrl, list.shareCode);
    await stream.nextState();

    expect((await host.delete(`/api/lists/${list.id}`).set(ORIGIN).send({ confirmTitle: 'Chá da Ana' })).status).toBe(204);
    await stream.ended();
  });

  it('encerra os streams das Lists do Host que excluiu a conta', async () => {
    const { baseUrl, host, list } = await setup();
    const stream = await openStream(baseUrl, list.shareCode);
    await stream.nextState();

    const { email } = (await host.get('/api/me')).body as { email: string };
    expect((await host.delete('/api/me').set(ORIGIN).send({ confirmEmail: email })).status).toBe(204);
    await stream.ended();
  });

  it('o cliente que desconecta sai da List sem quebrar os outros', async () => {
    const { baseUrl, host, list } = await setup();
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });
    const leaving = await openStream(baseUrl, list.shareCode);
    const staying = await openStream(baseUrl, list.shareCode);
    await Promise.all([leaving.nextState(), staying.nextState()]);
    leaving.close();

    expect((await host.patch(`/api/items/${copos.id}`).set(ORIGIN).send({ name: 'Taças' })).status).toBe(200);
    expect((await staying.nextState()).items[0]!.name).toBe('Taças');
    staying.close();
  });
});

// Store em memória com leituras lentas, como um banco de verdade: a leitura acontece na hora,
// mas o resultado só volta depois do atraso. Cada chamada consome o próximo atraso da fila.
function slowStore() {
  const inner = createMemoryStore();
  const delays = { findListByShareCode: [] as number[], itemStatusesOfList: [] as number[] };
  const calls = { itemStatusesOfList: 0 };
  const later = async <T,>(queue: number[], value: T): Promise<T> => {
    const ms = queue.shift() ?? 0;
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
    return value;
  };
  const store: Store = {
    ...inner,
    async findListByShareCode(shareCode) {
      return later(delays.findListByShareCode, await inner.findListByShareCode(shareCode));
    },
    async itemStatusesOfList(listId) {
      calls.itemStatusesOfList++;
      return later(delays.itemStatusesOfList, await inner.itemStatusesOfList(listId));
    },
  };
  return { store, delays, calls };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('SSE com leituras lentas do Store', () => {
  it('cliente que desiste durante a busca da List não fica preso nela', async () => {
    const { store, delays, calls } = slowStore();
    const { baseUrl, list } = await setup({ store, timings: { debounceMs: 20 } });
    delays.findListByShareCode.push(300);

    const abort = new AbortController();
    const opening = fetch(`${baseUrl}/sse/lists/${list.shareCode}`, { signal: abort.signal }).catch(() => null);
    await wait(100);
    abort.abort();
    expect(await opening).toBeNull();
    // Depois de a busca terminar, uma mudança na List não recarrega estado para ninguém
    await wait(300);
    const before = calls.itemStatusesOfList;
    await store.updateList(list.id, { title: 'Chá novo' });
    await wait(150);
    expect(calls.itemStatusesOfList).toBe(before);
  });

  it('estado mais velho que chega atrasado é descartado', async () => {
    const { store, delays } = slowStore();
    const { baseUrl, host, list } = await setup({ store, timings: { debounceMs: 50 } });
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });
    const stream = await openStream(baseUrl, list.shareCode);
    await stream.nextState();

    // A primeira mudança é lida na hora, mas a leitura só volta depois da segunda
    delays.itemStatusesOfList.push(400);
    await store.claimItem({ listId: list.id, itemId: copos.id, guestName: 'Maria', quantity: 1, cancelTokenHash: 'x' });
    await wait(150);
    await store.claimItem({ listId: list.id, itemId: copos.id, guestName: 'João', quantity: 1, cancelTokenHash: 'x' });

    const state = await stream.nextState();
    expect(state.items[0]!.groups.map((g) => g.guest_name)).toEqual(['Maria', 'João']);
    await stream.expectNoState(500);
    stream.close();
  });

  it('estado inicial lento não passa por cima de uma mudança mais nova', async () => {
    const { store, delays } = slowStore();
    const { baseUrl, host, list } = await setup({ store, timings: { debounceMs: 50 } });
    const copos = await createItem(host, list.id, { name: 'Copos', needed: 6 });

    delays.itemStatusesOfList.push(400);
    const stream = await openStream(baseUrl, list.shareCode);
    await store.claimItem({ listId: list.id, itemId: copos.id, guestName: 'Maria', quantity: 1, cancelTokenHash: 'x' });

    expect((await stream.nextState()).items[0]!.quantity_claimed).toBe(1);
    await stream.expectNoState(500);
    stream.close();
  });
});

// Store em memória que conta as assinaturas do feed e deixa o teste decidir quando o feed fica pronto
// (no Supabase, quando o canal do Realtime confirma a assinatura)
function feedStore(readiness: 'ready' | 'manual' | 'fail' = 'ready') {
  const inner = createMemoryStore();
  const log: string[] = [];
  const pending: (() => void)[] = [];
  let subscriptions = 0;
  const store: Store = {
    ...inner,
    subscribeToChanges(listener) {
      subscriptions++;
      const unsubscribe = inner.subscribeToChanges(listener);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        subscriptions--;
        unsubscribe();
      };
    },
    async changeFeedReady() {
      log.push('ready');
      if (readiness === 'fail') throw new Error('canal caiu');
      if (readiness === 'manual') await new Promise<void>((resolve) => pending.push(resolve));
    },
    async itemStatusesOfList(listId) {
      log.push('read');
      return inner.itemStatusesOfList(listId);
    },
  };
  return { store, log, pending, subscriptions: () => subscriptions };
}

// Espera a condição valer (o fechamento da conexão chega ao servidor com algum atraso)
async function eventually(condition: () => boolean, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('a condição não foi atendida no prazo');
    await wait(10);
  }
}

describe('SSE e o feed de mudanças do Store', () => {
  it('assina o feed só enquanto há stream aberto na instância', async () => {
    const feed = feedStore();
    const { baseUrl, host, list } = await setup({ store: feed.store });
    const other = await createList(host, 'Outro chá');
    expect(feed.subscriptions()).toBe(0);

    const one = await openStream(baseUrl, list.shareCode);
    await one.nextState();
    const two = await openStream(baseUrl, other.shareCode);
    await two.nextState();
    expect(feed.subscriptions()).toBe(1);

    one.close();
    await wait(100);
    expect(feed.subscriptions()).toBe(1);
    two.close();
    await eventually(() => feed.subscriptions() === 0);

    // Stream novo depois de tudo fechado: assina de novo
    const three = await openStream(baseUrl, list.shareCode);
    await three.nextState();
    expect(feed.subscriptions()).toBe(1);
    three.close();
  });

  it('cada stream novo espera o feed ficar pronto antes de ler o estado inicial', async () => {
    const feed = feedStore('manual');
    const { baseUrl, list } = await setup({ store: feed.store });

    const stream = await openStream(baseUrl, list.shareCode);
    await eventually(() => feed.pending.length === 1);
    await stream.expectNoState(100);
    expect(feed.log).toEqual(['ready']);

    feed.pending.shift()!();
    expect((await stream.nextState()).title).toBe('Chá da Ana');
    expect(feed.log).toEqual(['ready', 'read']);

    // O segundo stream também pergunta: é a chance de reabrir um canal que caiu
    const second = await openStream(baseUrl, list.shareCode);
    await eventually(() => feed.pending.length === 1);
    feed.pending.shift()!();
    await second.nextState();
    expect(feed.log).toEqual(['ready', 'read', 'ready', 'read']);
    stream.close();
    second.close();
  });

  it('feed indisponível: o stream recebe o estado inicial mesmo assim', async () => {
    const feed = feedStore('fail');
    const { baseUrl, list } = await setup({ store: feed.store });
    const errors = console.error;
    console.error = () => {};
    try {
      const stream = await openStream(baseUrl, list.shareCode);
      expect((await stream.nextState()).title).toBe('Chá da Ana');
      stream.close();
    } finally {
      console.error = errors;
    }
  });
});

describe('CORS', () => {
  it('libera o /sse para CORS_ORIGIN', async () => {
    const { baseUrl, list } = await setup();
    const stream = await openStream(baseUrl, list.shareCode, { Origin: CORS_ORIGIN });
    expect(stream.res.headers.get('access-control-allow-origin')).toBe(CORS_ORIGIN);
    expect(stream.res.headers.get('vary')).toMatch(/origin/i);
    stream.close();
  });

  it('não libera o /sse para outra origem', async () => {
    const { baseUrl, list } = await setup();
    const stream = await openStream(baseUrl, list.shareCode, { Origin: 'https://intruso.test' });
    expect(stream.res.status).toBe(200);
    expect(stream.res.headers.get('access-control-allow-origin')).toBeNull();
    stream.close();
  });

  it('não libera as rotas fora do /sse, nem para CORS_ORIGIN', async () => {
    const { list, guest, host } = await setup();
    const routes = [
      guest.get(`/api/public/lists/${list.shareCode}`),
      guest.get('/api/health'),
      host.get('/api/lists'),
      guest.options(`/api/public/lists/${list.shareCode}`),
    ];
    for (const req of routes) {
      const res = await req.set('Origin', CORS_ORIGIN);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
  });
});

describe('CORS_ORIGIN', () => {
  it('é lido da variável de ambiente, só a origem', () => {
    expect(loadConfig({ CORS_ORIGIN: 'https://potluck.vercel.app/' }).corsOrigin).toBe('https://potluck.vercel.app');
  });

  it('sem a variável, vale a origem do PUBLIC_BASE_URL', () => {
    expect(loadConfig({ PUBLIC_BASE_URL: 'https://casa.example/app' }).corsOrigin).toBe('https://casa.example');
    expect(loadConfig({}).corsOrigin).toBe('http://localhost:4200');
  });

  it('recusa valor que não é URL', () => {
    expect(() => loadConfig({ CORS_ORIGIN: 'qualquer-coisa' })).toThrow(/CORS_ORIGIN/);
  });
});

describe('documento OpenAPI', () => {
  it('documenta o stream como text/event-stream', () => {
    const get = openApiDocument.paths['/sse/lists/{shareCode}']?.get;
    expect(get?.responses['200']).toMatchObject({ content: { 'text/event-stream': expect.anything() } });
    expect(get?.responses['404']).toBeDefined();
  });
});

describe('Store em memória: feed de mudanças', () => {
  const fields = { title: 'Chá', eventAt: null, location: null, message: null };

  it('avisa o id da List a cada gravação nela, nos Items e nos Claims', async () => {
    const store = createMemoryStore();
    const host = await store.upsertHost({ sub: 'g-ana', email: 'ana@example.com', name: 'Ana', avatarUrl: null });
    const seen: string[] = [];
    const unsubscribe = store.subscribeToChanges((listId) => seen.push(listId));
    const expectChange = async (listId: string, write: () => Promise<unknown>) => {
      seen.length = 0;
      await write();
      expect(seen).toEqual([listId]);
    };

    const list = await store.createList({ ...fields, hostId: host.id, shareCode: 'aaaaaaaaaaaaaaaa' });
    expect(seen).toEqual([list.id]);
    const a = await store.createItem({ listId: list.id, name: 'Copos', needed: 3, description: null });
    const b = await store.createItem({ listId: list.id, name: 'Pratos', needed: 3, description: null });
    await expectChange(list.id, () => store.updateList(list.id, { title: 'Chá novo' }));
    await expectChange(list.id, () => store.setListClosed(list.id, true));
    await expectChange(list.id, () => store.setListClosed(list.id, false));
    await expectChange(list.id, () => store.changeShareCode(list.id, 'bbbbbbbbbbbbbbbb'));
    await expectChange(list.id, () => store.setListCover(list.id, 'lists/x/cover.webp'));
    await expectChange(list.id, () => store.updateItem(a.id, { needed: 4 }));
    await expectChange(list.id, () => store.moveItem(b.id, -1));
    await expectChange(list.id, () => store.setItemImage(a.id, 'lists/x/items/a.webp'));
    let claimId = '';
    await expectChange(list.id, async () => {
      claimId = await store.claimItem({ listId: list.id, itemId: a.id, guestName: 'Maria', quantity: 1, cancelTokenHash: 'h' });
    });
    await expectChange(list.id, () => store.reduceClaim({ claimId, cancelTokenHash: null, asHost: true }));
    await expectChange(list.id, () => store.deleteItem(b.id));
    await expectChange(list.id, () => store.deleteList(list.id));

    // Gravação sem efeito (List já apagada, Item inexistente) não avisa
    seen.length = 0;
    await store.deleteList(list.id);
    await store.deleteItem(b.id);
    await store.moveItem(b.id, 1);
    expect(seen).toEqual([]);

    unsubscribe();
    await store.createList({ ...fields, hostId: host.id, shareCode: 'cccccccccccccccc' });
    expect(seen).toEqual([]);
  });

  it('a exclusão do Host avisa cada List dele', async () => {
    const store = createMemoryStore();
    const host = await store.upsertHost({ sub: 'g-ana', email: 'ana@example.com', name: 'Ana', avatarUrl: null });
    const one = await store.createList({ ...fields, hostId: host.id, shareCode: 'aaaaaaaaaaaaaaaa' });
    const two = await store.createList({ ...fields, hostId: host.id, shareCode: 'bbbbbbbbbbbbbbbb' });
    const seen: string[] = [];
    store.subscribeToChanges((listId) => seen.push(listId));

    await store.deleteHost(host.id);
    expect(seen.sort()).toEqual([one.id, two.id].sort());
  });

  it('um ouvinte com erro não desfaz a gravação nem cala os outros', async () => {
    const store = createMemoryStore();
    const host = await store.upsertHost({ sub: 'g-ana', email: 'ana@example.com', name: 'Ana', avatarUrl: null });
    const seen: string[] = [];
    store.subscribeToChanges(() => {
      throw new Error('falha no ouvinte');
    });
    store.subscribeToChanges((listId) => seen.push(listId));
    const errors = console.error;
    console.error = () => {};
    try {
      const list = await store.createList({ ...fields, hostId: host.id, shareCode: 'aaaaaaaaaaaaaaaa' });
      expect(seen).toEqual([list.id]);
      expect(await store.findList(list.id)).not.toBeNull();
    } finally {
      console.error = errors;
    }
  });
});
