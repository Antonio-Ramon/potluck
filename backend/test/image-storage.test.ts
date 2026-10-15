import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createMemoryImageStorage } from '../src/images/memory.js';
import { createSupabaseImageStorage } from '../src/images/supabase.js';
import { FILE_IMAGES_PREFIX, bucketPaths, createTestImageStorage } from './test-images.js';
import { supabaseCredentials, supabaseMode } from './test-store.js';

const MB = 1024 * 1024;

async function webp(color = '#4a9') {
  return sharp({ create: { width: 20, height: 10, channels: 3, background: color } }).webp().toBuffer();
}

// O contrato da interface de imagens: roda em memória (`npm test`) e contra o bucket real (`npm run test:supabase`)
describe('armazenamento de imagens', () => {
  it('grava e lê de volta o arquivo, com o tipo', async () => {
    const images = createTestImageStorage();
    const data = await webp();

    await images.put('lists/l1/cover-a.webp', data, 'image/webp');

    expect(await images.paths()).toEqual(['lists/l1/cover-a.webp']);
    const stored = (await images.read('lists/l1/cover-a.webp'))!;
    expect(stored.contentType).toBe('image/webp');
    expect(Buffer.compare(stored.data, data)).toBe(0);
  });

  it('gravar no mesmo caminho sobrescreve', async () => {
    const images = createTestImageStorage();
    await images.put('lists/l1/cover-a.webp', await webp('#111'), 'image/webp');
    const second = await webp('#eee');

    await images.put('lists/l1/cover-a.webp', second, 'image/webp');

    expect(await images.paths()).toEqual(['lists/l1/cover-a.webp']);
    expect(Buffer.compare((await images.read('lists/l1/cover-a.webp'))!.data, second)).toBe(0);
  });

  it('remove apaga só os caminhos pedidos e ignora os que não existem', async () => {
    const images = createTestImageStorage();
    const data = await webp();
    await images.put('lists/l1/cover-a.webp', data, 'image/webp');
    await images.put('lists/l1/items/i1-a.webp', data, 'image/webp');

    await images.remove(['lists/l1/cover-a.webp', 'lists/l1/nao-existe.webp']);

    expect(await images.paths()).toEqual(['lists/l1/items/i1-a.webp']);
    expect(await images.read('lists/l1/cover-a.webp')).toBeUndefined();
  });

  it('remove sem caminhos não faz nada', async () => {
    const images = createTestImageStorage();
    await images.put('lists/l1/cover-a.webp', await webp(), 'image/webp');

    await images.remove([]);

    expect(await images.paths()).toEqual(['lists/l1/cover-a.webp']);
  });

  it('removePrefix apaga a pasta inteira, com as subpastas, e mantém as vizinhas', async () => {
    const images = createTestImageStorage();
    const data = await webp();
    for (const path of ['lists/l1/cover-a.webp', 'lists/l1/items/i1-a.webp', 'lists/l1/items/i2-b.webp', 'lists/l10/cover-b.webp', 'lists/l2/cover-c.webp']) {
      await images.put(path, data, 'image/webp');
    }

    await images.removePrefix('lists/l1/');

    expect(await images.paths()).toEqual(['lists/l10/cover-b.webp', 'lists/l2/cover-c.webp']);
  });

  it('removePrefix de pasta vazia não falha', async () => {
    const images = createTestImageStorage();
    await expect(images.removePrefix('lists/nada/')).resolves.toBeUndefined();
  });

  it('removePrefix só aceita pasta: recusa prefixo vazio ou sem a barra no fim, sem apagar nada', async () => {
    const images = createTestImageStorage();
    await images.put('lists/l1/cover-a.webp', await webp(), 'image/webp');

    for (const prefix of ['', '/', 'lists/l1']) {
      await expect(images.removePrefix(prefix)).rejects.toThrow('Prefixo de imagens inválido');
    }
    expect(await images.paths()).toEqual(['lists/l1/cover-a.webp']);
  });
});

describe('armazenamento de imagens em memória', () => {
  it('recusa prefixo que não é pasta', async () => {
    await expect(createMemoryImageStorage().removePrefix('')).rejects.toThrow('Prefixo de imagens inválido');
  });
});

// Só contra o projeto real: a URL pública, os limites do bucket e a paginação do removePrefix
describe.skipIf(!supabaseMode)('Supabase Storage', () => {
  const folder = () => `${FILE_IMAGES_PREFIX}direto-${randomUUID()}/`;

  it('a URL pública é a do bucket images e serve o arquivo sem chave', async () => {
    const images = createSupabaseImageStorage(supabaseCredentials());
    const path = `${folder()}cover-a.webp`;
    const data = await webp();
    await images.put(path, data, 'image/webp');

    const url = images.publicUrl(path);

    expect(url).toBe(`${process.env.SUPABASE_URL}/storage/v1/object/public/images/${path}`);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toContain('max-age=3600');
    expect(Buffer.compare(Buffer.from(await res.arrayBuffer()), data)).toBe(0);

    // A URL apagada não é conferida por fetch: o CDN pode servir a cópia em cache por um tempo
    await images.remove([path]);
    expect(await bucketPaths(path)).toEqual([]);
  });

  it('o bucket só aceita image/webp', async () => {
    const images = createSupabaseImageStorage(supabaseCredentials());
    const dir = folder();
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).png().toBuffer();

    await expect(images.put(`${dir}a.png`, png, 'image/png')).rejects.toThrow(/Storage: falha ao gravar a imagem/);
    expect(await bucketPaths(dir)).toEqual([]);
  });

  it('o bucket recusa arquivo acima de 5 MB', async () => {
    const images = createSupabaseImageStorage(supabaseCredentials());
    const dir = folder();

    await expect(images.put(`${dir}grande.webp`, Buffer.alloc(5 * MB + 1), 'image/webp')).rejects.toThrow(/Storage: falha ao gravar a imagem/);
    expect(await bucketPaths(dir)).toEqual([]);
  });

  it('removePrefix percorre todas as páginas da listagem', async () => {
    const images = createSupabaseImageStorage({ ...supabaseCredentials(), pageSize: 2 });
    const dir = folder();
    const data = await webp();
    for (const name of ['cover-a.webp', 'items/i1.webp', 'items/i2.webp', 'items/i3.webp', 'items/i4.webp']) {
      await images.put(`${dir}${name}`, data, 'image/webp');
    }
    expect(await bucketPaths(dir)).toHaveLength(5);

    await images.removePrefix(dir);

    expect(await bucketPaths(dir)).toEqual([]);
  });
});
