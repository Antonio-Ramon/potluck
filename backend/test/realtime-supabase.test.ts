import type { PublicList } from '@potluck/shared';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';
import { openStream } from './sse-client.js';
import { adminClient, createTestStore, supabaseMode } from './test-store.js';

// Tempo real pelo Supabase Realtime (briefing, seção 6.4): uma edição feita direto no banco, como no
// Table Editor, chega aos streams SSE abertos. As edições usam a chave secreta pela API REST, sem passar
// pelo Node. Só roda contra o projeto real (`npm run test:supabase`).

const ORIGIN = { Origin: TEST_BASE_URL };
// O evento atravessa o Realtime e a leitura volta ao banco em sa-east-1
const TIMEOUT = 15_000;

const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  }
});

type Stream = Awaited<ReturnType<typeof openStream>>;

// Lê estados até um atender à condição: eventos de gravações anteriores ainda podem chegar atrasados
async function stateWhere(stream: Stream, condition: (state: PublicList) => boolean): Promise<PublicList> {
  const deadline = Date.now() + TIMEOUT;
  for (;;) {
    const state = await stream.nextState(Math.max(deadline - Date.now(), 1));
    if (condition(state)) return state;
  }
}

// Gravação direta no banco; falha o teste se o banco recusar
async function direct<T extends { error: { message: string } | null }>(write: PromiseLike<T>) {
  const { error } = await write;
  expect(error).toBeNull();
}

// App do teste numa porta, com um Host logado, uma List dele com um Item e um stream aberto nela
async function setup() {
  const server = buildTestApp({}, createTestStore()).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const host = request.agent(server);
  await signInAsHost(host, { sub: 'google-ana', email: 'ana@example.com', name: 'Ana' });
  const created = await host.post('/api/lists').set(ORIGIN).send({ title: 'Chá da Ana' });
  expect(created.status).toBe(201);
  const list: { id: string; shareCode: string } = created.body;
  const item = await host.post(`/api/lists/${list.id}/items`).set(ORIGIN).send({ name: 'Copos', needed: 6 });
  expect(item.status).toBe(201);
  const stream = await openStream(baseUrl, list.shareCode);
  await stateWhere(stream, (state) => state.items.length === 1);
  return { baseUrl, list, itemId: item.body.id as string, guest: request(server), stream, db: adminClient() };
}

describe.skipIf(!supabaseMode)('Supabase Realtime: edições feitas direto no banco chegam aos streams', () => {
  it('UPDATE na List', async () => {
    const { list, stream, db } = await setup();
    await direct(db.from('lists').update({ title: 'Chá editado no banco' }).eq('id', list.id));
    expect((await stateWhere(stream, (s) => s.title === 'Chá editado no banco')).title).toBe('Chá editado no banco');
    stream.close();
  });

  it('INSERT, UPDATE e DELETE de Item', async () => {
    const { list, stream, db } = await setup();
    const id = randomUUID();
    await direct(db.from('items').insert({ id, list_id: list.id, name: 'Pratos', quantity_needed: 4, sort_order: 10 }));
    await stateWhere(stream, (s) => s.items.some((i) => i.id === id));

    await direct(db.from('items').update({ name: 'Taças' }).eq('id', id));
    await stateWhere(stream, (s) => s.items.some((i) => i.id === id && i.name === 'Taças'));

    // O DELETE chega pelo Broadcast do trigger: o postgres_changes não traz o list_id
    await direct(db.from('items').delete().eq('id', id));
    const state = await stateWhere(stream, (s) => !s.items.some((i) => i.id === id));
    expect(state.items.map((i) => i.name)).toEqual(['Copos']);
    stream.close();
  });

  it('Claim alterado e apagado no banco', async () => {
    const { list, itemId, guest, stream, db } = await setup();
    const claim = await guest
      .post(`/api/public/lists/${list.shareCode}/items/${itemId}/claims`)
      .set(ORIGIN)
      .send({ guestName: 'Maria', quantity: 2 });
    expect(claim.status).toBe(201);
    await stateWhere(stream, (s) => s.items[0]!.quantity_claimed === 2);

    await direct(db.from('claims').update({ quantity: 3 }).eq('id', claim.body.claimId));
    await stateWhere(stream, (s) => s.items[0]!.quantity_claimed === 3);

    await direct(db.from('claims').delete().eq('id', claim.body.claimId));
    const state = await stateWhere(stream, (s) => s.items[0]!.quantity_claimed === 0);
    expect(state.items[0]!.groups).toEqual([]);
    stream.close();
  });

  it('trocar o Share code no banco encerra os streams antigos; o código novo funciona', async () => {
    const { baseUrl, list, stream, db } = await setup();
    const other = await openStream(baseUrl, list.shareCode);
    await other.nextState(TIMEOUT);
    const newCode = randomUUID().replaceAll('-', '').slice(0, 16);

    await direct(db.from('lists').update({ share_code: newCode }).eq('id', list.id));
    await Promise.all([stream.ended(TIMEOUT), other.ended(TIMEOUT)]);

    const fresh = await openStream(baseUrl, newCode);
    expect((await fresh.nextState(TIMEOUT)).title).toBe('Chá da Ana');
    fresh.close();
  });

  it('apagar a List no banco encerra os streams', async () => {
    const { list, stream, db } = await setup();
    await direct(db.from('lists').delete().eq('id', list.id));
    await stream.ended(TIMEOUT);
  });
});
