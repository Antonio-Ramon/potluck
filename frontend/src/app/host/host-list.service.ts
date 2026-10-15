import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { UserError } from '../api-error';
import type { ItemStatus, PublicList } from '../api-types';
import { ImageResizer } from '../images/image-resizer';

// Teto do envio depois da redução. A documentação da Vercel não fixa limite de corpo para o rewrite
// a um destino externo; o único publicado é o de 4,5 MB das Vercel Functions. Ficamos abaixo dele
// por precaução (briefing, seção 6.5). Uma foto reduzida a 1600 px costuma ter menos de 1 MB.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

// List como as rotas do Host devolvem (camelCase; briefing, seção 6.3)
export interface HostList {
  id: string;
  title: string;
  eventAt: string | null;
  location: string | null;
  message: string | null;
  shareCode: string;
  shareUrl: string;
  closed: boolean;
  coverUrl: string | null;
  createdAt: string;
}

// List em "Minhas listas", com a contagem de "X de Y itens completos" e de Guests
export interface HostListSummary extends HostList {
  itemCount: number;
  completeItemCount: number;
  // Guests distintos (por Guest name) com Claim na List
  guestCount: number;
}

// Campos que o Host edita na List; null apaga um campo opcional
export interface ListChanges {
  title?: string;
  eventAt?: string | null;
  location?: string | null;
  message?: string | null;
}

// Campos que o Host edita no Item
export interface ItemFields {
  name: string;
  needed: number;
  description: string | null;
}

// Item como as rotas do Host devolvem
export interface HostItem extends ItemFields {
  id: string;
  listId: string;
  imageUrl: string | null;
  createdAt: string;
}

// Lists e Items do Host
@Injectable({ providedIn: 'root' })
export class HostListService {
  private readonly http = inject(HttpClient);
  private readonly resizer = inject(ImageResizer);

  // Lists do Host, da mais nova para a mais antiga
  lists(): Promise<HostListSummary[]> {
    return firstValueFrom(this.http.get<HostListSummary[]>('/api/lists'));
  }

  // Cria a List só com o título; os outros campos se editam depois
  createList(title: string): Promise<HostList> {
    return firstValueFrom(this.http.post<HostList>('/api/lists', { title }));
  }

  getList(id: string): Promise<HostList> {
    return firstValueFrom(this.http.get<HostList>(`/api/lists/${id}`));
  }

  updateList(id: string, changes: ListChanges): Promise<HostList> {
    return firstValueFrom(this.http.patch<HostList>(`/api/lists/${id}`, changes));
  }

  // Apaga a List com Items, Claims e imagens; o título digitado confirma
  async deleteList(id: string, confirmTitle: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/lists/${id}`, { body: { confirmTitle } }));
  }

  setClosed(id: string, closed: boolean): Promise<HostList> {
    return firstValueFrom(this.http.post<HostList>(`/api/lists/${id}/${closed ? 'close' : 'reopen'}`, null));
  }

  // Novo Share link: o antigo para de funcionar na hora
  newShareLink(id: string): Promise<HostList> {
    return firstValueFrom(this.http.post<HostList>(`/api/lists/${id}/share-code`, null));
  }

  // Items da List na ordem do Host, com Claimed e os chips. Não há rota de Host para isso:
  // o Host lê pelo Share link, como o Guest (briefing, seção 6.3), e reordena pela ordem dele.
  async items(shareCode: string): Promise<ItemStatus[]> {
    const list = await firstValueFrom(this.http.get<PublicList>(`/api/public/lists/${shareCode}`));
    return hostOrder(list.items);
  }

  createItem(listId: string, fields: ItemFields): Promise<HostItem> {
    return firstValueFrom(this.http.post<HostItem>(`/api/lists/${listId}/items`, fields));
  }

  updateItem(id: string, changes: Partial<ItemFields>): Promise<HostItem> {
    return firstValueFrom(this.http.patch<HostItem>(`/api/items/${id}`, changes));
  }

  async deleteItem(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/items/${id}`));
  }

  // Reduction feita pelo Host (regra 24): sem token, vale também com a List Closed.
  // Na última unidade o Claim é apagado (Cancellation).
  async reduceClaim(claimId: string): Promise<void> {
    await firstValueFrom(this.http.post(`/api/claims/${claimId}/reduce`, null));
  }

  // Capa da List: a foto é reduzida no navegador antes de subir
  async setCover(listId: string, file: File): Promise<HostList> {
    const body = await this.imageForm(file);
    return firstValueFrom(this.http.put<HostList>(`/api/lists/${listId}/cover`, body));
  }

  async removeCover(listId: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/lists/${listId}/cover`));
  }

  async setItemImage(itemId: string, file: File): Promise<HostItem> {
    const body = await this.imageForm(file);
    return firstValueFrom(this.http.put<HostItem>(`/api/items/${itemId}/image`, body));
  }

  async removeItemImage(itemId: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/items/${itemId}/image`));
  }

  // Multipart com a imagem reduzida no campo `image`, como o back-end espera
  private async imageForm(file: File): Promise<FormData> {
    const image = await this.resizer.resize(file);
    if (image.size > MAX_UPLOAD_BYTES) throw new UserError('A imagem é grande demais para enviar. Escolha outra foto.');
    const body = new FormData();
    body.append('image', image, image === file ? file.name : 'imagem.jpg');
    return body;
  }

  // -1 sobe, 1 desce; na ponta, não muda nada
  async moveItem(id: string, direction: -1 | 1): Promise<void> {
    await firstValueFrom(this.http.post(`/api/items/${id}/move`, { direction }));
  }
}

// Items na ordem do Host (a visão pública põe os Complete no fim)
export function hostOrder(items: ItemStatus[]): ItemStatus[] {
  return [...items].sort((a, b) => a.sort_order - b.sort_order);
}
