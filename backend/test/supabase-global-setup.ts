import { adminClient, deleteTestData } from './test-store.js';

// Só no modo Supabase (vitest.config.ts). Ao fim da execução, rede de segurança: apaga o que algum
// arquivo interrompido tenha deixado com o prefixo desta execução e confere que o banco ficou limpo.
export async function teardown() {
  const left = await deleteTestData('run');
  if (left > 0) throw new Error(`${left} Host(s) desta execução ficaram no banco`);
  const { count, error } = await adminClient().from('hosts').select('id', { count: 'exact', head: true });
  if (error) throw new Error(`Conferência final falhou: ${error.message}`);
  // Os testes só apagam o que criaram: Hosts de fora da suíte ficam, mas o aviso aparece
  if (count) console.warn(`Aviso: a tabela hosts tem ${count} linha(s) que não são desta execução de testes.`);
}
