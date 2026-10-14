import express from 'express';
import type { Strategy } from 'passport';
import swaggerUi from 'swagger-ui-express';
import { requireSameOrigin } from './auth/origin.js';
import { sessionMiddleware } from './auth/session.js';
import type { Config } from './config.js';
import type { ImageStorage } from './images/storage.js';
import { openApiDocument } from './openapi.js';
import { requestLimits } from './rate-limit.js';
import { authRouter } from './routes/auth.js';
import { hostRouter } from './routes/host.js';
import { publicRouter } from './routes/public.js';
import type { Store } from './store/store.js';

export interface AppDeps {
  config: Config;
  store: Store;
  // Estratégia do Passport chamada 'google': a real em produção, uma simulada nos testes; null se não configurada
  googleStrategy: Strategy | null;
  // Arquivos de imagem (capas e Items): em memória por enquanto, Supabase Storage na fase do banco
  images: ImageStorage;
}

export function createApp({ config, store, googleStrategy, images }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  // Confia só no proxy imediato (o front do Cloud Run), que informa o protocolo original
  app.set('trust proxy', 1);
  app.use(requireSameOrigin(config.publicBaseUrl, { allowOwnOrigin: config.enableApiDocs && !config.production }));
  app.use(express.json());
  app.use(sessionMiddleware(config.sessionSecret));
  app.use(requestLimits());

  app.use(authRouter(store, googleStrategy));
  app.use(hostRouter(store, config, images));
  app.use(publicRouter(store, images));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  if (config.enableApiDocs) {
    app.get('/docs/openapi.json', (_req, res) => {
      res.json(openApiDocument);
    });
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));
  }

  return app;
}
