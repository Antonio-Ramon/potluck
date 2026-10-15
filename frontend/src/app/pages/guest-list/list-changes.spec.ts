import type { ClaimGroup, ItemStatus, PublicList } from '../../api-types';
import { changedItems, grownChips, hostMessageLegend, splitChipKey } from './list-changes';

function group(name: string, quantity: number): ClaimGroup {
  const key = name.toLowerCase();
  return {
    guest_name: name,
    guest_name_key: key,
    quantity,
    claims: [{ id: `${key}-${quantity}`, quantity }],
  };
}

function item(id: string, overrides: Partial<ItemStatus> = {}): ItemStatus {
  return {
    id,
    list_id: 'l1',
    name: `Item ${id}`,
    description: null,
    image_url: null,
    quantity_needed: 3,
    quantity_claimed: 0,
    quantity_remaining: 3,
    sort_order: 1,
    groups: [],
    ...overrides,
  };
}

function list(items: ItemStatus[]): PublicList {
  return {
    title: 'Chá',
    event_at: null,
    location: null,
    message: null,
    cover_url: null,
    closed: false,
    items,
  };
}

describe('changedItems', () => {
  it('aponta os Items alterados e os novos, não os iguais', () => {
    const before = list([item('a'), item('b')]);
    const after = list([item('a'), item('b', { quantity_claimed: 1, quantity_remaining: 2, groups: [group('Maria', 1)] }), item('c')]);
    expect(changedItems(before, after)).toEqual(['b', 'c']);
  });

  it('reordenar não conta como mudança', () => {
    const before = list([item('a', { sort_order: 1 }), item('b', { sort_order: 2 })]);
    const after = list([item('b', { sort_order: 1 }), item('a', { sort_order: 2 })]);
    expect(changedItems(before, after)).toEqual([]);
  });
});

describe('grownChips', () => {
  it('chips novos ou aumentados, sem os que diminuíram nem os de Items novos', () => {
    const before = list([item('a', { groups: [group('Maria', 2), group('José', 1)] })]);
    const after = list([
      item('a', { groups: [group('Maria', 1), group('José', 2), group('Carla', 1)] }),
      item('b', { groups: [group('Pedro', 1)] }),
    ]);
    expect(grownChips(before, after)).toEqual(['a/josé', 'a/carla']);
    expect(splitChipKey('a/josé')).toEqual(['a', 'josé']);
  });
});

describe('hostMessageLegend', () => {
  it('usa o nome que vem depois de "da/do/das/dos" no título', () => {
    expect(hostMessageLegend('Chá de casa nova da Ana e do Lucas')).toBe('Recado da Ana e do Lucas');
    expect(hostMessageLegend('Lista do Theo')).toBe('Recado do Theo');
  });

  it('sem nome no título, "Recado do anfitrião"', () => {
    expect(hostMessageLegend('Chá de casa nova')).toBe('Recado do anfitrião');
  });
});
