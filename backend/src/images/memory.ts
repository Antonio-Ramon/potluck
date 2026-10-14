import type { ImageStorage } from './storage.js';

export interface StoredImage {
  data: Buffer;
  contentType: string;
}

// Em memória, com o que os testes precisam para conferir o que foi gravado
export interface MemoryImageStorage extends ImageStorage {
  // Caminhos gravados, em ordem alfabética
  paths(): string[];
  read(path: string): StoredImage | undefined;
}

// Os arquivos não são servidos por HTTP: a URL só identifica o arquivo até o Supabase Storage entrar
const MEMORY_BASE_URL = 'memory://images';

export function createMemoryImageStorage(): MemoryImageStorage {
  const files = new Map<string, StoredImage>();

  return {
    async put(path, data, contentType) {
      files.set(path, { data: Buffer.from(data), contentType });
    },

    async remove(paths) {
      for (const path of paths) files.delete(path);
    },

    async removePrefix(prefix) {
      for (const path of [...files.keys()]) if (path.startsWith(prefix)) files.delete(path);
    },

    publicUrl(path) {
      return `${MEMORY_BASE_URL}/${path}`;
    },

    paths() {
      return [...files.keys()].sort();
    },

    read(path) {
      const file = files.get(path);
      return file ? { data: Buffer.from(file.data), contentType: file.contentType } : undefined;
    },
  };
}
