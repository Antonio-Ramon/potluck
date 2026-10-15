import { afterAll } from 'vitest';
import { deleteTestImages } from './test-images.js';
import { deleteTestData } from './test-store.js';

// Só no modo Supabase (vitest.config.ts): ao fim de cada arquivo, apaga o que ele gravou no banco e no bucket
afterAll(async () => {
  const leftImages = await deleteTestImages('file');
  const left = await deleteTestData('file');
  if (leftImages > 0) throw new Error(`${leftImages} imagem(ns) de teste ficaram no bucket`);
  if (left > 0) throw new Error(`${left} Host(s) de teste ficaram no banco`);
});
