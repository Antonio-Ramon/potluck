import { describe, expect, it } from 'vitest';
import { inGuestOrder } from '../src/guest-order.js';

// Items já na ordem do Host
const items = (...remaining: number[]) => remaining.map((r, i) => ({ name: `Item ${i + 1}`, remaining: r }));

describe('ordem do Guest (regra 10)', () => {
  it('Items com Remaining > 0 primeiro, depois os Complete, cada grupo na ordem do Host', () => {
    const ordered = inGuestOrder(items(0, 2, 0, 1, 3));
    expect(ordered.map((i) => i.name)).toEqual(['Item 2', 'Item 4', 'Item 5', 'Item 1', 'Item 3']);
  });

  it('sem Items Complete, mantém a ordem do Host', () => {
    expect(inGuestOrder(items(1, 2, 3)).map((i) => i.name)).toEqual(['Item 1', 'Item 2', 'Item 3']);
  });

  it('não altera o array recebido', () => {
    const input = items(0, 1);
    inGuestOrder(input);
    expect(input.map((i) => i.name)).toEqual(['Item 1', 'Item 2']);
  });

  it('lista vazia', () => {
    expect(inGuestOrder([])).toEqual([]);
  });
});
