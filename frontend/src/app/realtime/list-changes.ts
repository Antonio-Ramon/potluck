import type { ClaimGroup, ItemStatus, PublicList } from '../api-types';

// O que mudou entre dois estados da List, para os realces do tempo real (documentação, seção 4).
// Usado pela tela do Guest e pelo editor do Host.

// Só os Items contam: o editor compara a lista dele, na ordem do Host
type ListItems = Pick<PublicList, 'items'>;

// O que o Guest vê de um Item (a ordem não conta: reordenar não realça)
function snapshot(item: ItemStatus): string {
  return JSON.stringify([
    item.name,
    item.description,
    item.image_url,
    item.quantity_needed,
    item.quantity_claimed,
    item.groups.map((group) => [group.guest_name_key, group.guest_name, group.quantity]),
  ]);
}

// Items novos ou alterados (pl-flash no card)
export function changedItems(before: ListItems, after: ListItems): string[] {
  const previous = new Map(before.items.map((item) => [item.id, snapshot(item)]));
  return after.items.filter((item) => previous.get(item.id) !== snapshot(item)).map((item) => item.id);
}

const SEPARATOR = '/';

export function chipKey(itemId: string, group: ClaimGroup): string {
  return `${itemId}${SEPARATOR}${group.guest_name_key}`;
}

// [itemId, guest_name_key]
export function splitChipKey(key: string): [string, string] {
  const at = key.indexOf(SEPARATOR);
  return [key.slice(0, at), key.slice(at + 1)];
}

// Chips novos ou com mais unidades (pl-pop), como "itemId/guest_name_key". Num Item novo não conta:
// o card inteiro já aparece.
export function grownChips(before: ListItems, after: ListItems): string[] {
  const previous = new Map(before.items.map((item) => [item.id, item]));
  const grown: string[] = [];
  for (const item of after.items) {
    const old = previous.get(item.id);
    if (!old) continue;
    for (const group of item.groups) {
      const was = old.groups.find((g) => g.guest_name_key === group.guest_name_key);
      if (!was || group.quantity > was.quantity) grown.push(chipKey(item.id, group));
    }
  }
  return grown;
}

// Legenda do recado do Host a partir do título: "Chá de casa nova da Ana e do Lucas" → "Recado da Ana e do Lucas".
// A rota pública não traz o nome do Host; sem "da/do/das/dos" no título, fica "Recado do anfitrião".
export function hostMessageLegend(title: string): string {
  const match = /\s(d[ao]s?)\s+(\S.*)$/i.exec(title.trim());
  return match ? `Recado ${match[1]!.toLowerCase()} ${match[2]}` : 'Recado do anfitrião';
}
