// Ordem do Guest (regra 10): primeiro os Items com Remaining > 0, depois os Complete,
// cada grupo na ordem do Host. Recebe os Items já na ordem do Host e devolve um array novo.
export function inGuestOrder<T extends { remaining: number }>(items: readonly T[]): T[] {
  return [...items.filter((i) => i.remaining > 0), ...items.filter((i) => i.remaining <= 0)];
}
