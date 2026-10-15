import { describe, expect, it } from 'vitest';
import { changedListIds, createChangeFeed, type ChannelHandlers, type ChannelStatus } from '../src/store/change-feed.js';

// Canal falso no lugar do Realtime: o teste decide quando ele assina, cai ou avisa uma mudança
function fakeChannels() {
  const opened: { handlers: ChannelHandlers; closed: boolean }[] = [];
  const open = (handlers: ChannelHandlers) => {
    const channel = { handlers, closed: false };
    opened.push(channel);
    return () => {
      channel.closed = true;
    };
  };
  const last = () => opened.at(-1)!;
  const status = (status: ChannelStatus, channel = last()) => channel.handlers.status(status);
  return { open, opened, last, status, stillOpen: () => opened.filter((c) => !c.closed) };
}

// Erros de canal são registrados no console; o teste não precisa vê-los
async function quiet<T>(run: () => Promise<T>): Promise<T> {
  const errors = console.error;
  console.error = () => {};
  try {
    return await run();
  } finally {
    console.error = errors;
  }
}

const settled = async (promise: Promise<unknown>) => {
  const marker = Symbol();
  return (await Promise.race([promise.then(() => 'ok', () => 'erro'), new Promise((r) => setTimeout(() => r(marker), 20))])) !== marker;
};

describe('changedListIds: a List de cada mudança do Realtime', () => {
  const list = 'list-1';

  it('em lists, pelo id (INSERT e UPDATE no new; DELETE no old)', () => {
    expect(changedListIds('lists', { new: { id: list, title: 'Chá' }, old: {} })).toEqual([list]);
    expect(changedListIds('lists', { new: { id: list }, old: { id: list } })).toEqual([list]);
    expect(changedListIds('lists', { new: {}, old: { id: list } })).toEqual([list]);
  });

  it('em items e claims, pelo list_id do registro', () => {
    for (const table of ['items', 'claims'] as const) {
      expect(changedListIds(table, { new: { id: 'x', list_id: list }, old: {} })).toEqual([list]);
      expect(changedListIds(table, { new: { id: 'x', list_id: list }, old: { id: 'x', list_id: list } })).toEqual([list]);
    }
  });

  it('UPDATE que move o registro de List avisa as duas', () => {
    expect(changedListIds('items', { new: { id: 'x', list_id: 'nova' }, old: { id: 'x', list_id: 'antiga' } })).toEqual([
      'nova',
      'antiga',
    ]);
  });

  it('DELETE em items e claims chega só com o id: nada a avisar por aqui (vem pelo Broadcast)', () => {
    expect(changedListIds('items', { new: {}, old: { id: 'x' } })).toEqual([]);
    expect(changedListIds('claims', { new: {}, old: { id: 'x' } })).toEqual([]);
  });
});

describe('Feed de mudanças do Supabase', () => {
  it('abre um canal com a primeira assinatura e fecha com a última', () => {
    const channels = fakeChannels();
    const feed = createChangeFeed(channels.open);
    expect(channels.opened).toHaveLength(0);

    const one = feed.subscribe(() => {});
    const two = feed.subscribe(() => {});
    expect(channels.opened).toHaveLength(1);

    one();
    one();
    expect(channels.last().closed).toBe(false);
    two();
    expect(channels.last().closed).toBe(true);

    // Nova assinatura depois de tudo fechado: canal novo
    feed.subscribe(() => {});
    expect(channels.opened).toHaveLength(2);
    expect(channels.stillOpen()).toHaveLength(1);
  });

  it('entrega as mudanças a todos os ouvintes; um ouvinte com erro não cala os outros', async () => {
    const channels = fakeChannels();
    const feed = createChangeFeed(channels.open);
    const seen: string[] = [];
    feed.subscribe(() => {
      throw new Error('falha no ouvinte');
    });
    const unsubscribe = feed.subscribe((listId) => seen.push(listId));
    feed.subscribe((listId) => seen.push(`2:${listId}`));

    await quiet(async () => channels.last().handlers.change('list-1'));
    expect(seen).toEqual(['list-1', '2:list-1']);

    unsubscribe();
    await quiet(async () => channels.last().handlers.change('list-2'));
    expect(seen).toEqual(['list-1', '2:list-1', '2:list-2']);
  });

  it('ready() espera a assinatura ser confirmada; com o canal de pé, volta na hora', async () => {
    const channels = fakeChannels();
    const feed = createChangeFeed(channels.open);
    feed.subscribe(() => {});

    const ready = feed.ready();
    expect(await settled(ready)).toBe(false);
    channels.status('SUBSCRIBED');
    await ready;

    await feed.ready();
    expect(channels.opened).toHaveLength(1);
  });

  it('sem assinatura, ready() não abre canal', async () => {
    const channels = fakeChannels();
    await createChangeFeed(channels.open).ready();
    expect(channels.opened).toHaveLength(0);
  });

  it.each<ChannelStatus>(['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'])(
    'canal que caiu (%s) é reaberto no próximo ready(); o antigo é fechado e não avisa mais',
    async (status) => {
      const channels = fakeChannels();
      const feed = createChangeFeed(channels.open);
      const seen: string[] = [];
      feed.subscribe((listId) => seen.push(listId));
      channels.status('SUBSCRIBED');
      const old = channels.last();
      await quiet(async () => channels.status(status));

      // Ainda sem stream novo: nada é reaberto
      expect(channels.opened).toHaveLength(1);

      const ready = feed.ready();
      expect(channels.opened).toHaveLength(2);
      expect(old.closed).toBe(true);
      channels.status('SUBSCRIBED');
      await ready;

      old.handlers.change('antigo');
      channels.last().handlers.change('novo');
      expect(seen).toEqual(['novo']);
    },
  );

  it('canal que se recupera sozinho (SUBSCRIBED de novo) não é reaberto', async () => {
    const channels = fakeChannels();
    const feed = createChangeFeed(channels.open);
    feed.subscribe(() => {});
    channels.status('SUBSCRIBED');
    await quiet(async () => channels.status('CHANNEL_ERROR'));
    channels.status('SUBSCRIBED');

    await feed.ready();
    expect(channels.opened).toHaveLength(1);
  });

  it('ready() rejeita se a assinatura falhar; o seguinte tenta de novo', async () => {
    const channels = fakeChannels();
    const feed = createChangeFeed(channels.open);
    feed.subscribe(() => {});

    const first = feed.ready();
    await quiet(async () => channels.status('TIMED_OUT'));
    await expect(first).rejects.toThrow(/TIMED_OUT/);

    const second = feed.ready();
    expect(channels.opened).toHaveLength(2);
    channels.status('SUBSCRIBED');
    await second;
  });

  it('a última assinatura sai enquanto ready() espera: ready() resolve', async () => {
    const channels = fakeChannels();
    const feed = createChangeFeed(channels.open);
    const unsubscribe = feed.subscribe(() => {});
    const ready = feed.ready();
    unsubscribe();
    await ready;
    expect(channels.last().closed).toBe(true);
  });
});
