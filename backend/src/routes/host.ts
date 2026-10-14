import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { currentHost, requireHost } from '../auth/session.js';
import { withFreshShareCode } from '../share-code.js';
import type { List, ListSummary, Store } from '../store/store.js';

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

const deleteListBody = z.object(
  { confirmTitle: z.string({ error: 'Digite o título da lista para confirmar.' }) },
  NOT_AN_OBJECT,
);

const NOT_FOUND = { error: 'Lista não encontrada.' };

// Valida o corpo; em caso de erro, responde 400 com a primeira mensagem e devolve null
function parseBody<T>(schema: z.ZodType<T>, req: Request, res: Response): T | null {
  const parsed = schema.safeParse(req.body ?? {});
  if (parsed.success) return parsed.data;
  res.status(400).json({ error: parsed.error.issues[0]!.message });
  return null;
}

// Rotas do Host: exigem sessão e só enxergam as Lists do próprio Host
export function hostRouter(store: Store, { publicBaseUrl, maxListsPerHost }: { publicBaseUrl: string; maxListsPerHost: number }) {
  const router = Router();

  const toResponse = (list: List) => ({
    id: list.id,
    title: list.title,
    eventAt: list.eventAt?.toISOString() ?? null,
    location: list.location,
    message: list.message,
    shareCode: list.shareCode,
    shareUrl: `${publicBaseUrl}/l/${list.shareCode}`,
    closed: list.closedAt !== null,
    createdAt: list.createdAt.toISOString(),
  });

  const toSummaryResponse = (list: ListSummary) => ({
    ...toResponse(list),
    itemCount: list.itemCount,
    completeItemCount: list.completeItemCount,
  });

  // A List do id da rota, se for do Host da sessão. List de outro Host responde igual a inexistente.
  async function ownList(req: Request, res: Response): Promise<List | null> {
    const id = req.params.id as string;
    const list = z.uuid().safeParse(id).success ? await store.findList(id) : null;
    if (list && list.hostId === currentHost(res).id) return list;
    res.status(404).json(NOT_FOUND);
    return null;
  }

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
    await store.deleteList(list.id);
    res.status(204).end();
  });

  return router;
}
