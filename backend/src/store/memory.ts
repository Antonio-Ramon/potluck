import { randomUUID } from 'node:crypto';
import { ShareCodeTakenError } from '../share-code.js';
import type { Host, List, Store } from './store.js';

// Armazenamento em memória: precisa seguir as mesmas regras do banco real.
export function createMemoryStore(): Store {
  const hosts = new Map<string, Host>();
  // Ordem de inserção = ordem de criação (o Map preserva)
  const lists = new Map<string, List>();

  const copyList = (list: List): List => ({ ...list });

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
      const list: List = { ...input, id: randomUUID(), closedAt: null, createdAt: new Date() };
      lists.set(list.id, list);
      return copyList(list);
    },

    async listsOfHost(hostId) {
      // Items ainda não existem: as contagens chegam com eles
      return [...lists.values()]
        .filter((l) => l.hostId === hostId)
        .reverse()
        .map((l) => ({ ...copyList(l), itemCount: 0, completeItemCount: 0 }));
    },

    async findList(id) {
      const list = lists.get(id);
      return list ? copyList(list) : null;
    },

    async updateList(id, changes) {
      const list = lists.get(id);
      if (!list) return null;
      const defined = Object.entries(changes).filter(([, v]) => v !== undefined);
      const updated: List = { ...list, ...Object.fromEntries(defined) };
      lists.set(id, updated);
      return copyList(updated);
    },

    async deleteList(id) {
      lists.delete(id);
    },
  };
}
