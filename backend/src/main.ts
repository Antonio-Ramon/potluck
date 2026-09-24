import { createApp } from './app.js';
import { ConfigError, loadConfig, type StoreConfig } from './config.js';
import { createMemoryStore } from './store/memory.js';
import type { Store } from './store/store.js';

function createStore(config: StoreConfig): Store {
  if (config.driver === 'memory') return createMemoryStore();
  // A implementação Supabase chega na fase do banco de dados
  throw new ConfigError('STORE_DRIVER=supabase ainda não está implementado.');
}

try {
  const config = loadConfig(process.env);
  const app = createApp({ config, store: createStore(config.store) });
  const server = app.listen(config.port, () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : config.port;
    console.log(`Potluck back-end ouvindo na porta ${port}${config.enableApiDocs ? ` (Swagger em /docs)` : ''}`);
  });
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  console.error(err.message);
  process.exit(1);
}
