// Produção (Vercel)
export const environment = {
  production: true,
  // O SSE vai direto ao back-end, sem passar pelo rewrite da Vercel (ADR 0004)
  sseBaseUrl: 'https://potluck-backend-749491126960.southamerica-east1.run.app',
  // E-mail de contato da página de privacidade; vazio = orienta a falar com quem criou a lista
  contactEmail: 'antonio-ramon-dev@outlook.com',
};
