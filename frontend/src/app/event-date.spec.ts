import { longEventDate, shortEventDate } from './event-date';

// Datas montadas no fuso local, como o aparelho mostra
const local = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

describe('shortEventDate', () => {
  it('hora cheia sai sem minutos: "Sáb, 15 de nov · 16h"', () => {
    expect(shortEventDate(local(2025, 11, 15, 16))).toBe('Sáb, 15 de nov · 16h');
  });

  it('com minutos: "Dom, 7 de dez · 11h05"', () => {
    expect(shortEventDate(local(2025, 12, 7, 11, 5))).toBe('Dom, 7 de dez · 11h05');
  });

  it('meia-noite: "Sex, 9 de jan · 0h"', () => {
    expect(shortEventDate(local(2026, 1, 9, 0))).toBe('Sex, 9 de jan · 0h');
  });
});

describe('longEventDate', () => {
  it('hora cheia: "Sábado, 15 de novembro às 16h"', () => {
    expect(longEventDate(local(2025, 11, 15, 16))).toBe('Sábado, 15 de novembro às 16h');
  });

  it('com minutos e dia de semana composto: "Terça-feira, 3 de março às 19h30"', () => {
    expect(longEventDate(local(2026, 3, 3, 19, 30))).toBe('Terça-feira, 3 de março às 19h30');
  });
});
