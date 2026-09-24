import express from 'express';
import swaggerUi from 'swagger-ui-express';
import type { Config } from './config.js';
import { openApiDocument } from './openapi.js';
import type { Store } from './store/store.js';

export interface AppDeps {
  config: Config;
  store: Store;
}

export function createApp({ config }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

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
