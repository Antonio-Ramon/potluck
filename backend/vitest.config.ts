import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

const SUPABASE_KEYS = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_PUBLISHABLE_KEY'] as const;

// `vitest --mode supabase` (npm run test:supabase): a suíte da API roda contra o projeto Supabase real.
// As credenciais vêm do ambiente ou, na falta, do backend/.env (fora do git); nunca são impressas.
// Do .env só se leem as SUPABASE_*: o STORE_DRIVER de lá é o do back-end de desenvolvimento.
function supabaseEnv() {
  const file = new URL('./.env', import.meta.url);
  const dotenv = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const env: Record<string, string> = { STORE_DRIVER: 'supabase', POTLUCK_TEST_RUN: randomUUID() };
  for (const key of SUPABASE_KEYS) {
    const value = process.env[key] ?? dotenv[key];
    if (!value) throw new Error(`${key} ausente (no ambiente ou no backend/.env): obrigatória para test:supabase`);
    env[key] = value;
  }
  // O processo principal também precisa delas: a limpeza final (globalSetup) roda nele
  Object.assign(process.env, env);
  return env;
}

export default defineConfig(({ mode }) => {
  if (mode !== 'supabase') {
    // `npm test`: sempre em memória, qualquer que seja o STORE_DRIVER do terminal
    return { test: { include: ['test/**/*.test.ts'], env: { STORE_DRIVER: 'memory' } } };
  }
  return {
    test: {
      include: ['test/**/*.test.ts'],
      env: supabaseEnv(),
      setupFiles: ['test/supabase-setup.ts'],
      globalSetup: ['test/supabase-global-setup.ts'],
      // Cada chamada vai ao banco em sa-east-1: os testes mais longos (100 Items) passam dos 5 s padrão
      testTimeout: 60_000,
      hookTimeout: 60_000,
    },
  };
});
