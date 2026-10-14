import { describe, expect, it } from 'vitest';
import { ShareCodeTakenError, generateShareCode, withFreshShareCode } from '../src/share-code.js';

describe('Share code', () => {
  it('tem 16 caracteres de [a-z0-9]', () => {
    for (let i = 0; i < 50; i++) expect(generateShareCode()).toMatch(/^[a-z0-9]{16}$/);
  });

  it('em caso de colisão, tenta de novo com outro código', async () => {
    const tried: string[] = [];
    const result = await withFreshShareCode(async (code) => {
      tried.push(code);
      if (tried.length < 3) throw new ShareCodeTakenError();
      return code;
    });

    expect(tried).toHaveLength(3);
    expect(new Set(tried).size).toBe(3);
    expect(result).toBe(tried[2]);
  });

  it('não engole outros erros', async () => {
    await expect(withFreshShareCode(async () => { throw new Error('banco fora do ar'); })).rejects.toThrow('banco fora do ar');
  });

  it('desiste depois de muitas colisões seguidas', async () => {
    let attempts = 0;
    await expect(
      withFreshShareCode(async () => {
        attempts++;
        throw new ShareCodeTakenError();
      }),
    ).rejects.toBeInstanceOf(ShareCodeTakenError);
    expect(attempts).toBeGreaterThan(1);
    expect(attempts).toBeLessThanOrEqual(10);
  });
});
