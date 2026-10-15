import { createClient } from '@supabase/supabase-js';
import { ShareCodeTakenError } from '../share-code.js';
import { CHANGE_TABLES, changedListIds, createChangeFeed, type ChannelStatus, type OpenChannel } from './change-feed.js';
import {
  ClaimNotFoundError,
  ClaimNotYoursError,
  ClaimsProtectedError,
  ItemNotFoundError,
  ListClosedError,
  QuantityUnavailableError,
} from './errors.js';
import type { Claim, ClaimGroup, Host, Item, ItemChanges, ItemStatus, List, ListChanges, ListSummary, Store } from './store.js';

// Erro como o supabase-js devolve (PostgrestError): código do Postgres ou do PostgREST e mensagem
export interface DatabaseError {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

// Mensagens dos `raise exception` das funções e do trigger (supabase/migrations), as mesmas de errors.ts
const RAISED: { pattern: RegExp; toError: (match: RegExpExecArray) => Error }[] = [
  { pattern: /^Quantidade indisponível\. Restam apenas (-?\d+) unidade\(s\)\.$/, toError: (m) => new QuantityUnavailableError(Number(m[1])) },
  { pattern: /^Esta lista foi encerrada\.$/, toError: () => new ListClosedError() },
  { pattern: /^Já há (\d+) unidade\(s\) escolhida\(s\)\. Cancele as escolhas antes\.$/, toError: (m) => new ClaimsProtectedError(Number(m[1])) },
  { pattern: /^Item não encontrado\.$/, toError: () => new ItemNotFoundError() },
  { pattern: /^Escolha não encontrada\.$/, toError: () => new ClaimNotFoundError() },
  { pattern: /^Você não pode alterar esta escolha\.$/, toError: () => new ClaimNotYoursError() },
];

// Traduz o erro do banco para o erro do domínio (as rotas respondem 409/404/403 com a mensagem).
// O que não é regra conhecida vira Error comum (500), com o código e a mensagem para o log.
export function toStoreError(error: DatabaseError): Error {
  if (error.code === 'P0001') {
    for (const { pattern, toError } of RAISED) {
      const match = pattern.exec(error.message);
      if (match) return toError(match);
    }
  }
  // `unique` em lists.share_code: o código sorteado já pertence a outra List
  if (error.code === '23505' && `${error.message} ${error.details ?? ''}`.includes('share_code')) {
    return new ShareCodeTakenError();
  }
  return new Error(`Supabase (${error.code ?? 'sem código'}): ${error.message}`);
}

// Ids do banco são uuid: um id malformado não acha nada (sem isso, o Postgres responde erro de sintaxe)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (id: string) => UUID.test(id);

// Código da violação de chave estrangeira: apagar Item que ainda tem Claims (claims.item_id)
const FOREIGN_KEY_VIOLATION = '23503';

interface HostRow {
  id: string;
  google_sub: string;
  email: string;
  name: string | null;
  avatar_url: string | null;
}

interface ListRow {
  id: string;
  host_id: string;
  title: string;
  event_at: string | null;
  location: string | null;
  message: string | null;
  cover_image_path: string | null;
  share_code: string;
  closed_at: string | null;
  created_at: string;
}

interface ListSummaryRow extends ListRow {
  item_count: number;
  complete_item_count: number;
  guest_count: number;
}

interface ItemRow {
  id: string;
  list_id: string;
  name: string;
  description: string | null;
  image_path: string | null;
  quantity_needed: number;
  sort_order: number;
  created_at: string;
}

interface ItemStatusRow extends ItemRow {
  quantity_claimed: number;
  quantity_remaining: number;
  groups: { guest_name: string; guest_name_key: string; quantity: number; claims: { id: string; quantity: number }[] }[];
}

interface ClaimRow {
  id: string;
  list_id: string;
  item_id: string;
  guest_name: string;
  guest_name_key: string;
  quantity: number;
  created_at: string;
}

// Colunas lidas de claims: nunca o cancel_token_hash, que só a função reduce_claim confere
const CLAIM_COLUMNS = 'id, list_id, item_id, guest_name, guest_name_key, quantity, created_at';

const toDate = (value: string | null) => (value === null ? null : new Date(value));

const toHost = (row: HostRow): Host => ({
  id: row.id,
  googleSub: row.google_sub,
  email: row.email,
  name: row.name,
  avatarUrl: row.avatar_url,
});

const toList = (row: ListRow): List => ({
  id: row.id,
  hostId: row.host_id,
  title: row.title,
  eventAt: toDate(row.event_at),
  location: row.location,
  message: row.message,
  coverImagePath: row.cover_image_path,
  shareCode: row.share_code,
  closedAt: toDate(row.closed_at),
  createdAt: new Date(row.created_at),
});

const toItem = (row: ItemRow): Item => ({
  id: row.id,
  listId: row.list_id,
  name: row.name,
  description: row.description,
  imagePath: row.image_path,
  needed: row.quantity_needed,
  sortOrder: row.sort_order,
  createdAt: new Date(row.created_at),
});

const toItemStatus = (row: ItemStatusRow): ItemStatus => ({
  ...toItem(row),
  claimed: row.quantity_claimed,
  remaining: row.quantity_remaining,
  groups: row.groups.map(
    (g): ClaimGroup => ({ guestName: g.guest_name, guestNameKey: g.guest_name_key, quantity: g.quantity, claims: g.claims }),
  ),
});

const toClaim = (row: ClaimRow): Claim => ({
  id: row.id,
  listId: row.list_id,
  itemId: row.item_id,
  guestName: row.guest_name,
  guestNameKey: row.guest_name_key,
  quantity: row.quantity,
  createdAt: new Date(row.created_at),
});

// Só as colunas dos campos definidos (undefined não muda)
function listColumns(changes: ListChanges) {
  const row: Partial<ListRow> = {};
  if (changes.title !== undefined) row.title = changes.title;
  if (changes.eventAt !== undefined) row.event_at = changes.eventAt?.toISOString() ?? null;
  if (changes.location !== undefined) row.location = changes.location;
  if (changes.message !== undefined) row.message = changes.message;
  return row;
}

function itemColumns(changes: ItemChanges) {
  const row: Partial<ItemRow> = {};
  if (changes.name !== undefined) row.name = changes.name;
  if (changes.needed !== undefined) row.quantity_needed = changes.needed;
  if (changes.description !== undefined) row.description = changes.description;
  return row;
}

// Tópico e evento do Broadcast que o trigger dos DELETE em items e claims envia (ver supabase/migrations)
export const CHANGES_TOPIC = 'list-changes';
const DELETED_EVENT = 'deleted';

// Canal do Realtime com a chave secreta (ver change-feed.ts), num cliente só dele: fechar o canal desliga
// o WebSocket, e um canal reaberto não se confunde com o antigo (o cliente identifica os canais pelo tópico).
// O DELETE em items e claims chega pelo postgres_changes só com o id (a RLS corta o resto do registro);
// o list_id dele vem pelo Broadcast.
function openChangesChannel(url: string, secretKey: string): OpenChannel {
  return ({ change, status }) => {
    const client = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    // Privado: só a chave secreta assina (realtime.messages tem RLS e nenhuma policy)
    const channel = client.channel(CHANGES_TOPIC, { config: { private: true } });
    for (const table of CHANGE_TABLES) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
        for (const listId of changedListIds(table, { new: payload.new, old: payload.old })) change(listId);
      });
    }
    channel.on('broadcast', { event: DELETED_EVENT }, ({ payload }) => {
      if (typeof payload?.list_id === 'string') change(payload.list_id);
    });
    channel.subscribe((state, error) => status(`${state}` as ChannelStatus, error));
    return () => {
      client.removeAllChannels().catch((error: unknown) => console.error('Realtime: falha ao fechar o canal de mudanças', error));
    };
  };
}

export interface SupabaseStoreOptions {
  url: string;
  // Chave secreta (ignora a RLS). Só o Node a conhece (ADR 0001); nunca vai para o navegador nem para o log
  secretKey: string;
}

// Armazenamento no Supabase. As regras de dados ficam no banco (claim_item com `for update`,
// trigger do Needed, reduce_claim, move_item, view item_status): aqui só se chama e se traduz.
export function createSupabaseStore({ url, secretKey }: SupabaseStoreOptions): Store {
  const db = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const changes = createChangeFeed(openChangesChannel(url, secretKey));

  // Resultado do supabase-js: devolve os dados ou lança o erro já traduzido
  function unwrap<T>({ data, error }: { data: T; error: DatabaseError | null }): T {
    if (error) throw toStoreError(error);
    return data;
  }

  // Para .single() e listas: sem erro, sempre há dados
  function required<T>(result: { data: T | null; error: DatabaseError | null }): T {
    const data = unwrap(result);
    if (data === null) throw new Error('Supabase: resposta sem dados');
    return data;
  }

  const findList = async (id: string): Promise<List | null> => {
    if (!isUuid(id)) return null;
    const row = unwrap(await db.from('lists').select().eq('id', id).maybeSingle<ListRow>());
    return row ? toList(row) : null;
  };

  const findItem = async (id: string): Promise<Item | null> => {
    if (!isUuid(id)) return null;
    const row = unwrap(await db.from('items').select().eq('id', id).maybeSingle<ItemRow>());
    return row ? toItem(row) : null;
  };

  // Grava as colunas na List e devolve a List como ficou; null se ela não existe
  const updateListRow = async (id: string, row: Partial<ListRow>): Promise<List | null> => {
    if (!isUuid(id)) return null;
    const updated = unwrap(await db.from('lists').update(row).eq('id', id).select().maybeSingle<ListRow>());
    return updated ? toList(updated) : null;
  };

  const updateItemRow = async (id: string, row: Partial<ItemRow>): Promise<Item | null> => {
    if (!isUuid(id)) return null;
    const updated = unwrap(await db.from('items').update(row).eq('id', id).select().maybeSingle<ItemRow>());
    return updated ? toItem(updated) : null;
  };

  return {
    async upsertHost({ sub, email, name, avatarUrl }) {
      const row = required(
        await db
          .from('hosts')
          .upsert({ google_sub: sub, email, name, avatar_url: avatarUrl }, { onConflict: 'google_sub' })
          .select()
          .single<HostRow>(),
      );
      return toHost(row);
    },

    async findHost(id) {
      if (!isUuid(id)) return null;
      const row = unwrap(await db.from('hosts').select().eq('id', id).maybeSingle<HostRow>());
      return row ? toHost(row) : null;
    },

    // O `on delete cascade` leva as Lists, e com elas os Items e os Claims
    async deleteHost(id) {
      if (!isUuid(id)) return;
      unwrap(await db.from('hosts').delete().eq('id', id));
    },

    async createList({ hostId, shareCode, title, eventAt, location, message }) {
      const row = required(
        await db
          .from('lists')
          .insert({ host_id: hostId, share_code: shareCode, title, event_at: eventAt?.toISOString() ?? null, location, message })
          .select()
          .single<ListRow>(),
      );
      return toList(row);
    },

    // A view list_summary traz "X de Y Items completos" e os Guests distintos
    async listsOfHost(hostId) {
      if (!isUuid(hostId)) return [];
      const rows = required(
        await db.from('list_summary').select().eq('host_id', hostId).order('created_at', { ascending: false }).returns<ListSummaryRow[]>(),
      );
      return rows.map(
        (row): ListSummary => ({
          ...toList(row),
          itemCount: row.item_count,
          completeItemCount: row.complete_item_count,
          guestCount: row.guest_count,
        }),
      );
    },

    findList,

    async updateList(id, changes) {
      const row = listColumns(changes);
      if (Object.keys(row).length === 0) return findList(id);
      return updateListRow(id, row);
    },

    // O `on delete cascade` leva os Items e os Claims no mesmo comando
    async deleteList(id) {
      if (!isUuid(id)) return;
      unwrap(await db.from('lists').delete().eq('id', id));
    },

    // Encerrar de novo mantém a data original: só grava closed_at onde ainda é null
    async setListClosed(id, closed) {
      if (!closed) return updateListRow(id, { closed_at: null });
      if (!isUuid(id)) return null;
      unwrap(await db.from('lists').update({ closed_at: new Date().toISOString() }).eq('id', id).is('closed_at', null));
      return findList(id);
    },

    // O `unique` em lists.share_code vira ShareCodeTakenError (ver toStoreError)
    async changeShareCode(id, shareCode) {
      return updateListRow(id, { share_code: shareCode });
    },

    // Fim da ordem: maior sort_order da List + 1. Dois Items criados ao mesmo tempo podem empatar;
    // a ordem relativa entre eles fica indefinida, mas nada se perde (o Host reordena com move_item)
    async createItem({ listId, name, needed, description }) {
      const last = unwrap(
        await db
          .from('items')
          .select('sort_order')
          .eq('list_id', listId)
          .order('sort_order', { ascending: false })
          .limit(1)
          .maybeSingle<{ sort_order: number }>(),
      );
      const row = required(
        await db
          .from('items')
          .insert({ list_id: listId, name, quantity_needed: needed, description, sort_order: (last?.sort_order ?? 0) + 1 })
          .select()
          .single<ItemRow>(),
      );
      return toItem(row);
    },

    async itemsOfList(listId) {
      if (!isUuid(listId)) return [];
      const rows = required(await db.from('items').select().eq('list_id', listId).order('sort_order').returns<ItemRow[]>());
      return rows.map(toItem);
    },

    findItem,

    // O trigger items_guard_needed recusa o Needed abaixo do Claimed (vira ClaimsProtectedError)
    async updateItem(id, changes) {
      const row = itemColumns(changes);
      if (Object.keys(row).length === 0) return findItem(id);
      return updateItemRow(id, row);
    },

    // A FK claims.item_id recusa apagar Item com Claims; a mensagem leva o Claimed
    async deleteItem(id) {
      if (!isUuid(id)) return;
      const { error } = await db.from('items').delete().eq('id', id);
      if (!error) return;
      if (error.code !== FOREIGN_KEY_VIOLATION) throw toStoreError(error);
      const claims = required(await db.from('claims').select('quantity').eq('item_id', id).returns<{ quantity: number }[]>());
      throw new ClaimsProtectedError(claims.reduce((sum, c) => sum + c.quantity, 0));
    },

    async moveItem(id, direction) {
      if (!isUuid(id)) return;
      try {
        unwrap(await db.rpc('move_item', { p_item_id: id, p_direction: direction }));
      } catch (error) {
        // Como em memória: Item inexistente não faz nada
        if (!(error instanceof ItemNotFoundError)) throw error;
      }
    },

    async findListByShareCode(shareCode) {
      const row = unwrap(await db.from('lists').select().eq('share_code', shareCode).maybeSingle<ListRow>());
      return row ? toList(row) : null;
    },

    async itemStatusesOfList(listId) {
      if (!isUuid(listId)) return [];
      const rows = required(
        await db.from('item_status').select().eq('list_id', listId).order('sort_order').returns<ItemStatusRow[]>(),
      );
      return rows.map(toItemStatus);
    },

    // A função claim_item limpa o Guest name, calcula a chave do chip e trava o Item (`for update`)
    async claimItem({ listId, itemId, guestName, quantity, cancelTokenHash }) {
      if (!isUuid(listId) || !isUuid(itemId)) throw new ItemNotFoundError();
      return unwrap(
        await db.rpc('claim_item', {
          p_list_id: listId,
          p_item_id: itemId,
          p_guest_name: guestName,
          p_quantity: quantity,
          p_cancel_token_hash: cancelTokenHash,
        }),
      ) as string;
    },

    async findClaim(id) {
      if (!isUuid(id)) return null;
      const row = unwrap(await db.from('claims').select(CLAIM_COLUMNS).eq('id', id).maybeSingle<ClaimRow>());
      return row ? toClaim(row) : null;
    },

    async reduceClaim({ claimId, cancelTokenHash, asHost }) {
      if (!isUuid(claimId)) throw new ClaimNotFoundError();
      unwrap(await db.rpc('reduce_claim', { p_claim_id: claimId, p_cancel_token_hash: cancelTokenHash, p_as_host: asHost }));
    },

    async setListCover(id, path) {
      return updateListRow(id, { cover_image_path: path });
    },

    async setItemImage(id, path) {
      return updateItemRow(id, { image_path: path });
    },

    subscribeToChanges: changes.subscribe,
    changeFeedReady: changes.ready,
  };
}
