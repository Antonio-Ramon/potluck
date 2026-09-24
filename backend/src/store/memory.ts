import { randomUUID } from 'node:crypto';
import type { Host, Store } from './store.js';

// Armazenamento em memória: precisa seguir as mesmas regras do banco real.
export function createMemoryStore(): Store {
  const hosts = new Map<string, Host>();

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
  };
}
