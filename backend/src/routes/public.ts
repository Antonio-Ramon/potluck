import type { ItemStatus as PublicItemStatus, PublicList } from '@potluck/shared';
import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { cleanGuestName, guestNameLength } from '../guest-name.js';
import { inGuestOrder } from '../guest-order.js';
import { DataRuleError, ItemNotFoundError } from '../store/errors.js';
import type { ImageStorage } from '../images/storage.js';
import type { ItemStatus, List, Store } from '../store/store.js';

// Share link inexistente, apagado ou trocado pelo Host: tudo responde igual
const LIST_GONE = { error: 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.' };

// Formato do Share code (16 caracteres de [a-z0-9]); fora dele, nem consulta o Store
const SHARE_CODE = /^[a-z0-9]{16}$/;

const ITEM_NOT_FOUND = { error: 'Item não encontrado.' };

// Corpo do Claim. O Guest name é validado já limpo (sem espaços extras), como o check do banco.
const GUEST_NAME_ERROR = 'Informe seu nome, com 2 a 80 caracteres.';
const QUANTITY_ERROR = 'Informe a quantidade: um número inteiro a partir de 1.';
const claimBody = z.object(
  {
    guestName: z
      .string({ error: GUEST_NAME_ERROR })
      .transform(cleanGuestName)
      .pipe(
        z.string().refine((name) => {
          const length = guestNameLength(name);
          return length >= 2 && length <= 80;
        }, GUEST_NAME_ERROR),
      ),
    // O teto (Remaining) é conferido pelo Store, no mesmo passo que grava
    quantity: z.number({ error: QUANTITY_ERROR }).int(QUANTITY_ERROR).min(1, QUANTITY_ERROR),
  },
  { error: 'Envie os dados como um objeto JSON.' },
);

// Caminho no Storage -> URL pública (null = sem imagem)
type ImageUrl = (path: string | null) => string | null;

// Só o que o Guest pode ver: nada do Host (id, e-mail) nem hash de token
function toPublicItem(item: ItemStatus, imageUrl: ImageUrl): PublicItemStatus {
  return {
    id: item.id,
    list_id: item.listId,
    name: item.name,
    description: item.description,
    image_url: imageUrl(item.imagePath),
    quantity_needed: item.needed,
    quantity_claimed: item.claimed,
    quantity_remaining: item.remaining,
    sort_order: item.sortOrder,
    groups: item.groups.map((g) => ({
      guest_name: g.guestName,
      guest_name_key: g.guestNameKey,
      quantity: g.quantity,
      claims: g.claims.map((c) => ({ id: c.id, quantity: c.quantity })),
    })),
  };
}

function toPublicList(list: List, items: ItemStatus[], imageUrl: ImageUrl): PublicList {
  return {
    title: list.title,
    event_at: list.eventAt?.toISOString() ?? null,
    location: list.location,
    message: list.message,
    cover_url: imageUrl(list.coverImagePath),
    closed: list.closedAt !== null,
    items: inGuestOrder(items).map((item) => toPublicItem(item, imageUrl)),
  };
}

// Rotas públicas (Guest): sem login, identificadas pelo Share link
export function publicRouter(store: Store, images: ImageStorage) {
  const router = Router();
  const imageUrl: ImageUrl = (path) => (path ? images.publicUrl(path) : null);

  router.get('/api/public/lists/:shareCode', async (req, res) => {
    const shareCode = req.params.shareCode;
    const list = SHARE_CODE.test(shareCode) ? await store.findListByShareCode(shareCode) : null;
    if (!list) {
      res.status(404).json(LIST_GONE);
      return;
    }
    res.json(toPublicList(list, await store.itemStatusesOfList(list.id), imageUrl));
  });

  // Claim: o Guest vai levar `quantity` unidades do Item. O token de Cancellation volta só aqui;
  // o Store guarda apenas o hash SHA-256 dele.
  router.post('/api/public/lists/:shareCode/items/:itemId/claims', async (req, res) => {
    const shareCode = req.params.shareCode;
    const list = SHARE_CODE.test(shareCode) ? await store.findListByShareCode(shareCode) : null;
    if (!list) {
      res.status(404).json(LIST_GONE);
      return;
    }
    const itemId = req.params.itemId;
    const item = z.uuid().safeParse(itemId).success ? await store.findItem(itemId) : null;
    if (!item || item.listId !== list.id) {
      res.status(404).json(ITEM_NOT_FOUND);
      return;
    }
    const parsed = claimBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]!.message });
      return;
    }
    const cancelToken = randomBytes(32).toString('base64url');
    const cancelTokenHash = createHash('sha256').update(cancelToken).digest('hex');
    try {
      const claimId = await store.claimItem({ listId: list.id, itemId: item.id, ...parsed.data, cancelTokenHash });
      res.status(201).json({ claimId, cancelToken });
    } catch (error) {
      // Item apagado entre a leitura e o Claim
      if (error instanceof ItemNotFoundError) res.status(404).json(ITEM_NOT_FOUND);
      // Remaining insuficiente ou List Closed: a mensagem do banco vai ao Guest
      else if (error instanceof DataRuleError) res.status(409).json({ error: error.message });
      else throw error;
    }
  });

  return router;
}
