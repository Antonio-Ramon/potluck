import type { Provider } from '@angular/core';
import type { PublicList } from '../api-types';
import { EVENT_SOURCE_CLOSED, EVENT_SOURCE_CONNECTING, EventSourceLike, LIST_STREAM_CONFIG } from './list-stream.service';

// EventSource de mentira para os testes (o jsdom não tem EventSource). Guarda as conexões abertas
// para o teste enviar estados e simular quedas.
export class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = [];

  readyState = 1;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  // Conexões ainda abertas
  static open(): FakeEventSource[] {
    return FakeEventSource.instances.filter((source) => !source.closed);
  }

  static reset() {
    FakeEventSource.instances = [];
  }

  // O back-end envia o estado completo da List
  send(state: PublicList | string) {
    this.onmessage?.(new MessageEvent('message', { data: typeof state === 'string' ? state : JSON.stringify(state) }));
  }

  // Queda passageira: o navegador tenta de novo sozinho
  drop() {
    this.readyState = EVENT_SOURCE_CONNECTING;
    this.onerror?.(new Event('error'));
  }

  // Resposta que não é um stream (ex.: 404 do Share link trocado): o navegador desiste
  fail() {
    this.readyState = EVENT_SOURCE_CLOSED;
    this.onerror?.(new Event('error'));
  }

  close() {
    this.closed = true;
    this.readyState = EVENT_SOURCE_CLOSED;
  }
}

// Troca o EventSource do ListStreamService pelo de mentira
export function provideFakeEventSource(retryMs = 0): Provider {
  FakeEventSource.reset();
  return { provide: LIST_STREAM_CONFIG, useValue: { open: (url: string) => new FakeEventSource(url), retryMs } };
}
