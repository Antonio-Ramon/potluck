import { TestBed } from '@angular/core/testing';
import type { ClaimGroup } from '../api-types';
import { GuestDeviceService, NAME_KEY, CLAIMS_KEY, isValidGuestName } from './guest-device.service';

function group(claims: { id: string; quantity: number }[]): ClaimGroup {
  return {
    guest_name: 'Maria',
    guest_name_key: 'maria',
    quantity: claims.reduce((sum, c) => sum + c.quantity, 0),
    claims,
  };
}

describe('GuestDeviceService', () => {
  const create = () => TestBed.inject(GuestDeviceService);

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('lê o nome salvo no aparelho e salva o nome novo, já limpo', () => {
    localStorage.setItem(NAME_KEY, 'Maria');
    const device = create();
    expect(device.name()).toBe('Maria');

    device.setName('  Maria   Silva ');
    expect(device.name()).toBe('Maria Silva');
    expect(localStorage.getItem(NAME_KEY)).toBe('Maria Silva');
  });

  it('sem nome salvo, o nome é null', () => {
    expect(create().name()).toBeNull();
  });

  it('guarda os tokens de Cancellation por id do Claim, somando aos que já existiam', () => {
    localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c1: 't1' }));
    const device = create();
    device.saveClaim('c2', 't2');

    expect(device.cancelToken('c1')).toBe('t1');
    expect(device.cancelToken('c2')).toBe('t2');
    expect(device.cancelToken('c3')).toBeNull();
    expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c1: 't1', c2: 't2' });
  });

  it('esquece o token de um Claim apagado (Cancellation)', () => {
    const device = create();
    device.saveClaim('c1', 't1');
    device.saveClaim('c2', 't2');
    device.forgetClaim('c1');

    expect(device.cancelToken('c1')).toBeNull();
    expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c2: 't2' });
  });

  it('ignora tokens corrompidos no localStorage', () => {
    localStorage.setItem(CLAIMS_KEY, 'não é JSON');
    const device = create();
    expect(device.cancelToken('c1')).toBeNull();
    device.saveClaim('c1', 't1');
    expect(device.cancelToken('c1')).toBe('t1');
  });

  it('funciona sem localStorage (leitura e escrita falham): guarda só na memória', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    const device = create();
    expect(device.name()).toBeNull();

    device.setName('Maria');
    device.saveClaim('c1', 't1');
    expect(device.name()).toBe('Maria');
    expect(device.cancelToken('c1')).toBe('t1');
  });

  describe('ownedUnits', () => {
    it('soma só as quantidades dos Claims deste aparelho', () => {
      const device = create();
      device.saveClaim('c1', 't1');
      device.saveClaim('c3', 't3');
      expect(device.ownedUnits(group([{ id: 'c1', quantity: 2 }, { id: 'c2', quantity: 1 }, { id: 'c3', quantity: 3 }]))).toBe(5);
    });

    it('é 0 quando nenhum Claim do chip é deste aparelho', () => {
      const device = create();
      device.saveClaim('outro', 't');
      expect(device.ownedUnits(group([{ id: 'c1', quantity: 2 }]))).toBe(0);
    });
  });

  describe('reduceTarget', () => {
    it('é o Claim mais recente deste aparelho no chip (os Claims vêm do mais antigo para o mais novo)', () => {
      const device = create();
      device.saveClaim('c1', 't1');
      device.saveClaim('c2', 't2');
      expect(device.reduceTarget(group([{ id: 'c1', quantity: 1 }, { id: 'c2', quantity: 2 }, { id: 'c3', quantity: 1 }]))).toEqual({
        id: 'c2',
        quantity: 2,
      });
    });

    it('é null quando nenhum Claim do chip é deste aparelho', () => {
      expect(create().reduceTarget(group([{ id: 'c1', quantity: 1 }]))).toBeNull();
    });
  });

  describe('isValidGuestName', () => {
    it('aceita de 2 a 80 caracteres, sem contar espaços nas pontas nem repetidos', () => {
      expect(isValidGuestName('Al')).toBe(true);
      expect(isValidGuestName(' A ')).toBe(false);
      expect(isValidGuestName('A  ')).toBe(false);
      expect(isValidGuestName('a'.repeat(80))).toBe(true);
      expect(isValidGuestName('a'.repeat(81))).toBe(false);
      // Emoji conta 1 caractere, como no banco
      expect(isValidGuestName('😀😀')).toBe(true);
    });
  });
});
