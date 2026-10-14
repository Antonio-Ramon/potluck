// Desenvolvimento local: `ng serve` em :4200 repassa /api e /auth ao back-end em :3000 (proxy.conf.json)
export const environment = {
  production: false,
  sseBaseUrl: 'http://localhost:3000',
  contactEmail: '',
};
