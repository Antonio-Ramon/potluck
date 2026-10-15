import { randomUUID } from 'node:crypto';

// Única porta para os arquivos de imagem (bucket `images`, público).
// Implementações: em memória (testes e desenvolvimento) e Supabase Storage (fase do banco).
export interface ImageStorage {
  // Grava o arquivo no caminho (sobrescreve se já existir)
  put(path: string, data: Buffer, contentType: string): Promise<void>;
  // Apaga os arquivos; caminho que não existe é ignorado
  remove(paths: string[]): Promise<void>;
  // Apaga tudo sob o prefixo (ex.: `lists/<listId>/`)
  removePrefix(prefix: string): Promise<void>;
  // URL pública do arquivo, a que vai para o `<img>` do front
  publicUrl(path: string): string;
}

// O removePrefix só aceita uma pasta (`.../`): prefixo vazio apagaria o bucket inteiro, e sem a barra
// `lists/<id>` pegaria também `lists/<id>x/`
export function assertFolderPrefix(prefix: string) {
  if (!prefix.endsWith('/') || prefix === '/') throw new Error(`Prefixo de imagens inválido: "${prefix}" (precisa ser uma pasta, terminada em /)`);
}

// Tudo de uma List fica sob este prefixo, para ser apagado de uma vez junto com ela
export const listImagesPrefix = (listId: string) => `lists/${listId}/`;

// Caminhos imprevisíveis: o bucket é público, então o uuid é o que impede adivinhar a URL
export const coverImagePath = (listId: string) => `${listImagesPrefix(listId)}cover-${randomUUID()}.webp`;

export const itemImagePath = (listId: string, itemId: string) =>
  `${listImagesPrefix(listId)}items/${itemId}-${randomUUID()}.webp`;
