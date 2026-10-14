import { Router, type RequestHandler } from 'express';
import { Passport, type Strategy } from 'passport';
import { z } from 'zod';
import { currentHost, endSession, requireHost, startSession } from '../auth/session.js';
import type { GoogleProfile, Store } from '../store/store.js';

// Host padrão do login de desenvolvimento
const DEV_HOST = { email: 'dev@potluck.local', name: 'Host de desenvolvimento' };

const devLoginQuery = z.object({
  email: z.email('Informe um e-mail válido.').default(DEV_HOST.email),
  name: z.string().trim().min(1).max(80).default(DEV_HOST.name),
});

// `devLogin`: liga /auth/dev-login, que cria a sessão sem passar pelo Google (só em desenvolvimento).
// `maxListsPerHost`: vai no /api/me, para o front bloquear "Nova lista" no limite.
export function authRouter(
  store: Store,
  googleStrategy: Strategy | null,
  { devLogin, maxListsPerHost }: { devLogin: boolean; maxListsPerHost: number },
) {
  const router = Router();
  // Instância própria do Passport, sem estado global; a sessão é nossa, não do Passport
  const passport = new Passport();
  if (googleStrategy) passport.use('google', googleStrategy);

  // Sem credenciais do Google (só fora de produção), as rotas de login respondem 503
  const requireGoogle: RequestHandler = (_req, res, next) => {
    if (googleStrategy) return next();
    res.status(503).json({ error: 'Login com Google não configurado neste ambiente.' });
  };

  router.get('/auth/google', (req, res, next) => {
    // Sem Google e com o login de desenvolvimento ligado, o botão "Criar minha lista" cai nele
    if (!googleStrategy && devLogin) return res.redirect('/auth/dev-login');
    next();
  }, requireGoogle, (req, res, next) => {
    passport.authenticate('google', { session: false, scope: ['openid', 'email', 'profile'] })(req, res, next);
  });

  router.get('/auth/google/callback', requireGoogle, (req, res, next) => {
    passport.authenticate('google', { session: false }, async (err: unknown, profile: GoogleProfile | false) => {
      try {
        if (err) throw err;
        // Login recusado ou cancelado no Google: volta para a página inicial
        if (!profile) return res.redirect('/');
        startSession(req, await store.upsertHost(profile));
        res.redirect('/minhas-listas');
      } catch (e) {
        next(e);
      }
    })(req, res, next);
  });

  // Login de desenvolvimento: entra como o Host do e-mail informado (ou o padrão), criando-o se preciso.
  // O `sub` leva o prefixo `dev:` para nunca coincidir com o de uma conta Google.
  router.get('/auth/dev-login', async (req, res) => {
    if (!devLogin) {
      res.status(404).json({ error: 'Login de desenvolvimento desligado neste ambiente.' });
      return;
    }
    const parsed = devLoginQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]!.message });
      return;
    }
    const { email, name } = parsed.data;
    startSession(req, await store.upsertHost({ sub: `dev:${email.toLowerCase()}`, email, name, avatarUrl: null }));
    res.redirect('/minhas-listas');
  });

  router.post('/auth/logout', (req, res) => {
    endSession(req);
    res.status(204).end();
  });

  router.get('/api/me', requireHost(store), (_req, res) => {
    const { id, name, email, avatarUrl } = currentHost(res);
    res.json({ id, name, email, avatarUrl, maxLists: maxListsPerHost });
  });

  return router;
}
