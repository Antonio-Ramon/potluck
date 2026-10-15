import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Store } from '../src/store/store.js';
import { CHANGES_TOPIC } from '../src/store/supabase.js';
import { adminClient, createTestStore, supabaseMode } from './test-store.js';

// ADR 0001: o Node é a única porta para o Supabase. A chave publicável (a que um navegador poderia ter)
// não pode ler nem gravar nada: RLS ligada sem policies e grants revogados de anon e authenticated.
// Só roda contra o projeto real (`npm run test:supabase`); em memória não há o que conferir.
describe.skipIf(!supabaseMode)('Supabase: a chave publicável não lê nem grava nada', () => {
  let store: Store;
  let ids: { hostId: string; listId: string; itemId: string; claimId: string };
  // Caminho que o teste tenta gravar no bucket; apagado no fim caso a gravação passe
  const imagePath = `lists/${randomUUID()}/cover-${randomUUID()}.webp`;
  const publishable = () =>
    createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

  // Dados reais gravados pelo Node (chave secreta), para a leitura ter o que vazar
  beforeAll(async () => {
    store = createTestStore();
    const host = await store.upsertHost({ sub: 'google-acesso', email: 'acesso@example.com', name: 'Acesso', avatarUrl: null });
    const list = await store.createList({
      hostId: host.id,
      shareCode: randomUUID().replaceAll('-', '').slice(0, 16),
      title: 'Chá do teste de acesso',
      eventAt: null,
      location: null,
      message: null,
    });
    const item = await store.createItem({ listId: list.id, name: 'Copos', needed: 3, description: null });
    const claimId = await store.claimItem({ listId: list.id, itemId: item.id, guestName: 'Maria', quantity: 1, cancelTokenHash: 'hash' });
    ids = { hostId: host.id, listId: list.id, itemId: item.id, claimId };
  });

  afterAll(async () => {
    await adminClient().storage.from('images').remove([imagePath]);
  });

  it.each(['hosts', 'lists', 'items', 'claims', 'item_status', 'list_summary'])('não lê %s', async (relation) => {
    const { data, error } = await publishable().from(relation).select();
    expect(error?.code).toBe('42501'); // permission denied
    expect(data ?? []).toEqual([]);
  });

  it('não grava nas tabelas', async () => {
    const anon = publishable();
    const attempts = await Promise.all([
      anon.from('hosts').insert({ google_sub: `test:${process.env.POTLUCK_TEST_RUN}:acesso` /* se passasse, a limpeza final apagaria */, email: 'x@example.com' }),
      anon.from('lists').update({ title: 'Invadida' }).eq('id', ids.listId),
      anon.from('items').update({ quantity_needed: 999 }).eq('id', ids.itemId),
      anon.from('claims').delete().eq('id', ids.claimId),
      anon.from('hosts').delete().eq('id', ids.hostId),
    ]);
    for (const { error } of attempts) expect(error?.code).toBe('42501');

    // Nada mudou
    expect((await store.findList(ids.listId))?.title).toBe('Chá do teste de acesso');
    expect((await store.findItem(ids.itemId))?.needed).toBe(3);
    expect(await store.findClaim(ids.claimId)).not.toBeNull();
    expect(await store.findHost(ids.hostId)).not.toBeNull();
  });

  it('não executa as funções do banco', async () => {
    const anon = publishable();
    const attempts = await Promise.all([
      anon.rpc('claim_item', {
        p_list_id: ids.listId,
        p_item_id: ids.itemId,
        p_guest_name: 'Invasor',
        p_quantity: 1,
        p_cancel_token_hash: 'x',
      }),
      anon.rpc('reduce_claim', { p_claim_id: ids.claimId, p_cancel_token_hash: null, p_as_host: true }),
      anon.rpc('move_item', { p_item_id: ids.itemId, p_direction: 1 }),
      anon.rpc('guest_name_key', { p_name: 'Maria' }),
    ]);
    for (const { error } of attempts) expect(error?.code).toBe('42501');

    const [status] = await store.itemStatusesOfList(ids.listId);
    expect(status?.claimed).toBe(1);
    expect(status?.groups.map((g) => g.guestName)).toEqual(['Maria']);
  });

  it('não assina o canal privado de mudanças (o Broadcast dos DELETE)', async () => {
    const anon = publishable();
    const status = await new Promise<string>((resolve) => {
      anon.channel(CHANGES_TOPIC, { config: { private: true } }).subscribe((state) => {
        if (state !== 'CLOSED') resolve(`${state}`);
      });
    });
    await anon.removeAllChannels();
    expect(status).toBe('CHANNEL_ERROR');
  });

  it('não grava no bucket de imagens', async () => {
    const webp = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], { type: 'image/webp' });
    const { error } = await publishable().storage.from('images').upload(imagePath, webp, { contentType: 'image/webp' });
    expect(error).not.toBeNull();

    const listed = await adminClient().storage.from('images').list(imagePath.split('/').slice(0, 2).join('/'));
    expect(listed.data ?? []).toEqual([]);
  });
});
