// Produção (Vercel). A URL do Cloud Run entra no deploy (issue #27).
export const environment = {
  production: true,
  // O SSE vai direto ao back-end, sem passar pelo rewrite da Vercel (ADR 0004)
  sseBaseUrl: '',
  // E-mail de contato da página de privacidade; vazio = orienta a falar com quem criou a lista
  contactEmail: 'antonio-ramon-dev@outlook.com',
};
