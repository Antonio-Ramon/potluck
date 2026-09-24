import type { RequestHandler } from 'express';

const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

// Defesa extra contra CSRF, além do SameSite: escritas só vêm da origem pública do app.
// `allowOwnOrigin` aceita também a origem do próprio back-end, para testar escritas pelo Swagger em desenvolvimento.
export function requireSameOrigin(publicBaseUrl: string, { allowOwnOrigin }: { allowOwnOrigin: boolean }): RequestHandler {
  return (req, res, next) => {
    if (!WRITE_METHODS.has(req.method)) return next();
    const origin = req.get('Origin');
    const ownOrigin = `${req.protocol}://${req.get('Host')}`;
    if (origin === publicBaseUrl || (allowOwnOrigin && origin === ownOrigin)) return next();
    res.status(403).json({ error: 'Requisição recusada: origem não permitida.' });
  };
}
