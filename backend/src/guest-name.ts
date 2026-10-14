// Guest name (regras 16 a 18), como no banco: o nome gravado e a chave do agrupamento.

// Nome gravado: sem espaços nas pontas e com os espaços repetidos colapsados.
// Mesmo efeito de regexp_replace(trim(p_guest_name), '\s+', ' ', 'g') em claim_item.
export function cleanGuestName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

// Chave do chip: o nome limpo, sem acento e minúsculo ("José  Silva" -> "jose silva").
// Mesmo efeito da função guest_name_key do banco (unaccent + lower).
export function guestNameKey(name: string): string {
  return cleanGuestName(name)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

// Tamanho em caracteres (code points), como char_length do banco: um emoji conta 1,
// e não 2 como em string.length (unidades UTF-16).
export function guestNameLength(name: string): number {
  return [...name].length;
}
