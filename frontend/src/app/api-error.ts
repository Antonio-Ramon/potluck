import { HttpErrorResponse } from '@angular/common/http';

// Erro detectado no próprio front, já com a mensagem para o usuário
export class UserError extends Error {}

// Mensagem para mostrar ao usuário: o back-end responde erros como `{ error: "<mensagem em pt-BR>" }`
export function apiErrorMessage(error: unknown, fallback = 'Algo deu errado. Tente de novo.'): string {
  if (error instanceof UserError) return error.message;
  if (error instanceof HttpErrorResponse) {
    const body: unknown = error.error;
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') return body.error;
    if (error.status === 0) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  }
  return fallback;
}
