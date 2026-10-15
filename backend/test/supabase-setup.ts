import { afterAll } from 'vitest';
import { deleteTestData } from './test-store.js';

// Só no modo Supabase (vitest.config.ts): ao fim de cada arquivo, apaga o que ele gravou no banco
afterAll(async () => {
  const left = await deleteTestData('file');
  if (left > 0) throw new Error(`${left} Host(s) de teste ficaram no banco`);
});
