import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Subscription } from 'rxjs';
import type { PublicList } from '../api-types';
import { environment } from '../../environments/environment';
import { FakeEventSource, provideFakeEventSource } from './fake-event-source';
import { ListStreamEvent, ListStreamService } from './list-stream.service';
import { LiveStatus } from './live-status';

const CODE = 'abcdefghij012345';
const LIST_URL = `/api/public/lists/${CODE}`;

function publicList(title: string): PublicList {
  return {
    title,
    event_at: null,
    location: null,
    message: null,
    cover_url: null,
    closed: false,
    items: [],
  };
}

describe('ListStreamService', () => {
  let http: HttpTestingController;
  let events: ListStreamEvent[];
  let completed: boolean;
  let subscription: Subscription;

  const tick = () => new Promise((resolve) => setTimeout(resolve));

  function watch() {
    events = [];
    completed = false;
    subscription = TestBed.inject(ListStreamService)
      .watch(CODE)
      .subscribe({ next: (event) => events.push(event), complete: () => (completed = true) });
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideFakeEventSource()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    subscription?.unsubscribe();
    http.verify();
  });

  it('abre o EventSource na URL do back-end (sseBaseUrl), pelo Share link', () => {
    watch();
    expect(FakeEventSource.open().map((source) => source.url)).toEqual([`${environment.sseBaseUrl}/sse/lists/${CODE}`]);
  });

  it('entrega cada estado completo que o back-end envia', () => {
    watch();
    const source = FakeEventSource.open()[0]!;
    source.send(publicList('Chá da Ana'));
    source.send(publicList('Chá da Ana e do Beto'));
    expect(events).toEqual([
      { type: 'state', list: publicList('Chá da Ana') },
      { type: 'state', list: publicList('Chá da Ana e do Beto') },
    ]);
  });

  it('ignora mensagem que não é JSON', () => {
    watch();
    FakeEventSource.open()[0]!.send('não é JSON');
    expect(events).toEqual([]);
  });

  it('numa queda passageira deixa o navegador reconectar sozinho, sem abrir outra conexão', () => {
    watch();
    FakeEventSource.open()[0]!.drop();
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(events).toEqual([]);
  });

  it('com o Share link trocado ou a List apagada (404), avisa que o link não vale mais e encerra', async () => {
    watch();
    FakeEventSource.open()[0]!.fail();
    http.expectOne(LIST_URL).flush({ error: 'Esta lista não existe' }, { status: 404, statusText: 'Not Found' });
    await tick();
    await tick();

    expect(events).toEqual([{ type: 'gone' }]);
    expect(completed).toBe(true);
    expect(FakeEventSource.open()).toHaveLength(0);
  });

  it('se o navegador desistir por outro motivo, entrega o estado lido por HTTP e reconecta depois', async () => {
    watch();
    FakeEventSource.open()[0]!.fail();
    http.expectOne(LIST_URL).flush(publicList('Chá da Ana'));
    await tick();
    await tick();

    expect(events).toEqual([{ type: 'state', list: publicList('Chá da Ana') }]);
    expect(FakeEventSource.open().map((source) => source.url)).toEqual([`${environment.sseBaseUrl}/sse/lists/${CODE}`]);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(completed).toBe(false);
  });

  it('reconecta depois mesmo que a leitura por HTTP também falhe (sem ser 404)', async () => {
    watch();
    FakeEventSource.open()[0]!.fail();
    http.expectOne(LIST_URL).flush({ error: 'Erro' }, { status: 503, statusText: 'Unavailable' });
    await tick();
    await tick();

    expect(events).toEqual([]);
    expect(FakeEventSource.open()).toHaveLength(1);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('ao cancelar a inscrição, fecha o EventSource', () => {
    watch();
    subscription.unsubscribe();
    expect(FakeEventSource.open()).toHaveLength(0);
  });

  it('ao cancelar durante a espera, não reconecta', async () => {
    watch();
    FakeEventSource.open()[0]!.fail();
    subscription.unsubscribe();
    http.expectOne(LIST_URL).flush(publicList('Chá da Ana'));
    await tick();
    await tick();

    expect(events).toEqual([]);
    expect(FakeEventSource.instances).toHaveLength(1);
  });
  describe('indicador "ao vivo" (LiveStatus)', () => {
    const live = () => TestBed.inject(LiveStatus).state();

    it('fica "ao vivo" quando o primeiro estado chega pelo stream', () => {
      watch();
      expect(live()).toBeNull();
      FakeEventSource.open()[0]!.send(publicList('Chá da Ana'));
      expect(live()).toBe('connected');
    });

    it('numa queda vira "reconectando…" e volta a "ao vivo" com o estado da reconexão', () => {
      watch();
      const source = FakeEventSource.open()[0]!;
      source.send(publicList('Chá da Ana'));
      source.drop();
      expect(live()).toBe('reconnecting');
      source.send(publicList('Chá da Ana'));
      expect(live()).toBe('connected');
    });

    it('o estado lido por HTTP enquanto reconecta não conta como "ao vivo"', async () => {
      watch();
      FakeEventSource.open()[0]!.fail();
      http.expectOne(LIST_URL).flush(publicList('Chá da Ana'));
      await tick();
      await tick();
      expect(live()).toBe('reconnecting');
    });

    it('some com o link inválido (404) e ao cancelar a inscrição', async () => {
      watch();
      FakeEventSource.open()[0]!.send(publicList('Chá da Ana'));
      FakeEventSource.open()[0]!.fail();
      http.expectOne(LIST_URL).flush({ error: 'Esta lista não existe' }, { status: 404, statusText: 'Not Found' });
      await tick();
      await tick();
      expect(live()).toBeNull();

      watch();
      FakeEventSource.open()[0]!.send(publicList('Chá da Ana'));
      subscription.unsubscribe();
      expect(live()).toBeNull();
    });
  });
});
