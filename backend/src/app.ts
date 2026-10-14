import express from 'express';
import type { Strategy } from 'passport';
import swaggerUi from 'swagger-ui-express';
import { requireSameOrigin } from './auth/origin.js';
import { sessionMiddleware } from './auth/session.js';
import type { Config } from './config.js';
import { isMemoryImageStorage, memoryImagesRouter } from './images/memory.js';
import type { ImageStorage } from './images/storage.js';
import { openApiDocument } from './openapi.js';
import { publicListLoader } from './public-list.js';
import { requestLimits } from './rate-limit.js';
import { DEFAULT_REALTIME_TIMINGS, createRealtime, type RealtimeTimings } from './realtime.js';
import { authRouter } from './routes/auth.js';
import { hostRouter } from './routes/host.js';
import { publicRouter } from './routes/public.js';
import { sseRouter } from './routes/sse.js';
import type { Store } from './store/store.js';

export interface AppDeps {
  config: Config;
  store: Store;
  // Estratégia do Passport chamada 'google': a real em produção, uma simulada nos testes; null se não configurada
  googleStrategy: Strategy | null;
  // Arquivos de imagem (capas e Items): em memória por enquanto, Supabase Storage na fase do banco
  images: ImageStorage;
  // Debounce e ping do SSE; os testes encurtam. Padrão: 200 ms e 25 s
  realtimeTimings?: Partial<RealtimeTimings>;
}

export function createApp({ config, store, googleStrategy, images, realtimeTimings }: AppDeps) {
  const timings = { ...DEFAULT_REALTIME_TIMINGS, ...realtimeTimings };
  const loadPublicList = publicListLoader(store, images);
  const realtime = createRealtime(store, loadPublicList, timings);

  const app = express();
  app.disable('x-powered-by');
  // Confia só no proxy imediato (o front do Cloud Run), que informa o protocolo original
  app.set('trust proxy', 1);
  // Só desenvolvimento: imagens em memória servidas pelo próprio back-end. Fica antes dos limites,
  // porque uma List com muitas imagens estouraria o limite geral numa só carga da página.
  if (!config.production && isMemoryImageStorage(images)) app.use(memoryImagesRouter(images));
  app.use(requireSameOrigin(config.publicBaseUrl, { allowOwnOrigin: config.enableApiDocs && !config.production }));
  app.use(express.json());
  app.use(sessionMiddleware(config.sessionSecret));
  app.use(requestLimits());

  // Defesa extra: mesmo com a flag, o login de desenvolvimento nunca vale em produção
  app.use(
    authRouter(store, googleStrategy, {
      devLogin: config.devLogin && !config.production,
      maxListsPerHost: config.maxListsPerHost,
    }),
  );
  app.use(hostRouter(store, config, images));
  app.use(publicRouter(store, loadPublicList));
  app.use(sseRouter(store, realtime, { corsOrigin: config.corsOrigin, pingMs: timings.pingMs }));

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
