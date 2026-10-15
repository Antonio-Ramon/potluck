import { Strategy } from 'passport';
import type { Request } from 'express';
import type TestAgent from 'supertest/lib/agent.js';
import { createApp } from '../src/app.js';
import type { RealtimeTimings } from '../src/realtime.js';
import { createTestStore } from './test-store.js';
import type { Config } from '../src/config.js';
import { createMemoryImageStorage } from '../src/images/memory.js';
import type { ImageStorage } from '../src/images/storage.js';
import type { GoogleProfile, Store } from '../src/store/store.js';

export const TEST_BASE_URL = 'https://potluck.test';

// Login simulado, só para testes: faz o papel do Google e devolve o perfil que vier na query do callback.
// Callback sem perfil equivale a um login recusado no Google.
class FakeGoogleStrategy extends Strategy {
  override name = 'google';

  override authenticate(req: Request) {
    if (req.path === '/auth/google') return this.redirect('https://accounts.google.test/login');
    const { sub, email, name, avatarUrl } = req.query as Record<string, string | undefined>;
    if (!sub || !email) return this.fail();
    const profile: GoogleProfile = { sub, email, name: name ?? null, avatarUrl: avatarUrl ?? null };
    this.success(profile);
  }
}

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    port: 0,
    production: false,
    enableApiDocs: true,
    store: { driver: 'memory' },
    publicBaseUrl: TEST_BASE_URL,
    corsOrigin: TEST_BASE_URL,
    sessionSecret: 'segredo-de-teste',
    google: null,
    maxListsPerHost: 5,
    maxItemsPerList: 100,
    devLogin: false,
    ...overrides,
  };
}

// Monta o app como os testes o enxergam: login simulado, imagens em memória e o Store da suíte
// (em memória, ou o Supabase real com `npm run test:supabase`; ver test-store.ts).
export function buildTestApp(
  overrides: Partial<Config> = {},
  store: Store = createTestStore(),
  images: ImageStorage = createMemoryImageStorage(),
  realtimeTimings: Partial<RealtimeTimings> = {},
) {
  return createApp({ config: testConfig(overrides), store, googleStrategy: new FakeGoogleStrategy(), images, realtimeTimings });
}

// Inicia uma sessão de Host no agent, passando pelo callback de login de verdade.
export async function signInAsHost(agent: TestAgent, profile: Partial<GoogleProfile> & { sub: string }) {
  const res = await agent
    .get('/auth/google/callback')
    .query({ email: `${profile.sub}@example.com`, ...profile });
  if (res.status !== 302) throw new Error(`login simulado falhou: ${res.status}`);
  return res;
}
