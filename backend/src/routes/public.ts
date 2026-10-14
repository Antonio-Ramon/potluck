import type { ItemStatus as PublicItemStatus, PublicList } from '@potluck/shared';
import { Router } from 'express';
import { inGuestOrder } from '../guest-order.js';
import type { ImageStorage } from '../images/storage.js';
import type { ItemStatus, List, Store } from '../store/store.js';

// Share link inexistente, apagado ou trocado pelo Host: tudo responde igual
const LIST_GONE = { error: 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.' };

// Formato do Share code (16 caracteres de [a-z0-9]); fora dele, nem consulta o Store
const SHARE_CODE = /^[a-z0-9]{16}$/;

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

  return router;
}
