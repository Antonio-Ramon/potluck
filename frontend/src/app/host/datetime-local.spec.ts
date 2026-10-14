import { fromLocalInput, toLocalInput } from './datetime-local';

describe('data e hora do <input type="datetime-local">', () => {
  it('ida e volta mantém o mesmo instante', () => {
    const iso = new Date(2026, 10, 20, 19, 0).toISOString();
    expect(toLocalInput(iso)).toBe('2026-11-20T19:00');
    expect(fromLocalInput('2026-11-20T19:00')).toBe(iso);
  });

  it('sem data vira campo vazio, e campo vazio vira sem data', () => {
    expect(toLocalInput(null)).toBe('');
    expect(fromLocalInput('')).toBeNull();
  });

  it('valor inválido é tratado como sem data', () => {
    expect(toLocalInput('amanhã')).toBe('');
    expect(fromLocalInput('amanhã')).toBeNull();
  });
});
