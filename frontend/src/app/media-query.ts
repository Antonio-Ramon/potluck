import { DestroyRef, Signal, inject, signal } from '@angular/core';

// Telas largas (≥ lg, 992 px): o editor tem duas colunas e a lateral fixa (documentação, seção 5)
export const WIDE_SCREEN = '(min-width: 992px)';

// Se a media query vale agora, atualizado quando a janela muda. Sem matchMedia (ex.: jsdom), vale `fallback`.
// Chame no contexto de injeção (construtor ou campo de um componente).
export function mediaQuery(query: string, fallback = true): Signal<boolean> {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return signal(fallback).asReadonly();
  const media = window.matchMedia(query);
  const matches = signal(media.matches);
  const update = (event: MediaQueryListEvent) => matches.set(event.matches);
  media.addEventListener('change', update);
  inject(DestroyRef).onDestroy(() => media.removeEventListener('change', update));
  return matches.asReadonly();
}
