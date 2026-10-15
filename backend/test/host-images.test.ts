import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestImageStorage, type TestImageStorage } from './test-images.js';
import { createTestStore } from './test-store.js';
import type { Store } from '../src/store/store.js';
import { TEST_BASE_URL, buildTestApp, signInAsHost } from './helpers.js';

// Escritas precisam vir da origem do app (checagem de Origin)
const ORIGIN = { Origin: TEST_BASE_URL };
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const MB = 1024 * 1024;

// Foto de celular: JPEG com EXIF (aparelho e GPS) e orientação 6 (tirada "deitada", gira 90° para exibir)
async function phonePhoto(width: number, height: number, quality = 92) {
  return sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } })
    .withMetadata({ orientation: 6 })
    .withExif({
      IFD0: { Make: 'CelularTeste', Model: 'X1' },
      IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '23/1 33/1 0/1', GPSMapDatum: 'WGS-84' },
    })
    .jpeg({ quality })
    .toBuffer();
}

async function smallPng() {
  return sharp({ create: { width: 40, height: 30, channels: 3, background: '#4a9' } }).png().toBuffer();
}

// App com Store e armazenamento de imagens (os da suíte: memória ou Supabase) à mão, um Host logado e uma List dele
async function setup() {
  const store = createTestStore();
  const images = createTestImageStorage();
  const app = buildTestApp({}, store, images);
  const agent = request.agent(app);
  await signInAsHost(agent, { sub: 'google-1' });
  const list = await createList(agent);
  return { store, images, app, agent, list };
}

async function createList(agent: TestAgent, title = 'Chá da Ana'): Promise<{ id: string; title: string }> {
  const res = await agent.post('/api/lists').set(ORIGIN).send({ title });
  expect(res.status).toBe(201);
  return res.body;
}

async function createItem(agent: TestAgent, listId: string, name = 'Jogo de copos'): Promise<{ id: string }> {
  const res = await agent.post(`/api/lists/${listId}/items`).set(ORIGIN).send({ name, needed: 1 });
  expect(res.status).toBe(201);
  return res.body;
}

function putCover(agent: TestAgent, listId: string, file: Buffer, filename = 'foto.jpg', contentType = 'image/jpeg') {
  return agent.put(`/api/lists/${listId}/cover`).set(ORIGIN).attach('image', file, { filename, contentType });
}

function putItemImage(agent: TestAgent, itemId: string, file: Buffer, filename = 'foto.png', contentType = 'image/png') {
  return agent.put(`/api/items/${itemId}/image`).set(ORIGIN).attach('image', file, { filename, contentType });
}

// O único arquivo gravado, conferido contra a URL devolvida
async function onlyStoredPath(images: TestImageStorage) {
  const paths = await images.paths();
  expect(paths).toHaveLength(1);
  return paths[0]!;
}

describe('capa da List', () => {
  // Gerada uma vez: o ruído aleatório faz o JPEG chegar a ~8 MB
  let bigPhoto: Buffer;
  beforeAll(async () => {
    bigPhoto = await phonePhoto(3600, 2600);
  });

  it('a List nasce sem capa', async () => {
    const { agent, list } = await setup();
    expect((await agent.get(`/api/lists/${list.id}`)).body.coverUrl).toBeNull();
  });

  it('foto de ~8 MB com EXIF/GPS vira WebP de até 1200 px de largura, sem metadados e na orientação certa', async () => {
    const { images, agent, list } = await setup();
    const input = await sharp(bigPhoto).metadata();
    expect(bigPhoto.length).toBeGreaterThan(7.5 * MB);
    expect(bigPhoto.length).toBeLessThan(10 * MB);
    expect(input.orientation).toBe(6);
    expect(bigPhoto.includes('WGS-84')).toBe(true);

    const res = await putCover(agent, list.id, bigPhoto);

    expect(res.status).toBe(200);
    const path = await onlyStoredPath(images);
    const stored = (await images.read(path))!;
    expect(stored.contentType).toBe('image/webp');
    const output = await sharp(stored.data).metadata();
    expect(output.format).toBe('webp');
    // 3600 x 2600 deitada = 2600 x 3600 em pé, reduzida para 1200 de largura
    expect(output.width).toBe(1200);
    expect(output.height).toBe(Math.round((3600 * 1200) / 2600));
    expect(output.orientation).toBeUndefined();
    expect(output.exif).toBeUndefined();
    expect(output.icc).toBeUndefined();
    expect(output.xmp).toBeUndefined();
    expect(stored.data.includes('WGS-84')).toBe(false);
    expect(stored.data.includes('CelularTeste')).toBe(false);
  }, 30_000);

  it('não amplia imagem menor que 1200 px, mas respeita a orientação do EXIF', async () => {
    const { images, agent, list } = await setup();
    const res = await putCover(agent, list.id, await phonePhoto(800, 600));

    expect(res.status).toBe(200);
    const output = await sharp((await images.read(await onlyStoredPath(images)))!.data).metadata();
    expect([output.width, output.height]).toEqual([600, 800]);
  });

  it('grava num caminho imprevisível e devolve a URL pública, não o caminho', async () => {
    const { images, agent, list } = await setup();
    const res = await putCover(agent, list.id, await smallPng(), 'capa.png', 'image/png');

    expect(res.status).toBe(200);
    const path = await onlyStoredPath(images);
    expect(path).toMatch(new RegExp(`^lists/${list.id}/cover-${UUID}\\.webp$`));
    expect(res.body).toMatchObject({ id: list.id, coverUrl: images.publicUrl(path) });
    expect(res.body.coverUrl).not.toBe(path);
    expect(res.body).not.toHaveProperty('coverImagePath');
  });

  it('a capa aparece no detalhe e em "Minhas listas"', async () => {
    const { agent, list } = await setup();
    const { body } = await putCover(agent, list.id, await smallPng(), 'capa.png', 'image/png');

    expect((await agent.get(`/api/lists/${list.id}`)).body.coverUrl).toBe(body.coverUrl);
    expect((await agent.get('/api/lists')).body[0].coverUrl).toBe(body.coverUrl);
  });

  it('trocar a capa grava a nova, atualiza o caminho e apaga a antiga', async () => {
    const { images, agent, list } = await setup();
    const first = await putCover(agent, list.id, await smallPng(), 'a.png', 'image/png');
    const oldPath = await onlyStoredPath(images);

    const second = await putCover(agent, list.id, await smallPng(), 'b.png', 'image/png');

    expect(second.status).toBe(200);
    const newPath = await onlyStoredPath(images);
    expect(newPath).not.toBe(oldPath);
    expect(second.body.coverUrl).toBe(images.publicUrl(newPath));
    expect(second.body.coverUrl).not.toBe(first.body.coverUrl);
    expect((await agent.get(`/api/lists/${list.id}`)).body.coverUrl).toBe(second.body.coverUrl);
  });

  it('DELETE remove a capa e apaga o arquivo', async () => {
    const { images, agent, list } = await setup();
    await putCover(agent, list.id, await smallPng(), 'capa.png', 'image/png');

    const res = await agent.delete(`/api/lists/${list.id}/cover`).set(ORIGIN);

    expect(res.status).toBe(204);
    expect(await images.paths()).toEqual([]);
    expect((await agent.get(`/api/lists/${list.id}`)).body.coverUrl).toBeNull();
  });

  it('DELETE sem capa não falha', async () => {
    const { agent, list } = await setup();
    expect((await agent.delete(`/api/lists/${list.id}/cover`).set(ORIGIN)).status).toBe(204);
  });

  it('exige sessão de Host', async () => {
    const { app, images, list } = await setup();
    const anonymous = request(app);
    const put = await anonymous.put(`/api/lists/${list.id}/cover`).set(ORIGIN).attach('image', await smallPng(), 'a.png');
    const del = await anonymous.delete(`/api/lists/${list.id}/cover`).set(ORIGIN);

    expect(put.status).toBe(401);
    expect(del.status).toBe(401);
    expect(await images.paths()).toEqual([]);
  });

  it('List de outro Host responde 404 e não grava nada', async () => {
    const { app, images, list } = await setup();
    const other = request.agent(app);
    await signInAsHost(other, { sub: 'google-2' });

    const put = await putCover(other, list.id, await smallPng(), 'a.png', 'image/png');
    const del = await other.delete(`/api/lists/${list.id}/cover`).set(ORIGIN);

    expect(put.status).toBe(404);
    expect(del.status).toBe(404);
    expect(await images.paths()).toEqual([]);
  });

  it('recusa escrita vinda de outra origem', async () => {
    const { images, agent, list } = await setup();
    const res = await agent
      .put(`/api/lists/${list.id}/cover`)
      .set({ Origin: 'https://evil.test' })
      .attach('image', await smallPng(), 'a.png');
    expect(res.status).toBe(403);
    expect(await images.paths()).toEqual([]);
  });
});

describe('arquivo recusado', () => {
  it('recusa arquivo acima de 10 MB', async () => {
    const { images, agent, list } = await setup();
    const res = await putCover(agent, list.id, Buffer.alloc(10 * MB + 1), 'grande.jpg', 'image/jpeg');

    expect(res.status).toBe(413);
    expect(res.body.error).toBe('A imagem pode ter até 10 MB.');
    expect(await images.paths()).toEqual([]);
  });

  it('recusa arquivo que não é image/*', async () => {
    const { images, agent, list } = await setup();
    const res = await putCover(agent, list.id, Buffer.from('não sou imagem'), 'nota.txt', 'text/plain');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('O arquivo precisa ser uma imagem.');
    expect(await images.paths()).toEqual([]);
  });

  it('recusa arquivo que diz ser imagem mas não é', async () => {
    const { images, agent, list } = await setup();
    const res = await putCover(agent, list.id, Buffer.from('%PDF-1.7 não sou imagem'), 'foto.jpg', 'image/jpeg');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('O arquivo precisa ser uma imagem.');
    expect(await images.paths()).toEqual([]);
  });

  it('exige o arquivo no campo "image"', async () => {
    const { images, agent, list } = await setup();
    const none = await agent.put(`/api/lists/${list.id}/cover`).set(ORIGIN).send({});
    const otherField = await agent
      .put(`/api/lists/${list.id}/cover`)
      .set(ORIGIN)
      .attach('foto', await smallPng(), { filename: 'a.png', contentType: 'image/png' });

    expect(none.status).toBe(400);
    expect(none.body.error).toBe('Envie a imagem no campo "image".');
    expect(otherField.status).toBe(400);
    expect(otherField.body.error).toBe('Envie a imagem no campo "image".');
    expect(await images.paths()).toEqual([]);
  });

  it('a capa anterior continua quando a nova é recusada', async () => {
    const { images, agent, list } = await setup();
    const ok = await putCover(agent, list.id, await smallPng(), 'a.png', 'image/png');
    const path = await onlyStoredPath(images);

    await putCover(agent, list.id, Buffer.from('lixo'), 'b.png', 'image/png');

    expect(await images.paths()).toEqual([path]);
    expect((await agent.get(`/api/lists/${list.id}`)).body.coverUrl).toBe(ok.body.coverUrl);
  });
});

describe('imagem do Item', () => {
  it('o Item nasce sem imagem', async () => {
    const { agent, list } = await setup();
    const res = await agent.post(`/api/lists/${list.id}/items`).set(ORIGIN).send({ name: 'Panela', needed: 1 });
    expect(res.body.imageUrl).toBeNull();
  });

  it('grava em lists/<listId>/items/<itemId>-<uuid>.webp e devolve a URL pública', async () => {
    const { images, agent, list } = await setup();
    const item = await createItem(agent, list.id);

    const res = await putItemImage(agent, item.id, await smallPng());

    expect(res.status).toBe(200);
    const path = await onlyStoredPath(images);
    expect(path).toMatch(new RegExp(`^lists/${list.id}/items/${item.id}-${UUID}\\.webp$`));
    expect(res.body).toMatchObject({ id: item.id, imageUrl: images.publicUrl(path) });
    expect(res.body).not.toHaveProperty('imagePath');
    expect((await images.read(path))!.contentType).toBe('image/webp');
    expect((await sharp((await images.read(path))!.data).metadata()).format).toBe('webp');
  });

  it('a imagem continua no Item editado', async () => {
    const { agent, list } = await setup();
    const item = await createItem(agent, list.id);
    const { body } = await putItemImage(agent, item.id, await smallPng());

    const edited = await agent.patch(`/api/items/${item.id}`).set(ORIGIN).send({ name: 'Copos' });
    expect(edited.body.imageUrl).toBe(body.imageUrl);
  });

  it('trocar a imagem grava a nova e apaga a antiga', async () => {
    const { images, agent, list } = await setup();
    const item = await createItem(agent, list.id);
    await putItemImage(agent, item.id, await smallPng());
    const oldPath = await onlyStoredPath(images);

    const res = await putItemImage(agent, item.id, await smallPng());

    const newPath = await onlyStoredPath(images);
    expect(newPath).not.toBe(oldPath);
    expect(res.body.imageUrl).toBe(images.publicUrl(newPath));
  });

  it('DELETE remove a imagem e apaga o arquivo', async () => {
    const { images, agent, list } = await setup();
    const item = await createItem(agent, list.id);
    await putItemImage(agent, item.id, await smallPng());

    const res = await agent.delete(`/api/items/${item.id}/image`).set(ORIGIN);
    const edited = await agent.patch(`/api/items/${item.id}`).set(ORIGIN).send({});

    expect(res.status).toBe(204);
    expect(await images.paths()).toEqual([]);
    expect(edited.body.imageUrl).toBeNull();
  });

  it('apagar o Item apaga a imagem dele', async () => {
    const { images, agent, list } = await setup();
    const kept = await createItem(agent, list.id, 'Fica');
    const removed = await createItem(agent, list.id, 'Sai');
    await putItemImage(agent, kept.id, await smallPng());
    const keptPath = await onlyStoredPath(images);
    await putItemImage(agent, removed.id, await smallPng());

    expect((await agent.delete(`/api/items/${removed.id}`).set(ORIGIN)).status).toBe(204);
    expect(await images.paths()).toEqual([keptPath]);
  });

  it('recusa arquivo que não é imagem', async () => {
    const { images, agent, list } = await setup();
    const item = await createItem(agent, list.id);
    const res = await putItemImage(agent, item.id, Buffer.from('texto'), 'nota.txt', 'text/plain');

    expect(res.status).toBe(400);
    expect(await images.paths()).toEqual([]);
  });

  it('Item de outro Host responde 404 e não grava nada', async () => {
    const { app, images, agent, list } = await setup();
    const item = await createItem(agent, list.id);
    const other = request.agent(app);
    await signInAsHost(other, { sub: 'google-2' });

    const put = await putItemImage(other, item.id, await smallPng());
    const del = await other.delete(`/api/items/${item.id}/image`).set(ORIGIN);

    expect(put.status).toBe(404);
    expect(del.status).toBe(404);
    expect(await images.paths()).toEqual([]);
  });
});

describe('apagar a List com imagens', () => {
  async function deleteList(agent: TestAgent, list: { id: string; title: string }) {
    return agent.delete(`/api/lists/${list.id}`).set(ORIGIN).send({ confirmTitle: list.title });
  }

  it('remove o prefixo lists/<listId>/ (capa e imagens dos Items) e mantém o de outras Lists', async () => {
    const { images, agent, list } = await setup();
    const item = await createItem(agent, list.id);
    await putCover(agent, list.id, await smallPng(), 'a.png', 'image/png');
    await putItemImage(agent, item.id, await smallPng());
    const otherList = await createList(agent, 'Outra');
    await putCover(agent, otherList.id, await smallPng(), 'b.png', 'image/png');
    const otherPath = (await images.paths()).find((p) => p.startsWith(`lists/${otherList.id}/`))!;

    expect((await deleteList(agent, list)).status).toBe(204);
    expect(await images.paths()).toEqual([otherPath]);
  });

  it('remove as imagens antes de apagar os dados', async () => {
    const store: Store = createTestStore();
    const images = createTestImageStorage();
    // Registra se a List ainda existia no momento em que o prefixo foi removido
    let listExistedWhenRemoving: boolean | null = null;
    const removePrefix = images.removePrefix.bind(images);
    images.removePrefix = async (prefix) => {
      const listId = prefix.split('/')[1]!;
      listExistedWhenRemoving = (await store.findList(listId)) !== null;
      await removePrefix(prefix);
    };
    const agent = request.agent(buildTestApp({}, store, images));
    await signInAsHost(agent, { sub: 'google-1' });
    const list = await createList(agent);

    expect((await deleteList(agent, list)).status).toBe(204);
    expect(listExistedWhenRemoving).toBe(true);
    expect(await store.findList(list.id)).toBeNull();
  });

  it('se a remoção das imagens falha, a List não é apagada', async () => {
    const store: Store = createTestStore();
    const images = createTestImageStorage();
    images.removePrefix = async () => {
      throw new Error('Storage fora do ar');
    };
    const agent = request.agent(buildTestApp({}, store, images));
    await signInAsHost(agent, { sub: 'google-1' });
    const list = await createList(agent);

    expect((await deleteList(agent, list)).status).toBe(500);
    expect(await store.findList(list.id)).not.toBeNull();
  });
});
