import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SessionService } from './session.service';

// Falha ao consultar a sessão conta como "sem sessão": a página inicial continua acessível
async function currentHost() {
  try {
    return await inject(SessionService).load();
  } catch {
    return null;
  }
}

// Rotas do Host: sem sessão, volta para a página inicial
export const hostGuard: CanActivateFn = async () => {
  const router = inject(Router);
  return (await currentHost()) ? true : router.createUrlTree(['/']);
};

// Página inicial: quem já está logado vai direto para "Minhas listas"
export const landingGuard: CanActivateFn = async () => {
  const router = inject(Router);
  return (await currentHost()) ? router.createUrlTree(['/minhas-listas']) : true;
};
