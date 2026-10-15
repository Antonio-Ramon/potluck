import { createApp } from './app.js';
import { createGoogleStrategy } from './auth/google.js';
import { ConfigError, loadConfig, type StoreConfig } from './config.js';
import { createMemoryImageStorage } from './images/memory.js';
import type { ImageStorage } from './images/storage.js';
import { createSupabaseImageStorage } from './images/supabase.js';
import { createMemoryStore } from './store/memory.js';
import type { Store } from './store/store.js';
import { createSupabaseStore } from './store/supabase.js';

function createStore(config: StoreConfig): Store {
  if (config.driver === 'memory') return createMemoryStore();
  return createSupabaseStore({ url: config.url, secretKey: config.secretKey });
}

// As imagens seguem o Store: com o Supabase, o bucket `images`; em memória, somem quando o processo
// reinicia e são servidas em /dev/images fora de produção
function createImageStorage(config: StoreConfig): ImageStorage {
  if (config.driver === 'memory') return createMemoryImageStorage();
  return createSupabaseImageStorage({ url: config.url, secretKey: config.secretKey });
}

try {
  const config = loadConfig(process.env);
  const googleStrategy = config.google ? createGoogleStrategy(config.google, config.publicBaseUrl) : null;
  if (!googleStrategy) console.warn('GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET ausentes: o login com Google fica desligado.');
  const app = createApp({
    config,
    store: createStore(config.store),
    googleStrategy,
    images: createImageStorage(config.store),
  });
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
