import { Injectable, signal } from '@angular/core';
import type { ClaimGroup, ClaimRef } from '../api-types';

// Chaves no localStorage (briefing, seção 7)
export const NAME_KEY = 'casa-nova:guest-name';
export const CLAIMS_KEY = 'casa-nova:claims';

// Guest name como o back-end grava: sem espaços nas pontas e com os repetidos colapsados
export function cleanGuestName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

// Regra 18: de 2 a 80 caracteres, contados em code points como o char_length do banco
export function isValidGuestName(name: string): boolean {
  const length = [...cleanGuestName(name)].length;
  return length >= 2 && length <= 80;
}

// O que este aparelho sabe do Guest: o nome (vale para todas as Lists) e os tokens de
// Cancellation dos Claims que ele fez. O localStorage pode faltar (modo privado, bloqueado):
// toda leitura e escrita fica em try/catch, e a memória vale pelo menos até fechar a página.
@Injectable({ providedIn: 'root' })
export class GuestDeviceService {
  private readonly current = signal<string | null>(read(NAME_KEY));
  readonly name = this.current.asReadonly();

  // { [claimId]: cancelToken }
  private readonly tokens: Record<string, string> = readTokens();

  setName(name: string) {
    const clean = cleanGuestName(name);
    this.current.set(clean);
    write(NAME_KEY, clean);
  }

  saveClaim(claimId: string, cancelToken: string) {
    this.tokens[claimId] = cancelToken;
    write(CLAIMS_KEY, JSON.stringify(this.tokens));
  }

  // Claim apagado (Cancellation): o token não serve mais
  forgetClaim(claimId: string) {
    delete this.tokens[claimId];
    write(CLAIMS_KEY, JSON.stringify(this.tokens));
  }

  cancelToken(claimId: string): string | null {
    return Object.hasOwn(this.tokens, claimId) ? this.tokens[claimId]! : null;
  }

  // Unidades do chip que este aparelho criou (só essas ele pode reduzir; regra 21)
  ownedUnits(group: ClaimGroup): number {
    return group.claims.filter((c) => this.cancelToken(c.id) !== null).reduce((sum, c) => sum + c.quantity, 0);
  }

  // Claim que o "−1"/"Desfazer" reduz: o mais recente deste aparelho no chip (regra 20).
  // Os Claims do chip vêm do mais antigo para o mais novo.
  reduceTarget(group: ClaimGroup): ClaimRef | null {
    return [...group.claims].reverse().find((c) => this.cancelToken(c.id) !== null) ?? null;
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sem localStorage: fica só na memória
  }
}

function readTokens(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(read(CLAIMS_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return {};
  }
}
