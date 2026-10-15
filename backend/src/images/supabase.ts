import { createClient } from '@supabase/supabase-js';
import { assertFolderPrefix, type ImageStorage } from './storage.js';

// Bucket público criado pela migration (só image/webp, até 5 MB)
export const IMAGES_BUCKET = 'images';

// Cache do navegador para cada arquivo. O caminho nunca é reaproveitado, mas o arquivo pode ser apagado
// (troca de imagem, List ou conta apagada): 1 hora é o padrão que a documentação do Supabase recomenda nesse caso.
const CACHE_SECONDS = '3600';

// Quantos arquivos o removePrefix lista e apaga por vez (o Storage aceita até 1000 por chamada)
const DEFAULT_PAGE_SIZE = 1000;

export interface SupabaseImageStorageOptions {
  url: string;
  secretKey: string;
  // Só para testes: força várias páginas no removePrefix
  pageSize?: number;
}

// Erro do Storage como Error comum, com o status HTTP e a mensagem (nunca a chave)
// (o tipo do erro fica descrito aqui: o @supabase/storage-js não é dependência direta)
interface StorageFailure {
  message: string;
  status?: number | undefined;
  statusCode?: string | undefined;
}

function storageError(action: string, error: StorageFailure): Error {
  const status = error.status ?? error.statusCode;
  return new Error(`Storage: falha ao ${action}${status ? ` (${status})` : ''}: ${error.message}`);
}

// Supabase Storage: o Node grava e apaga com a chave secreta (ADR 0001); o front só lê pela URL pública
export function createSupabaseImageStorage({ url, secretKey, pageSize = DEFAULT_PAGE_SIZE }: SupabaseImageStorageOptions): ImageStorage {
  const client = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const bucket = () => client.storage.from(IMAGES_BUCKET);

  async function remove(paths: string[]) {
    for (let start = 0; start < paths.length; start += pageSize) {
      const { error } = await bucket().remove(paths.slice(start, start + pageSize));
      if (error) throw storageError('apagar imagens', error);
    }
  }

  return {
    async put(path, data, contentType) {
      const { error } = await bucket().upload(path, data, { contentType, upsert: true, cacheControl: CACHE_SECONDS });
      if (error) throw storageError('gravar a imagem', error);
    },

    // Caminho que não existe é ignorado pelo próprio Storage
    remove,

    async removePrefix(prefix) {
      assertFolderPrefix(prefix);
      // Listagem plana (inclui subpastas como items/). Cada volta apaga a página listada e lista de novo
      // a partir do começo, até não sobrar nada sob o prefixo
      for (;;) {
        const { data, error } = await bucket().listV2({ prefix, limit: pageSize });
        if (error) throw storageError('listar imagens', error);
        // Defensivo: só apaga o que está mesmo sob a pasta pedida
        const paths = data.objects.map((o) => o.name).filter((name) => name.startsWith(prefix));
        if (paths.length === 0) return;
        await remove(paths);
        if (!data.hasNext) return;
      }
    },

    publicUrl(path) {
      return bucket().getPublicUrl(path).data.publicUrl;
    },
  };
}
