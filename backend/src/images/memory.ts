import { Router } from 'express';
import { assertFolderPrefix, type ImageStorage } from './storage.js';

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

// Fora de produção, o próprio back-end serve os arquivos neste caminho (ver `memoryImagesRouter`).
// A URL é relativa: no desenvolvimento, o front repassa /dev ao back-end pelo proxy.
export const MEMORY_IMAGES_ROUTE = '/dev/images';

// Armazenamentos criados aqui: só eles podem ser servidos pela rota de desenvolvimento
const memoryStorages = new WeakSet<ImageStorage>();

export function isMemoryImageStorage(images: ImageStorage): images is MemoryImageStorage {
  return memoryStorages.has(images);
}

export function createMemoryImageStorage(): MemoryImageStorage {
  const files = new Map<string, StoredImage>();

  const storage: MemoryImageStorage = {
    async put(path, data, contentType) {
      files.set(path, { data: Buffer.from(data), contentType });
    },

    async remove(paths) {
      for (const path of paths) files.delete(path);
    },

    async removePrefix(prefix) {
      assertFolderPrefix(prefix);
      for (const path of [...files.keys()]) if (path.startsWith(prefix)) files.delete(path);
    },

    publicUrl(path) {
      return `${MEMORY_IMAGES_ROUTE}/${path}`;
    },

    paths() {
      return [...files.keys()].sort();
    },

    read(path) {
      const file = files.get(path);
      return file ? { data: Buffer.from(file.data), contentType: file.contentType } : undefined;
    },
  };
  memoryStorages.add(storage);
  return storage;
}

// Rota só de desenvolvimento: serve as imagens em memória por HTTP, para elas aparecerem no front
// antes do Supabase Storage existir. Em produção as imagens saem direto do bucket público.
export function memoryImagesRouter(images: MemoryImageStorage) {
  const router = Router();
  router.get(`${MEMORY_IMAGES_ROUTE}/*path`, (req, res) => {
    const segments = (req.params as { path: string[] }).path;
    const file = images.read(segments.join('/'));
    if (!file) {
      res.status(404).json({ error: 'Imagem não encontrada.' });
      return;
    }
    // O caminho tem um uuid e nunca é reaproveitado: o arquivo de uma URL não muda
    res.set('Cache-Control', 'private, max-age=86400, immutable');
    res.type(file.contentType).send(file.data);
  });
  return router;
}
