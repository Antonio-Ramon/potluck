import { randomUUID } from 'node:crypto';
import { ShareCodeTakenError } from '../share-code.js';
import type { Claim, Host, Item, List, ListChangeListener, Store } from './store.js';
import { cleanGuestName, guestNameKey, guestNameLength } from '../guest-name.js';
import {
  ClaimNotFoundError,
  ClaimNotYoursError,
  ClaimsProtectedError,
  ItemNotFoundError,
  ListClosedError,
  QuantityUnavailableError,
} from './errors.js';
import type { ClaimGroup, ItemStatus } from './store.js';

// Linha da tabela claims: o Claim com o hash do token de Cancellation
interface ClaimRow extends Claim {
  cancelTokenHash: string;
}

// Armazenamento em memória: precisa seguir as mesmas regras do banco real.
export function createMemoryStore(): Store {
  const hosts = new Map<string, Host>();
  // Ordem de inserção = ordem de criação (o Map preserva)
  const lists = new Map<string, List>();
  const items = new Map<string, Item>();
  // Ordem de inserção = ordem de criação, que desempata Claims feitos no mesmo milissegundo
  const claims = new Map<string, ClaimRow>();
  // Feed de mudanças: o papel do Realtime do Supabase, que avisa cada linha gravada em lists, items e claims
  const listeners = new Set<ListChangeListener>();
  // A gravação já aconteceu: um ouvinte com erro não pode desfazê-la nem impedir os outros
  const changed = (listId: string) => {
    for (const listener of [...listeners]) {
      try {
        listener(listId);
      } catch (error) {
        console.error('Erro ao avisar mudança na List', listId, error);
      }
    }
  };

  const copyList = (list: List): List => ({ ...list });
  const copyItem = (item: Item): Item => ({ ...item });

  // Items da List na ordem do Host (sort_order crescente), sem copiar
  const sortedItems = (listId: string) =>
    [...items.values()].filter((i) => i.listId === listId).sort((a, b) => a.sortOrder - b.sortOrder);

  // Claims do Item, do mais antigo para o mais novo, e a soma deles (Claimed)
  const claimsOf = (itemId: string) => [...claims.values()].filter((c) => c.itemId === itemId);
  const claimedOf = (itemId: string) => claimsOf(itemId).reduce((sum, c) => sum + c.quantity, 0);

  // Mesmo efeito da view item_status: Claimed, Remaining e os chips agrupados por Guest name
  const statusOf = (item: Item): ItemStatus => {
    const groups = new Map<string, ClaimGroup>();
    for (const claim of claimsOf(item.id)) {
      let group = groups.get(claim.guestNameKey);
      if (!group) {
        // O primeiro Claim do grupo dá o nome do chip e a posição dele
        group = { guestName: claim.guestName, guestNameKey: claim.guestNameKey, quantity: 0, claims: [] };
        groups.set(claim.guestNameKey, group);
      }
      group.quantity += claim.quantity;
      group.claims.push({ id: claim.id, quantity: claim.quantity });
    }
    const claimed = claimedOf(item.id);
    return { ...copyItem(item), claimed, remaining: item.needed - claimed, groups: [...groups.values()] };
  };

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

    async deleteHost(id) {
      hosts.delete(id);
      // Mesmo efeito do `on delete cascade` em lists.host_id: cada List sai como no deleteList (Items e Claims juntos)
      for (const list of [...lists.values()]) if (list.hostId === id) await this.deleteList(list.id);
    },

    async createList(input) {
      // Mesmo efeito do `unique` em lists.share_code
      if ([...lists.values()].some((l) => l.shareCode === input.shareCode)) throw new ShareCodeTakenError();
      const list: List = { ...input, id: randomUUID(), closedAt: null, coverImagePath: null, createdAt: new Date() };
      lists.set(list.id, list);
      changed(list.id);
      return copyList(list);
    },

    async listsOfHost(hostId) {
      return [...lists.values()]
        .filter((l) => l.hostId === hostId)
        .reverse()
        .map((l) => {
          const listItems = sortedItems(l.id);
          // Complete: Remaining = 0
          const completeItemCount = listItems.filter((i) => claimedOf(i.id) >= i.needed).length;
          // Guests: Guest names distintos (pela chave do chip) entre os Claims da List
          const guestKeys = new Set(listItems.flatMap((i) => claimsOf(i.id).map((c) => c.guestNameKey)));
          return { ...copyList(l), itemCount: listItems.length, completeItemCount, guestCount: guestKeys.size };
        });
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
      changed(id);
      return copyList(updated);
    },

    async deleteList(id) {
      if (!lists.delete(id)) return;
      // Mesmo efeito do `on delete cascade` em items.list_id
      for (const item of [...items.values()]) if (item.listId === id) items.delete(item.id);
      // Mesmo efeito do `on delete cascade` em claims.list_id
      for (const claim of [...claims.values()]) if (claim.listId === id) claims.delete(claim.id);
      changed(id);
    },

    // Mesmo efeito de `update lists set closed_at = case when closed then coalesce(closed_at, now()) end`
    async setListClosed(id, closed) {
      const list = lists.get(id);
      if (!list) return null;
      list.closedAt = closed ? (list.closedAt ?? new Date()) : null;
      changed(id);
      return copyList(list);
    },

    async changeShareCode(id, shareCode) {
      const list = lists.get(id);
      if (!list) return null;
      // Mesmo efeito do check em lists.share_code
      if (!/^[a-z0-9]{16}$/.test(shareCode)) throw new Error('O Share code precisa ter 16 caracteres de [a-z0-9]');
      // Mesmo efeito do `unique` em lists.share_code
      if ([...lists.values()].some((l) => l.id !== id && l.shareCode === shareCode)) throw new ShareCodeTakenError();
      list.shareCode = shareCode;
      changed(id);
      return copyList(list);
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
      changed(item.listId);
      return copyItem(item);
    },

    async itemsOfList(listId) {
      return sortedItems(listId).map(copyItem);
    },

    async findItem(id) {
      const item = items.get(id);
      return item ? copyItem(item) : null;
    },

    async updateItem(id, changes) {
      const item = items.get(id);
      if (!item) return null;
      // Mesmo efeito do trigger items_guard_needed: o Needed só desce até o Claimed
      if (changes.needed !== undefined && changes.needed < item.needed) {
        const claimed = claimedOf(id);
        if (changes.needed < claimed) throw new ClaimsProtectedError(claimed);
      }
      const updated: Item = { ...item, ...definedOnly(changes) };
      items.set(id, updated);
      changed(updated.listId);
      return copyItem(updated);
    },

    async deleteItem(id) {
      // Mesmo efeito da FK claims.item_id: Item com Claims não pode ser apagado
      const claimed = claimedOf(id);
      if (claimed > 0) throw new ClaimsProtectedError(claimed);
      const item = items.get(id);
      if (!item) return;
      items.delete(id);
      changed(item.listId);
    },

    // Mesmo efeito da função move_item do banco
    async moveItem(id, direction) {
      const item = items.get(id);
      if (!item) return;
      const siblings = sortedItems(item.listId);
      const other = siblings[siblings.indexOf(item) + direction];
      if (!other) return; // já está na ponta
      [item.sortOrder, other.sortOrder] = [other.sortOrder, item.sortOrder];
      changed(item.listId);
    },

    async findListByShareCode(shareCode) {
      const list = [...lists.values()].find((l) => l.shareCode === shareCode);
      return list ? copyList(list) : null;
    },

    async itemStatusesOfList(listId) {
      return sortedItems(listId).map(statusOf);
    },

    // Mesmo efeito da função claim_item. Sem nenhum await entre conferir e gravar,
    // dois Claims simultâneos não se intercalam (o papel do `for update` no banco).
    async claimItem({ listId, itemId, guestName, quantity, cancelTokenHash }) {
      const item = items.get(itemId);
      if (!item || item.listId !== listId) throw new ItemNotFoundError();
      if (lists.get(listId)?.closedAt) throw new ListClosedError();
      const remaining = item.needed - claimedOf(itemId);
      if (quantity < 1 || quantity > remaining) throw new QuantityUnavailableError(remaining);
      const name = cleanGuestName(guestName);
      // Mesmo efeito dos checks em claims.guest_name (char_length) e claims.quantity (int)
      const nameLength = guestNameLength(name);
      if (nameLength < 2 || nameLength > 80) throw new Error('O Guest name precisa ter de 2 a 80 caracteres');
      if (!Number.isInteger(quantity)) throw new Error('A quantidade do Claim precisa ser inteira');
      const claim: ClaimRow = {
        id: randomUUID(),
        listId,
        itemId,
        guestName: name,
        guestNameKey: guestNameKey(guestName),
        quantity,
        cancelTokenHash,
        createdAt: new Date(),
      };
      claims.set(claim.id, claim);
      changed(listId);
      return claim.id;
    },

    async findClaim(id) {
      const row = claims.get(id);
      if (!row) return null;
      // O hash do token não sai do Store
      const { cancelTokenHash: _hash, ...claim } = row;
      return claim;
    },

    // Mesmo efeito da função reduce_claim. Sem nenhum await entre conferir e gravar,
    // duas Reductions simultâneas não se intercalam (o papel do `for update` no banco).
    async reduceClaim({ claimId, cancelTokenHash, asHost }) {
      const claim = claims.get(claimId);
      if (!claim) throw new ClaimNotFoundError();
      if (!asHost) {
        if (cancelTokenHash === null || claim.cancelTokenHash !== cancelTokenHash) throw new ClaimNotYoursError();
        if (lists.get(claim.listId)?.closedAt) throw new ListClosedError();
      }
      if (claim.quantity > 1) claim.quantity -= 1;
      else claims.delete(claimId);
      changed(claim.listId);
    },

    async setListCover(id, path) {
      const list = lists.get(id);
      if (!list) return null;
      list.coverImagePath = path;
      changed(id);
      return copyList(list);
    },

    async setItemImage(id, path) {
      const item = items.get(id);
      if (!item) return null;
      item.imagePath = path;
      changed(item.listId);
      return copyItem(item);
    },

    subscribeToChanges(listener) {
      // Embrulha para a mesma função poder assinar duas vezes e cancelar cada assinatura em separado
      const subscription: ListChangeListener = (listId) => listener(listId);
      listeners.add(subscription);
      return () => listeners.delete(subscription);
    },

    // Em memória, o feed não depende de conexão
    async changeFeedReady() {},
  };
}
