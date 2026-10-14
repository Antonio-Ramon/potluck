import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';

const MINUTE_MS = 60 * 1000;

// Escritas públicas do Guest: Claim e Reduction
const PUBLIC_WRITE_PATHS = [/^\/api\/public\/lists\/[^/]+\/items\/[^/]+\/claims\/?$/i, /^\/api\/public\/claims\/[^/]+\/reduce\/?$/i];

// Uploads de imagem do Host: capa da List e imagem do Item
const UPLOAD_PATHS = [/^\/api\/lists\/[^/]+\/cover\/?$/i, /^\/api\/items\/[^/]+\/image\/?$/i];

// Rotas que chegam pelo rewrite da Vercel; o resto (o /sse) vem direto no Cloud Run
const VIA_VERCEL = /^\/(api|auth)(\/|$)/i;

const isPublicWrite = (req: Request) => req.method === 'POST' && PUBLIC_WRITE_PATHS.some((p) => p.test(req.path));
const isUpload = (req: Request) => req.method === 'PUT' && UPLOAD_PATHS.some((p) => p.test(req.path));

// Primeiro endereço de um cabeçalho de encaminhamento ("cliente, proxy, ...")
function firstAddress(value: string | undefined): string | undefined {
  return value?.split(',')[0]?.trim() || undefined;
}

// IP do cliente. Nas rotas que passam pela Vercel, o proxy imediato é a Vercel, então o IP real vem
// dos cabeçalhos dela. No /sse, a conexão é direta e vale o `trust proxy` do Cloud Run (req.ip).
// Risco aceito: quem chama o Cloud Run direto consegue falsificar os cabeçalhos da Vercel.
// Os limites são montados no app, então req.path é o caminho completo.
export function clientIp(req: Request): string {
  const ip = VIA_VERCEL.test(req.path)
    ? (firstAddress(req.get('x-vercel-forwarded-for')) ?? firstAddress(req.get('x-real-ip')) ?? req.ip)
    : req.ip;
  return ip ?? req.socket.remoteAddress ?? 'desconhecido';
}

// Agrupa IPv6 pela sub-rede, para um cliente não fugir do limite trocando de endereço
const ipKey = (req: Request) => ipKeyGenerator(clientIp(req));

function limiter(options: Pick<Options, 'limit' | 'windowMs' | 'keyGenerator' | 'skip'> & { error: string }): RequestHandler {
  const { error, ...rest } = options;
  return rateLimit({
    ...rest,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error },
  });
}

// Limites de requisição, contados em memória em cada instância (ver briefing, seção 6.6).
// Precisam vir depois da sessão, porque o limite de uploads é por Host.
export function requestLimits(): RequestHandler[] {
  return [
    // Claims e Reductions públicos: 10 por minuto por IP
    limiter({
      limit: 10,
      windowMs: MINUTE_MS,
      keyGenerator: ipKey,
      skip: (req) => !isPublicWrite(req),
      error: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
    }),
    // Uploads: 20 a cada 10 minutos por Host (sem sessão, pelo IP; a rota responde 401 de todo jeito)
    limiter({
      limit: 20,
      windowMs: 10 * MINUTE_MS,
      keyGenerator: (req) => {
        const hostId = req.session?.hostId;
        return hostId ? `host:${hostId}` : `ip:${ipKey(req)}`;
      },
      skip: (req) => !isUpload(req),
      error: 'Muitas imagens enviadas seguidas. Espere alguns minutos e tente de novo.',
    }),
    // Demais rotas: 120 por minuto por IP
    limiter({
      limit: 120,
      windowMs: MINUTE_MS,
      keyGenerator: ipKey,
      skip: (req) => isPublicWrite(req) || isUpload(req),
      error: 'Muitas requisições seguidas. Espere um pouco e tente de novo.',
    }),
  ];
}
