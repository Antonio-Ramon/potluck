import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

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

// List em "Minhas listas", com a contagem de "X de Y itens completos"
export interface HostListSummary extends HostList {
  itemCount: number;
  completeItemCount: number;
}

// Lists e Items do Host. Cresce com o editor da List.
@Injectable({ providedIn: 'root' })
export class HostListService {
  private readonly http = inject(HttpClient);

  // Lists do Host, da mais nova para a mais antiga
  lists(): Promise<HostListSummary[]> {
    return firstValueFrom(this.http.get<HostListSummary[]>('/api/lists'));
  }

  // Cria a List só com o título; os outros campos se editam depois
  createList(title: string): Promise<HostList> {
    return firstValueFrom(this.http.post<HostList>('/api/lists', { title }));
  }
}
