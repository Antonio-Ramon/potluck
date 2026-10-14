import sharp from 'sharp';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createMemoryImageStorage } from '../src/images/memory.js';
import type { ImageStorage } from '../src/images/storage.js';
import { createMemoryStore } from '../src/store/memory.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

const ORIGIN = { Origin: TEST_BASE_URL };

async function smallPng() {
  return sharp({ create: { width: 40, height: 30, channels: 3, background: '#4a9' } }).png().toBuffer();
}

// Fora de produção, com as imagens em memória, o back-end serve os arquivos por HTTP,
// para elas aparecerem no front antes do Supabase Storage existir.
describe('imagens em memória servidas por HTTP (só desenvolvimento)', () => {
  it('a URL devolvida no upload abre a imagem gravada', async () => {
    const images = createMemoryImageStorage();
    const agent = request.agent(buildTestApp({}, createMemoryStore(), images));
    await signInAsHost(agent, { sub: 'google-1' });
    const list = (await agent.post('/api/lists').set(ORIGIN).send({ title: 'Chá da Ana' })).body;

    const upload = await agent
      .put(`/api/lists/${list.id}/cover`)
      .set(ORIGIN)
      .attach('image', await smallPng(), { filename: 'capa.png', contentType: 'image/png' });
    expect(upload.status).toBe(200);
    const url: string = upload.body.coverUrl;
    // Relativa: no desenvolvimento o front repassa /dev ao back-end pelo proxy
    expect(url).toMatch(/^\/dev\/images\/lists\//);

    const res = await request(buildTestApp({}, createMemoryStore(), images)).get(url).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    const [path] = images.paths();
    expect(Buffer.compare(res.body as Buffer, images.read(path!)!.data)).toBe(0);
  });

  it('arquivo inexistente responde 404', async () => {
    const res = await request(buildTestApp()).get('/dev/images/lists/nada/cover-x.webp');
    expect(res.status).toBe(404);
    expect(res.body.error).toBeTruthy();
  });

  it('em produção a rota não existe, mesmo com as imagens em memória', async () => {
    const images = createMemoryImageStorage();
    await images.put('lists/l1/cover-a.webp', Buffer.from('webp'), 'image/webp');

    const dev = await request(buildTestApp({}, createMemoryStore(), images)).get('/dev/images/lists/l1/cover-a.webp');
    expect(dev.status).toBe(200);

    const prod = await request(buildTestApp({ production: true }, createMemoryStore(), images)).get(
      '/dev/images/lists/l1/cover-a.webp',
    );
    expect(prod.status).toBe(404);
  });

  it('com outro armazenamento (o Supabase Storage), a rota não existe', async () => {
    const files = new Map<string, Buffer>([['lists/l1/cover-a.webp', Buffer.from('webp')]]);
    const external: ImageStorage = {
      async put(path, data) {
        files.set(path, data);
      },
      async remove() {},
      async removePrefix() {},
      publicUrl: (path) => `https://storage.test/${path}`,
    };
    // Mesmo que alguém tente ler pelos caminhos internos
    Object.assign(external, { read: (path: string) => ({ data: files.get(path), contentType: 'image/webp' }) });

    const res = await request(buildTestApp({}, createMemoryStore(), external)).get('/dev/images/lists/l1/cover-a.webp');
    expect(res.status).toBe(404);
  });

  it('não conta no limite geral de requisições: uma List com muitas imagens carrega inteira', async () => {
    const images = createMemoryImageStorage();
    await images.put('lists/l1/cover-a.webp', Buffer.from('webp'), 'image/webp');
    const app = buildTestApp({}, createMemoryStore(), images);

    for (let i = 0; i < 130; i++) {
      const res = await request(app).get('/dev/images/lists/l1/cover-a.webp');
      expect(res.status).toBe(200);
    }
  });
});
