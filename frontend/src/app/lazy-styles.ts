// Folhas de estilo globais carregadas sob demanda, fora do bundle inicial (angular.json: `inject: false`).
// Cada uma entra uma vez só no <head>, depois do styles.css, e a rota espera ela carregar para a tela
// não abrir sem estilo. Se falhar (rede), a tela abre assim mesmo e a próxima navegação tenta de novo.
const loading = new Map<string, Promise<void>>();

export function loadStylesheet(href: string): Promise<void> {
  let done = loading.get(href);
  if (!done) {
    done = new Promise<void>((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = () => resolve();
      link.onerror = () => {
        link.remove();
        loading.delete(href);
        resolve();
      };
      document.head.appendChild(link);
    });
    loading.set(href, done);
  }
  return done;
}
