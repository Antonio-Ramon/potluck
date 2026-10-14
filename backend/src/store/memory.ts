import { randomUUID } from 'node:crypto';
import { ShareCodeTakenError } from '../share-code.js';
import type { Host, Item, List, Store } from './store.js';

// Armazenamento em memória: precisa seguir as mesmas regras do banco real.
export function createMemoryStore(): Store {
  const hosts = new Map<string, Host>();
  // Ordem de inserção = ordem de criação (o Map preserva)
  const lists = new Map<string, List>();
  const items = new Map<string, Item>();

  const copyList = (list: List): List => ({ ...list });
  const copyItem = (item: Item): Item => ({ ...item });

  // Items da List na ordem do Host (sort_order crescente), sem copiar
  const sortedItems = (listId: string) =>
    [...items.values()].filter((i) => i.listId === listId).sort((a, b) => a.sortOrder - b.sortOrder);

  // Só copia os campos definidos (undefined não muda)
  const definedOnly = (changes: object) => Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));

  return {
    async upsertHost({ sub, email, name, avatarUrl }) {
      const existing = [...hosts.values()].find((h) => h.googleSub === sub);
      const host: Host = { id: existing?.id ?? randomUUID(), googleSub: sub, email, name, avatarUrl };
      hosts.set(host.id, host);
      return { ...host };
    },

    async findHost(id) {
      const host = hosts.get(id);
      return host ? { ...host } : null;
    },

    async createList(input) {
      // Mesmo efeito do `unique` em lists.share_code
      if ([...lists.values()].some((l) => l.shareCode === input.shareCode)) throw new ShareCodeTakenError();
      const list: List = { ...input, id: randomUUID(), closedAt: null, coverImagePath: null, createdAt: new Date() };
      lists.set(list.id, list);
      return copyList(list);
    },

    async listsOfHost(hostId) {
      // Sem Claims ainda, nenhum Item está Complete (Needed é no mínimo 1)
      return [...lists.values()]
        .filter((l) => l.hostId === hostId)
        .reverse()
        .map((l) => ({ ...copyList(l), itemCount: sortedItems(l.id).length, completeItemCount: 0 }));
    },

    async findList(id) {
      const list = lists.get(id);
      return list ? copyList(list) : null;
    },

    async updateList(id, changes) {
      const list = lists.get(id);
      if (!list) return null;
      const updated: List = { ...list, ...definedOnly(changes) };
      lists.set(id, updated);
      return copyList(updated);
    },

    async deleteList(id) {
      lists.delete(id);
      // Mesmo efeito do `on delete cascade` em items.list_id
      for (const item of [...items.values()]) if (item.listId === id) items.delete(item.id);
    },

    async createItem(input) {
      // Mesmo efeito da FK items.list_id
      if (!lists.has(input.listId)) throw new Error(`List ${input.listId} não existe`);
      const last = sortedItems(input.listId).at(-1);
      const item: Item = {
        ...input,
        id: randomUUID(),
        sortOrder: (last?.sortOrder ?? 0) + 1,
        imagePath: null,
        createdAt: new Date(),
      };
      items.set(item.id, item);
      return copyItem(item);
    },

    async itemsOfList(listId) {
      return sortedItems(listId).map(copyItem);
    },

    async findItem(id) {
      const item = items.get(id);
      return item ? copyItem(item) : null;
    },

    // A proteção dos Claims (Needed >= Claimed) entra junto com os Claims
    async updateItem(id, changes) {
      const item = items.get(id);
      if (!item) return null;
      const updated: Item = { ...item, ...definedOnly(changes) };
      items.set(id, updated);
      return copyItem(updated);
    },

    // Item com Claims não pode ser apagado: a checagem entra junto com os Claims
    async deleteItem(id) {
      items.delete(id);
    },

    // Mesmo efeito da função move_item do banco
    async moveItem(id, direction) {
      const item = items.get(id);
      if (!item) return;
      const siblings = sortedItems(item.listId);
      const other = siblings[siblings.indexOf(item) + direction];
      if (!other) return; // já está na ponta
      [item.sortOrder, other.sortOrder] = [other.sortOrder, item.sortOrder];
    },

    async findListByShareCode(shareCode) {
      const list = [...lists.values()].find((l) => l.shareCode === shareCode);
      return list ? copyList(list) : null;
    },

    // Mesmo efeito da view item_status. Sem Claims ainda: Claimed é 0 e não há chips.
    async itemStatusesOfList(listId) {
      return sortedItems(listId).map((item) => ({ ...copyItem(item), claimed: 0, remaining: item.needed, groups: [] }));
    },

    async setListCover(id, path) {
      const list = lists.get(id);
      if (!list) return null;
      list.coverImagePath = path;
      return copyList(list);
    },

    async setItemImage(id, path) {
      const item = items.get(id);
      if (!item) return null;
      item.imagePath = path;
      return copyItem(item);
    },
  };
}
