// Formatos da API pública e do SSE (snake_case), compartilhados com o back-end pelo workspace `shared`.
// As rotas do Host usam camelCase e têm os tipos nos próprios serviços (briefing, seção 6.3).
export type { ClaimGroup, ClaimRef, ItemStatus, PublicList } from '@potluck/shared';
