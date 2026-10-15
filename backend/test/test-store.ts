import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createMemoryStore } from '../src/store/memory.js';
import { createSupabaseStore } from '../src/store/supabase.js';
import type { Host, Store } from '../src/store/store.js';

// Qual Store a suíte usa: em memória (`npm test`) ou o projeto Supabase real (`npm run test:supabase`,
// que liga STORE_DRIVER=supabase e lê as credenciais do backend/.env; ver vitest.config.ts).
export const supabaseMode = process.env.STORE_DRIVER === 'supabase';

// Prefixo do google_sub de tudo o que este arquivo de teste grava no banco: a execução (POTLUCK_TEST_RUN)
// e o arquivo. Apagar os Hosts com o prefixo apaga, em cascata, as Lists, os Items e os Claims deles.
// Os mesmos identificadores separam as imagens de teste no bucket (ver test-images.ts).
export const TEST_RUN_ID = process.env.POTLUCK_TEST_RUN ?? 'local';
export const TEST_FILE_ID = randomUUID();
const RUN_PREFIX = `test:${TEST_RUN_ID}:`;
const FILE_PREFIX = `${RUN_PREFIX}${TEST_FILE_ID}:`;
let storeCount = 0;

export function supabaseCredentials() {
  const url = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) throw new Error('SUPABASE_URL e SUPABASE_SECRET_KEY são obrigatórias com STORE_DRIVER=supabase');
  return { url, secretKey };
}

// Cada Store novo é um mundo vazio, como o Store em memória: no banco compartilhado, o google_sub
// ganha um prefixo único por Store, então o Host "google-1" de um teste não é o mesmo do outro.
// O prefixo nunca sai do Store (o Host devolvido tem o sub original).
function namespaced(store: Store, prefix: string): Store {
  const withoutPrefix = (host: Host): Host => ({ ...host, googleSub: host.googleSub.slice(prefix.length) });
  return {
    ...store,
    async upsertHost(profile) {
      return withoutPrefix(await store.upsertHost({ ...profile, sub: `${prefix}${profile.sub}` }));
    },
    async findHost(id) {
      const host = await store.findHost(id);
      return host && withoutPrefix(host);
    },
  };
}

// Store novo e vazio para um teste
export function createTestStore(): Store {
  if (!supabaseMode) return createMemoryStore();
  storeCount += 1;
  return namespaced(createSupabaseStore(supabaseCredentials()), `${FILE_PREFIX}${storeCount}:`);
}

// Cliente com a chave secreta só para a limpeza (e para os testes de acesso ao banco)
export function adminClient() {
  const { url, secretKey } = supabaseCredentials();
  return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Apaga o que foi gravado com o prefixo (do arquivo ou da execução inteira) e devolve quantos Hosts restaram nele
export async function deleteTestData(prefix: 'file' | 'run'): Promise<number> {
  const like = `${prefix === 'file' ? FILE_PREFIX : RUN_PREFIX}%`;
  const db = adminClient();
  const removed = await db.from('hosts').delete().like('google_sub', like);
  if (removed.error) throw new Error(`Limpeza do banco falhou: ${removed.error.message}`);
  const left = await db.from('hosts').select('id', { count: 'exact', head: true }).like('google_sub', like);
  if (left.error) throw new Error(`Conferência da limpeza falhou: ${left.error.message}`);
  return left.count ?? 0;
}
