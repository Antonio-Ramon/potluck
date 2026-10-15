import { createMemoryImageStorage, type StoredImage } from '../src/images/memory.js';
import { assertFolderPrefix, type ImageStorage } from '../src/images/storage.js';
import { IMAGES_BUCKET, createSupabaseImageStorage } from '../src/images/supabase.js';
import { TEST_FILE_ID, TEST_RUN_ID, adminClient, supabaseCredentials, supabaseMode } from './test-store.js';

// Armazenamento de imagens como os testes o enxergam: além da interface do app, lista e lê o que foi gravado.
export interface TestImageStorage extends ImageStorage {
  // Caminhos gravados, em ordem alfabética
  paths(): Promise<string[]>;
  read(path: string): Promise<StoredImage | undefined>;
}

// No modo Supabase, tudo o que a suíte grava no bucket fica sob esta pasta: a execução e o arquivo de teste.
// Apagar a pasta limpa o bucket (ver supabase-setup.ts e supabase-global-setup.ts).
export const RUN_IMAGES_PREFIX = `tests/${TEST_RUN_ID}/`;
export const FILE_IMAGES_PREFIX = `${RUN_IMAGES_PREFIX}${TEST_FILE_ID}/`;
let storageCount = 0;

const bucket = () => adminClient().storage.from(IMAGES_BUCKET);

// Todos os caminhos sob o prefixo, direto do bucket (listagem plana, com paginação)
export async function bucketPaths(prefix: string): Promise<string[]> {
  const paths: string[] = [];
  let cursor: string | undefined;
  do {
    const { data, error } = await bucket().listV2({ prefix, ...(cursor ? { cursor } : {}) });
    if (error) throw new Error(`Listagem do bucket falhou: ${error.message}`);
    paths.push(...data.objects.map((o) => o.name));
    cursor = data.hasNext ? data.nextCursor : undefined;
  } while (cursor);
  return paths.sort();
}

async function downloadImage(path: string): Promise<StoredImage | undefined> {
  const { data, error } = await bucket().download(path);
  if (error) return undefined;
  return { data: Buffer.from(await data.arrayBuffer()), contentType: data.type };
}

// Cada armazenamento novo é um bucket vazio, como o em memória: no bucket compartilhado, os caminhos ganham
// uma pasta única por armazenamento. O app continua vendo `lists/<listId>/...`; o bucket real guarda
// `tests/<execução>/<arquivo>/<n>/lists/<listId>/...`, e a URL pública aponta para lá.
function namespaced(images: ImageStorage, folder: string): TestImageStorage {
  return {
    put: (path, data, contentType) => images.put(`${folder}${path}`, data, contentType),
    remove: (paths) => images.remove(paths.map((path) => `${folder}${path}`)),
    // O prefixo que o app passa é validado como seria sem a pasta da suíte na frente
    removePrefix: async (prefix) => {
      assertFolderPrefix(prefix);
      await images.removePrefix(`${folder}${prefix}`);
    },
    publicUrl: (path) => images.publicUrl(`${folder}${path}`),
    paths: async () => (await bucketPaths(folder)).map((path) => path.slice(folder.length)),
    read: (path) => downloadImage(`${folder}${path}`),
  };
}

// Armazenamento novo e vazio para um teste: em memória (`npm test`) ou o bucket real (`npm run test:supabase`)
export function createTestImageStorage(): TestImageStorage {
  if (!supabaseMode) {
    const memory = createMemoryImageStorage();
    return { ...memory, paths: async () => memory.paths(), read: async (path) => memory.read(path) };
  }
  storageCount += 1;
  return namespaced(createSupabaseImageStorage(supabaseCredentials()), `${FILE_IMAGES_PREFIX}${storageCount}/`);
}

// Apaga as imagens de teste (do arquivo ou da execução inteira) e devolve quantas restaram sob o prefixo
export async function deleteTestImages(prefix: 'file' | 'run'): Promise<number> {
  const folder = prefix === 'file' ? FILE_IMAGES_PREFIX : RUN_IMAGES_PREFIX;
  await createSupabaseImageStorage(supabaseCredentials()).removePrefix(folder);
  return (await bucketPaths(folder)).length;
}
