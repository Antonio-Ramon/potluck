import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import type { PublicList } from '../api-types';
import { PublicListService } from '../guest/public-list.service';
import { LiveStatus } from './live-status';

// Valores de EventSource.readyState (a constante global não existe fora do navegador, ex.: no jsdom)
export const EVENT_SOURCE_CONNECTING = 0;
export const EVENT_SOURCE_CLOSED = 2;

// O pedaço do EventSource que o serviço usa (os testes trocam por um de mentira)
export interface EventSourceLike {
  readonly readyState: number;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  close(): void;
}

export interface ListStreamConfig {
  open(url: string): EventSourceLike;
  // Espera antes de abrir uma conexão nova quando o navegador desiste da anterior
  retryMs: number;
}

export const LIST_STREAM_CONFIG = new InjectionToken<ListStreamConfig>('LIST_STREAM_CONFIG', {
  factory: () => ({ open: (url) => new EventSource(url), retryMs: 10_000 }),
});

// `state`: estado completo da List (snake_case, como a rota pública).
// `gone`: Share link inválido ou trocado, ou List apagada; o stream termina.
export type ListStreamEvent = { type: 'state'; list: PublicList } | { type: 'gone' };

// Tempo real (briefing, seção 6.4): EventSource direto no back-end (Cloud Run), pelo Share link.
// Guest e Host usam o mesmo stream. O estado da conexão vai para o LiveStatus (indicador "ao vivo" do cabeçalho).
@Injectable({ providedIn: 'root' })
export class ListStreamService {
  private readonly config = inject(LIST_STREAM_CONFIG);
  private readonly lists = inject(PublicListService);
  private readonly live = inject(LiveStatus);

  // O back-end envia o estado completo ao conectar e a cada mudança; numa reconexão, de novo.
  // Numa queda passageira o EventSource reconecta sozinho. Quando ele desiste (resposta que não é
  // um stream, como o 404 do Share link trocado), a List é lida por HTTP para saber o motivo:
  // 404 encerra com `gone`; qualquer outro caso entrega o estado lido (se houver) e reconecta depois.
  // "ao vivo" a cada estado recebido pelo stream (o back-end envia um ao conectar); "reconectando…" a cada
  // erro da conexão; nada quando o stream termina ou deixa de ser observado.
  watch(shareCode: string): Observable<ListStreamEvent> {
    return new Observable<ListStreamEvent>((subscriber) => {
      let source: EventSourceLike | null = null;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let stopped = false;

      const connect = () => {
        const opened = this.config.open(`${environment.sseBaseUrl}/sse/lists/${shareCode}`);
        source = opened;
        opened.onmessage = (event) => {
          const list = parseState(event.data);
          if (!list) return;
          this.live.state.set('connected');
          subscriber.next({ type: 'state', list });
        };
        opened.onerror = () => {
          this.live.state.set('reconnecting');
          // Ainda CONNECTING: o próprio navegador tenta de novo
          if (opened.readyState !== EVENT_SOURCE_CLOSED) return;
          opened.close();
          source = null;
          void checkAndRetry();
        };
      };

      const checkAndRetry = async () => {
        try {
          const list = await this.lists.load(shareCode);
          if (stopped) return;
          subscriber.next({ type: 'state', list });
        } catch (error) {
          if (stopped) return;
          if (error instanceof HttpErrorResponse && error.status === 404) {
            this.live.state.set(null);
            subscriber.next({ type: 'gone' });
            subscriber.complete();
            return;
          }
        }
        retry = setTimeout(connect, this.config.retryMs);
      };

      connect();
      return () => {
        stopped = true;
        this.live.state.set(null);
        clearTimeout(retry);
        source?.close();
      };
    });
  }
}

// Mensagem malformada é ignorada: o próximo estado completo corrige a tela
function parseState(data: unknown): PublicList | null {
  if (typeof data !== 'string') return null;
  try {
    return JSON.parse(data) as PublicList;
  } catch {
    return null;
  }
}
