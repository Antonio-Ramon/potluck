import { randomInt } from 'node:crypto';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const LENGTH = 16;
// Com 36^16 combinações, colidir várias vezes seguidas indica defeito, não azar
const MAX_ATTEMPTS = 5;

// O código já pertence a outra List (o store lança ao violar o `unique`)
export class ShareCodeTakenError extends Error {
  constructor() {
    super('Share code já em uso');
  }
}

// Código do Share link: 16 caracteres de [a-z0-9], com randomInt para não ter viés.
export function generateShareCode(): string {
  let code = '';
  for (let i = 0; i < LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

// Executa `save` com um código novo, gerando outro sempre que o anterior já estiver em uso.
export async function withFreshShareCode<T>(save: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save(generateShareCode());
    } catch (e) {
      if (!(e instanceof ShareCodeTakenError) || attempt >= MAX_ATTEMPTS) throw e;
    }
  }
}
