import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { currentHost, endSession, requireHost } from '../auth/session.js';
import { coverImagePath, itemImagePath, listImagesPrefix, type ImageStorage } from '../images/storage.js';
import { receiveImage } from '../images/upload.js';
import { withFreshShareCode } from '../share-code.js';
import { ClaimNotFoundError, DataRuleError } from '../store/errors.js';
import type { Claim, Item, List, ListSummary, Store } from '../store/store.js';

// Corpo que não é um objeto JSON (array, texto solto...)
const NOT_AN_OBJECT = { error: 'Envie os dados como um objeto JSON.' };

// Texto opcional: em branco vira null. `field` é o nome do campo na mensagem ("O local").
const optionalText = (max: number, field: string) =>
  z
    .string({ error: `${field} precisa ser um texto.` })
    .trim()
    .max(max, `${field} pode ter até ${max} caracteres.`)
    .transform((v) => v || null)
    .nullable();

// Campos editáveis da List, com as mesmas regras do banco
const listFields = {
  title: z
    .string({ error: 'Informe o título.' })
    .trim()
    .min(1, 'Informe o título.')
    .max(120, 'O título pode ter até 120 caracteres.'),
  eventAt: z.iso
    .datetime({ offset: true, error: 'Data e hora inválida.' })
    .transform((v) => new Date(v))
    .nullable(),
  location: optionalText(200, 'O local'),
  message: optionalText(1000, 'A mensagem'),
};

const createListBody = z.object(
  {
    ...listFields,
    eventAt: listFields.eventAt.default(null),
    location: listFields.location.default(null),
    message: listFields.message.default(null),
  },
  NOT_AN_OBJECT,
);

// No PATCH, só muda o que vier; null apaga um campo opcional
const updateListBody = z.object(listFields, NOT_AN_OBJECT).partial();

// Excluir a conta pede o e-mail do Host digitado, como o título na exclusão de List
const deleteAccountBody = z.object(
  { confirmEmail: z.string({ error: 'Digite o seu e-mail para confirmar.' }) },
  NOT_AN_OBJECT,
);

const deleteListBody = z.object(
  { confirmTitle: z.string({ error: 'Digite o título da lista para confirmar.' }) },
  NOT_AN_OBJECT,
);

// Campos editáveis do Item, com as mesmas regras do banco
const NEEDED_ERROR = 'Informe a quantidade: um número inteiro de 1 a 999.';
const itemFields = {
  name: z
    .string({ error: 'Informe o nome.' })
    .trim()
    .min(1, 'Informe o nome.')
    .max(120, 'O nome pode ter até 120 caracteres.'),
  needed: z.number({ error: NEEDED_ERROR }).int(NEEDED_ERROR).min(1, NEEDED_ERROR).max(999, NEEDED_ERROR),
  description: optionalText(500, 'A descrição'),
};

const createItemBody = z.object({ ...itemFields, description: itemFields.description.default(null) }, NOT_AN_OBJECT);

// No PATCH, só muda o que vier; null apaga a descrição
const updateItemBody = z.object(itemFields, NOT_AN_OBJECT).partial();

const moveItemBody = z.object(
  { direction: z.union([z.literal(-1), z.literal(1)], { error: 'Informe a direção: -1 para subir ou 1 para descer.' }) },
  NOT_AN_OBJECT,
);

const NOT_FOUND = { error: 'Lista não encontrada.' };
const ITEM_NOT_FOUND = { error: 'Item não encontrado.' };
const CLAIM_NOT_FOUND = { error: 'Escolha não encontrada.' };

// Valida o corpo; em caso de erro, responde 400 com a primeira mensagem e devolve null
function parseBody<T>(schema: z.ZodType<T>, req: Request, res: Response): T | null {
  const parsed = schema.safeParse(req.body ?? {});
  if (parsed.success) return parsed.data;
  res.status(400).json({ error: parsed.error.issues[0]!.message });
  return null;
}

// Escrita recusada por uma regra de dados do banco (ex.: proteção dos Claims)
const REFUSED = Symbol('refused');

// Roda a escrita no Store; se o banco recusar por uma regra de dados, responde 409 com a mensagem dele
async function refusedByDataRule<T>(res: Response, write: () => Promise<T>): Promise<T | typeof REFUSED> {
  try {
    return await write();
  } catch (error) {
    if (!(error instanceof DataRuleError)) throw error;
    res.status(409).json({ error: error.message });
    return REFUSED;
  }
}

// Rotas do Host: exigem sessão e só enxergam as Lists do próprio Host
export function hostRouter(
  store: Store,
  { publicBaseUrl, maxListsPerHost, maxItemsPerList }: { publicBaseUrl: string; maxListsPerHost: number; maxItemsPerList: number },
  images: ImageStorage,
) {
  const router = Router();

  // A resposta leva a URL pública da imagem, nunca o caminho no Storage
  const imageUrl = (path: string | null) => (path ? images.publicUrl(path) : null);

  const toResponse = (list: List) => ({
    id: list.id,
    title: list.title,
    eventAt: list.eventAt?.toISOString() ?? null,
    location: list.location,
    message: list.message,
    shareCode: list.shareCode,
    shareUrl: `${publicBaseUrl}/l/${list.shareCode}`,
    closed: list.closedAt !== null,
    coverUrl: imageUrl(list.coverImagePath),
    createdAt: list.createdAt.toISOString(),
  });

  const toSummaryResponse = (list: ListSummary) => ({
    ...toResponse(list),
    itemCount: list.itemCount,
    completeItemCount: list.completeItemCount,
    guestCount: list.guestCount,
  });

  const toItemResponse = (item: Item) => ({
    id: item.id,
    listId: item.listId,
    name: item.name,
    needed: item.needed,
    description: item.description,
    imageUrl: imageUrl(item.imagePath),
    createdAt: item.createdAt.toISOString(),
  });

  // A List do id da rota, se for do Host da sessão. List de outro Host responde igual a inexistente.
  async function ownList(req: Request, res: Response): Promise<List | null> {
    const id = req.params.id as string;
    const list = z.uuid().safeParse(id).success ? await store.findList(id) : null;
    if (list && list.hostId === currentHost(res).id) return list;
    res.status(404).json(NOT_FOUND);
    return null;
  }

  // O Item do id da rota, se a List dele for do Host da sessão. Item de outro Host responde igual a inexistente.
  async function ownItem(req: Request, res: Response): Promise<Item | null> {
    const id = req.params.id as string;
    const item = z.uuid().safeParse(id).success ? await store.findItem(id) : null;
    const list = item ? await store.findList(item.listId) : null;
    if (item && list && list.hostId === currentHost(res).id) return item;
    res.status(404).json(ITEM_NOT_FOUND);
    return null;
  }

  // O Claim do id da rota, se a List dele for do Host da sessão. Claim de outro Host responde igual a inexistente.
  async function ownClaim(req: Request, res: Response): Promise<Claim | null> {
    const id = req.params.id as string;
    const claim = z.uuid().safeParse(id).success ? await store.findClaim(id) : null;
    const list = claim ? await store.findList(claim.listId) : null;
    if (claim && list && list.hostId === currentHost(res).id) return claim;
    res.status(404).json(CLAIM_NOT_FOUND);
    return null;
  }

  // Exclusão da conta: a confirmação fica no front ("Excluir minha conta")
  router.delete('/api/me', requireHost(store), async (req, res) => {
    const host = currentHost(res);
    const body = parseBody(deleteAccountBody, req, res);
    if (!body) return;
    // E-mail não diferencia maiúsculas
    if (body.confirmEmail.trim().toLowerCase() !== host.email.toLowerCase()) {
      res.status(400).json({ error: 'O e-mail digitado não confere com o da sua conta.' });
      return;
    }
    const hostId = host.id;
    // Apagar no banco não apaga o Storage: as imagens de cada List saem antes, enquanto as Lists ainda existem
    for (const list of await store.listsOfHost(hostId)) await images.removePrefix(listImagesPrefix(list.id));
    // Lists, Items e Claims vão junto com o Host (cascata)
    await store.deleteHost(hostId);
    endSession(req);
    res.status(204).end();
  });

  router.get('/api/lists', requireHost(store), async (_req, res) => {
    const lists = await store.listsOfHost(currentHost(res).id);
    res.json(lists.map(toSummaryResponse));
  });

  router.post('/api/lists', requireHost(store), async (req, res) => {
    const fields = parseBody(createListBody, req, res);
    if (!fields) return;
    const hostId = currentHost(res).id;
    // Checagem no Node: duas criações simultâneas podem passar do limite (risco aceito)
    if ((await store.listsOfHost(hostId)).length >= maxListsPerHost) {
      res.status(409).json({ error: `Você atingiu o limite de ${maxListsPerHost} listas. Apague uma antiga para criar outra.` });
      return;
    }
    const list = await withFreshShareCode((shareCode) => store.createList({ ...fields, hostId, shareCode }));
    res.status(201).json(toResponse(list));
  });

  router.get('/api/lists/:id', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (list) res.json(toResponse(list));
  });

  router.patch('/api/lists/:id', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (!list) return;
    const changes = parseBody(updateListBody, req, res);
    if (!changes) return;
    const updated = await store.updateList(list.id, changes);
    if (updated) res.json(toResponse(updated));
    else res.status(404).json(NOT_FOUND);
  });

  router.delete('/api/lists/:id', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (!list) return;
    const body = parseBody(deleteListBody, req, res);
    if (!body) return;
    if (body.confirmTitle.trim() !== list.title) {
      res.status(400).json({ error: 'O título digitado não confere com o da lista.' });
      return;
    }
    // Apagar no banco não apaga o Storage: as imagens saem antes, enquanto a List ainda existe
    await images.removePrefix(listImagesPrefix(list.id));
    await store.deleteList(list.id);
    res.status(204).end();
  });

  // Closed: os Guests só olham (o Store recusa Claims e Reductions deles); o Host continua podendo tudo
  router.post('/api/lists/:id/close', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (!list) return;
    const updated = await store.setListClosed(list.id, true);
    if (updated) res.json(toResponse(updated));
    else res.status(404).json(NOT_FOUND);
  });

  router.post('/api/lists/:id/reopen', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (!list) return;
    const updated = await store.setListClosed(list.id, false);
    if (updated) res.json(toResponse(updated));
    else res.status(404).json(NOT_FOUND);
  });

  // Novo Share link: o código antigo para de achar a List na hora
  router.post('/api/lists/:id/share-code', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (!list) return;
    const updated = await withFreshShareCode((shareCode) => store.changeShareCode(list.id, shareCode));
    if (updated) res.json(toResponse(updated));
    else res.status(404).json(NOT_FOUND);
  });

  router.post('/api/lists/:id/items', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (!list) return;
    const fields = parseBody(createItemBody, req, res);
    if (!fields) return;
    // Checagem no Node: duas criações simultâneas podem passar do limite (risco aceito)
    if ((await store.itemsOfList(list.id)).length >= maxItemsPerList) {
      res.status(409).json({ error: `A lista atingiu o limite de ${maxItemsPerList} Items. Apague um para adicionar outro.` });
      return;
    }
    const item = await store.createItem({ ...fields, listId: list.id });
    res.status(201).json(toItemResponse(item));
  });

  router.patch('/api/items/:id', requireHost(store), async (req, res) => {
    const item = await ownItem(req, res);
    if (!item) return;
    const changes = parseBody(updateItemBody, req, res);
    if (!changes) return;
    const updated = await refusedByDataRule(res, () => store.updateItem(item.id, changes));
    if (updated === REFUSED) return;
    if (updated) res.json(toItemResponse(updated));
    else res.status(404).json(ITEM_NOT_FOUND);
  });

  router.delete('/api/items/:id', requireHost(store), async (req, res) => {
    const item = await ownItem(req, res);
    if (!item) return;
    if ((await refusedByDataRule(res, () => store.deleteItem(item.id))) === REFUSED) return;
    // A imagem sai depois do Item: se o banco recusar apagar o Item, ela continua valendo
    if (item.imagePath) await images.remove([item.imagePath]);
    res.status(204).end();
  });

  router.post('/api/items/:id/move', requireHost(store), async (req, res) => {
    const item = await ownItem(req, res);
    if (!item) return;
    const body = parseBody(moveItemBody, req, res);
    if (!body) return;
    await store.moveItem(item.id, body.direction);
    res.status(204).end();
  });

  // Reduction feita pelo Host (regra 24): sem token e valendo também com a List Closed.
  // Na última unidade, o Claim é apagado (Cancellation).
  router.post('/api/claims/:id/reduce', requireHost(store), async (req, res) => {
    const claim = await ownClaim(req, res);
    if (!claim) return;
    try {
      await store.reduceClaim({ claimId: claim.id, cancelTokenHash: null, asHost: true });
    } catch (error) {
      // Apagado entre a leitura e a Reduction (por exemplo, pelo Guest)
      if (!(error instanceof ClaimNotFoundError)) throw error;
      res.status(404).json(CLAIM_NOT_FOUND);
      return;
    }
    res.status(204).end();
  });

  // Imagens: grava a nova, atualiza o caminho e só então apaga a antiga.
  // Dois envios simultâneos para a mesma imagem podem deixar um arquivo órfão (risco aceito).
  router.put('/api/lists/:id/cover', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (!list) return;
    const image = await receiveImage(req, res);
    if (!image) return;
    const path = coverImagePath(list.id);
    await images.put(path, image, 'image/webp');
    const updated = await store.setListCover(list.id, path);
    if (!updated) {
      // A List foi apagada durante o envio
      await images.remove([path]);
      res.status(404).json(NOT_FOUND);
      return;
    }
    if (list.coverImagePath) await images.remove([list.coverImagePath]);
    res.json(toResponse(updated));
  });

  router.delete('/api/lists/:id/cover', requireHost(store), async (req, res) => {
    const list = await ownList(req, res);
    if (!list) return;
    await store.setListCover(list.id, null);
    if (list.coverImagePath) await images.remove([list.coverImagePath]);
    res.status(204).end();
  });

  router.put('/api/items/:id/image', requireHost(store), async (req, res) => {
    const item = await ownItem(req, res);
    if (!item) return;
    const image = await receiveImage(req, res);
    if (!image) return;
    const path = itemImagePath(item.listId, item.id);
    await images.put(path, image, 'image/webp');
    const updated = await store.setItemImage(item.id, path);
    if (!updated) {
      // O Item foi apagado durante o envio
      await images.remove([path]);
      res.status(404).json(ITEM_NOT_FOUND);
      return;
    }
    if (item.imagePath) await images.remove([item.imagePath]);
    res.json(toItemResponse(updated));
  });

  router.delete('/api/items/:id/image', requireHost(store), async (req, res) => {
    const item = await ownItem(req, res);
    if (!item) return;
    await store.setItemImage(item.id, null);
    if (item.imagePath) await images.remove([item.imagePath]);
    res.status(204).end();
  });

  return router;
}
