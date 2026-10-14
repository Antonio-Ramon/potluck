import { describe, expect, it } from 'vitest';
import { cleanGuestName, guestNameKey, guestNameLength } from '../src/guest-name.js';

describe('Guest name (regras 16 a 18)', () => {
  it('limpa as pontas e colapsa os espaços, mantendo maiúsculas e acentos', () => {
    expect(cleanGuestName('  José   Silva ')).toBe('José Silva');
    expect(cleanGuestName('Maria\t\nClara')).toBe('Maria Clara');
  });

  it('a chave ignora maiúsculas, acentos e espaços extras', () => {
    expect(guestNameKey('José  Silva')).toBe('jose silva');
    expect(guestNameKey(' jose silva ')).toBe('jose silva');
    expect(guestNameKey('MARIA')).toBe(guestNameKey('maria '));
    expect(guestNameKey('Conceição')).toBe('conceicao');
    expect(guestNameKey('Ângela Müller')).toBe('angela muller');
  });

  it('nomes diferentes têm chaves diferentes', () => {
    expect(guestNameKey('Maria')).not.toBe(guestNameKey('Mario'));
    expect(guestNameKey('Ana Maria')).not.toBe(guestNameKey('AnaMaria'));
  });

  it('o tamanho conta caracteres (code points), como char_length do banco', () => {
    expect(guestNameLength('Ana')).toBe(3);
    expect(guestNameLength('😀')).toBe(1);
    expect(guestNameLength('José 😀')).toBe(6);
  });
});
