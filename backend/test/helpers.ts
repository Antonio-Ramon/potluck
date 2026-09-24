import { createApp } from '../src/app.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { Config } from '../src/config.js';

// Monta o app como os testes o enxergam: tudo em memória.
export function buildTestApp(overrides: Partial<Config> = {}) {
  const config: Config = { port: 0, enableApiDocs: true, store: { driver: 'memory' }, ...overrides };
  return createApp({ config, store: createMemoryStore() });
}
