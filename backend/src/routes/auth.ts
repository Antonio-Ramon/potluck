import { Router, type RequestHandler } from 'express';
import { Passport, type Strategy } from 'passport';
import { currentHost, endSession, requireHost, startSession } from '../auth/session.js';
import type { GoogleProfile, Store } from '../store/store.js';

export function authRouter(store: Store, googleStrategy: Strategy | null) {
  const router = Router();
  // Instância própria do Passport, sem estado global; a sessão é nossa, não do Passport
  const passport = new Passport();
  if (googleStrategy) passport.use('google', googleStrategy);

  // Sem credenciais do Google (só fora de produção), as rotas de login respondem 503
  const requireGoogle: RequestHandler = (_req, res, next) => {
    if (googleStrategy) return next();
    res.status(503).json({ error: 'Login com Google não configurado neste ambiente.' });
  };

  router.get('/auth/google', requireGoogle, (req, res, next) => {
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

  router.post('/auth/logout', (req, res) => {
    endSession(req);
    res.status(204).end();
  });

  router.get('/api/me', requireHost(store), (_req, res) => {
    const { id, name, email, avatarUrl } = currentHost(res);
    res.json({ id, name, email, avatarUrl });
  });

  return router;
}
