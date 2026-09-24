import cookieSession from 'cookie-session';
import type { Request, RequestHandler, Response } from 'express';
import type { Host, Store } from '../store/store.js';

declare global {
  namespace CookieSessionInterfaces {
    interface CookieSessionObject {
      hostId?: string;
    }
  }
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

// Sessão do Host num cookie assinado: não depende da memória do processo (o Cloud Run troca instâncias).
// O cookie sai `secure` sempre que a conexão é HTTPS (produção, via `trust proxy`); em http://localhost, não.
export function sessionMiddleware(secret: string): RequestHandler {
  return cookieSession({ name: 'sid', keys: [secret], httpOnly: true, sameSite: 'lax', maxAge: THIRTY_DAYS_MS });
}

export function startSession(req: Request, host: Host) {
  req.session = { hostId: host.id };
}

export function endSession(req: Request) {
  req.session = null;
}

// Guarda das rotas de Host: exige sessão de um Host que ainda existe.
export function requireHost(store: Store): RequestHandler {
  return async (req, res, next) => {
    const hostId = req.session?.hostId;
    const host = hostId ? await store.findHost(hostId) : null;
    if (!host) {
      res.status(401).json({ error: 'Entre com sua conta Google para continuar.' });
      return;
    }
    res.locals.host = host;
    next();
  };
}

// O Host da sessão, em rotas protegidas por requireHost.
export function currentHost(res: Response): Host {
  const host = res.locals.host as Host | undefined;
  if (!host) throw new Error('currentHost chamado fora de requireHost');
  return host;
}

