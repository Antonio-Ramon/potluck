import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { ItemStatus, PublicList } from '../../api-types';
import { environment } from '../../../environments/environment';
import { HostList } from '../../host/host-list.service';
import { ImageResizer } from '../../images/image-resizer';
import { FakeEventSource, provideFakeEventSource } from '../../realtime/fake-event-source';
import { ListEditorPage } from './list-editor-page';

const LIST: HostList = {
  id: 'l1',
  title: 'Chá da Ana',
  eventAt: null,
  location: 'Rua das Flores, 10',
  message: null,
  shareCode: 'abcdefghij012345',
  shareUrl: 'https://potluck.test/l/abcdefghij012345',
  closed: false,
  coverUrl: null,
  createdAt: '2026-10-01T12:00:00.000Z',
};

function item(overrides: Partial<ItemStatus>): ItemStatus {
  return {
    id: 'i1',
    list_id: 'l1',
    name: 'Copos',
    description: null,
    image_url: null,
    quantity_needed: 3,
    quantity_claimed: 0,
    quantity_remaining: 3,
    sort_order: 1,
    groups: [],
    ...overrides,
  };
}

function publicList(items: ItemStatus[], list: HostList = LIST): PublicList {
  return { title: list.title, event_at: null, location: null, message: null, cover_url: null, closed: list.closed, items };
}

const NO_CONTENT = { status: 204, statusText: 'No Content' };

describe('ListEditorPage', () => {
  let http: HttpTestingController;
  // O que o ImageResizer falso devolve para qualquer foto
  let resized: Blob;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  // Abre o editor da LIST com os Items dados (na ordem em que a rota pública devolve)
  async function open(items: ItemStatus[], list: HostList = LIST) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'minhas-listas/:id', component: ListEditorPage }]),
        provideFakeEventSource(),
        // O jsdom não decodifica imagens: a redução é testada à parte (image-resizer.spec.ts)
        { provide: ImageResizer, useValue: { resize: async () => resized } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/minhas-listas/l1');
    await settle();
    http.expectOne('/api/lists/l1').flush(list);
    await settle();
    http.expectOne(`/api/public/lists/${list.shareCode}`).flush(publicList(items, list));
    await navigation;
    await settle();
    page = harness.routeNativeElement!;
  }

  // Responde à releitura dos Items que acontece depois de cada mudança neles
  async function flushItems(items: ItemStatus[], list: HostList = LIST) {
    await settle();
    http.expectOne(`/api/public/lists/${list.shareCode}`).flush(publicList(items, list));
    await settle();
  }

  const buttons = (root: ParentNode, text: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button, a[nz-button]')].filter((b) => b.textContent?.trim() === text);
  const button = (root: ParentNode, text: string) => buttons(root, text)[0]!;
  const modal = () => document.querySelector<HTMLElement>('.ant-modal')!;
  const itemNames = () => [...page.querySelectorAll('.item strong')].map((el) => el.textContent?.trim());

  function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  beforeEach(() => {
    resized = new Blob(['jpeg reduzido'], { type: 'image/jpeg' });
  });

  // Escolhe a foto no <input type="file"> do campo de imagem
  function pickFile(field: ParentNode, file = new File(['foto do celular'], 'foto.jpg', { type: 'image/jpeg' })) {
    const input = field.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  afterEach(() => {
    http.verify();
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.remove());
  });

  it('mostra os dados da List e os Items na ordem do Host, mesmo que a visão do Guest seja outra', async () => {
    // Na visão do Guest, o Item Complete vai para o fim
    await open([
      item({ id: 'i2', name: 'Pratos', sort_order: 2 }),
      item({ id: 'i1', name: 'Copos', sort_order: 1, quantity_claimed: 3, quantity_remaining: 0 }),
    ]);

    expect(page.querySelector('h1')?.textContent).toContain('Chá da Ana');
    expect(page.querySelector<HTMLInputElement>('input[name=location]')?.value).toBe('Rua das Flores, 10');
    expect(page.textContent).toContain('Visível para todos com o link.');
    expect(page.querySelector<HTMLInputElement>('.share-url')?.value).toBe(LIST.shareUrl);
    expect(itemNames()).toEqual(['Copos', 'Pratos']);
    expect(page.textContent).toContain('Completo ✓');
    expect(button(page, 'Ver como convidado').getAttribute('href')).toBe('/l/abcdefghij012345');
  });

  it('salva título, data, local e mensagem; campo opcional vazio vira null', async () => {
    await open([]);
    type(page.querySelector<HTMLInputElement>('input[name=title]')!, '  Chá da Ana e do Beto ');
    type(page.querySelector<HTMLInputElement>('input[name=eventAt]')!, '2026-11-20T19:00');
    type(page.querySelector<HTMLInputElement>('input[name=location]')!, '   ');
    type(page.querySelector<HTMLTextAreaElement>('textarea[name=message]')!, 'Venham!');
    await settle();
    button(page, 'Salvar').click();

    const save = http.expectOne('/api/lists/l1');
    expect(save.request.method).toBe('PATCH');
    expect(save.request.body).toEqual({
      title: 'Chá da Ana e do Beto',
      eventAt: new Date(2026, 10, 20, 19, 0).toISOString(),
      location: null,
      message: 'Venham!',
    });
    save.flush({ ...LIST, title: 'Chá da Ana e do Beto' });
    await settle();
    expect(page.querySelector('h1')?.textContent).toContain('Chá da Ana e do Beto');
  });

  it('"Gerar novo link" pede confirmação e mostra o link novo', async () => {
    await open([]);
    button(page, 'Gerar novo link').click();
    await settle();
    button(modal(), 'Gerar novo link').click();

    const req = http.expectOne('/api/lists/l1/share-code');
    expect(req.request.method).toBe('POST');
    req.flush({ ...LIST, shareCode: 'zzzzzzzzzz999999', shareUrl: 'https://potluck.test/l/zzzzzzzzzz999999' });
    await settle();
    expect(page.querySelector<HTMLInputElement>('.share-url')?.value).toBe('https://potluck.test/l/zzzzzzzzzz999999');
  });

  it('"Encerrar lista" pede confirmação; "Reabrir lista" não', async () => {
    await open([]);
    button(page, 'Encerrar lista').click();
    await settle();
    button(modal(), 'Encerrar lista').click();
    http.expectOne('/api/lists/l1/close').flush({ ...LIST, closed: true });
    await settle();
    expect(page.textContent).toContain('Encerrada');

    button(page, 'Reabrir lista').click();
    http.expectOne('/api/lists/l1/reopen').flush(LIST);
    await settle();
    expect(buttons(page, 'Encerrar lista')).toHaveLength(1);
  });

  it('"Apagar lista" só libera com o título digitado e volta para Minhas listas', async () => {
    await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    button(page, 'Apagar lista').click();
    await settle();

    const ok = () => button(modal(), 'Apagar lista');
    expect(ok().disabled).toBe(true);
    type(document.querySelector<HTMLInputElement>('#confirm-title')!, 'Chá da Bia');
    await settle();
    expect(ok().disabled).toBe(true);
    type(document.querySelector<HTMLInputElement>('#confirm-title')!, 'Chá da Ana');
    await settle();
    ok().click();

    const remove = http.expectOne('/api/lists/l1');
    expect(remove.request.method).toBe('DELETE');
    expect(remove.request.body).toEqual({ confirmTitle: 'Chá da Ana' });
    remove.flush(null, NO_CONTENT);
    await settle();
    expect(navigate).toHaveBeenCalledWith('/minhas-listas');
  });

  it('adiciona um Item e relê a lista', async () => {
    await open([]);
    const form = page.querySelector('app-item-form:last-of-type')!;
    type(form.querySelector<HTMLInputElement>('input[name=name]')!, ' Copos ');
    const needed = form.querySelector<HTMLInputElement>('input[name=needed]')!;
    needed.value = '6';
    needed.dispatchEvent(new Event('input'));
    await settle();
    button(form, 'Adicionar').click();

    const create = http.expectOne('/api/lists/l1/items');
    expect(create.request.body).toEqual({ name: 'Copos', needed: 6, description: null });
    create.flush({});
    await flushItems([item({ name: 'Copos', quantity_needed: 6, quantity_remaining: 6 })]);

    expect(itemNames()).toEqual(['Copos']);
    expect(form.querySelector<HTMLInputElement>('input[name=name]')?.value).toBe('');
  });

  it('a proteção dos Claims aparece no próprio formulário do Item', async () => {
    await open([item({ quantity_claimed: 2, quantity_remaining: 1 })]);
    button(page, 'Editar').click();
    await settle();
    const form = page.querySelector('.item app-item-form')!;
    const needed = form.querySelector<HTMLInputElement>('input[name=needed]')!;
    needed.value = '1';
    needed.dispatchEvent(new Event('input'));
    await settle();
    button(form, 'Salvar').click();

    const save = http.expectOne('/api/items/i1');
    expect(save.request.body).toEqual({ name: 'Copos', needed: 1, description: null });
    save.flush({ error: 'Já há 2 unidade(s) escolhida(s). Cancele as escolhas antes.' }, { status: 409, statusText: 'Conflict' });
    await settle();

    expect(form.textContent).toContain('Já há 2 unidade(s) escolhida(s). Cancele as escolhas antes.');
    expect(page.querySelector('.item app-item-form')).not.toBeNull();
  });

  it('apagar Item com Claims mostra a recusa no próprio Item', async () => {
    await open([item({ quantity_claimed: 1, quantity_remaining: 2 })]);
    button(page, 'Apagar').click();
    await settle();
    button(modal(), 'Apagar').click();

    const remove: TestRequest = http.expectOne('/api/items/i1');
    expect(remove.request.method).toBe('DELETE');
    remove.flush({ error: 'Já há 1 unidade(s) escolhida(s). Cancele as escolhas antes.' }, { status: 409, statusText: 'Conflict' });
    await settle();

    expect(page.querySelector('.item')?.textContent).toContain('Já há 1 unidade(s) escolhida(s)');
  });

  it('↑/↓ movem o Item; na ponta o botão fica desativado', async () => {
    await open([item({ id: 'i1', name: 'Copos', sort_order: 1 }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]);
    const [upFirst, upSecond] = [...page.querySelectorAll<HTMLButtonElement>('button[aria-label=Subir]')];
    const [downFirst, downSecond] = [...page.querySelectorAll<HTMLButtonElement>('button[aria-label=Descer]')];
    expect(upFirst!.disabled).toBe(true);
    expect(downSecond!.disabled).toBe(true);
    expect(downFirst!.disabled).toBe(false);

    upSecond!.click();
    const move = http.expectOne('/api/items/i2/move');
    expect(move.request.body).toEqual({ direction: -1 });
    move.flush(null, NO_CONTENT);
    await flushItems([item({ id: 'i2', name: 'Pratos', sort_order: 1 }), item({ id: 'i1', name: 'Copos', sort_order: 2 })]);

    expect(itemNames()).toEqual(['Pratos', 'Copos']);
  });

  describe('chips de Claims com "−1"/"Desfazer" (regra 24)', () => {
    const claimed = () =>
      item({
        quantity_claimed: 3,
        quantity_remaining: 0,
        groups: [
          { guest_name: 'Maria', guest_name_key: 'maria', quantity: 2, claims: [{ id: 'c1', quantity: 1 }, { id: 'c2', quantity: 1 }] },
          { guest_name: 'José', guest_name_key: 'jose', quantity: 1, claims: [{ id: 'c3', quantity: 1 }] },
        ],
      });
    const chip = (label: string) =>
      [...page.querySelectorAll<HTMLElement>('.chip')].find((c) => c.querySelector('.chip-label')?.textContent?.trim() === label)!;

    it('o Host vê "−1" ou "Desfazer" em todos os chips, sem token no aparelho', async () => {
      await open([claimed()]);
      expect([...page.querySelectorAll('.chip-label')].map((c) => c.textContent?.trim())).toEqual(['Maria (2)', 'José (1)']);
      expect(buttons(chip('Maria (2)'), '−1')).toHaveLength(1);
      expect(buttons(chip('José (1)'), 'Desfazer')).toHaveLength(1);
    });

    it('"−1" reduz o Claim mais recente do chip pela rota do Host e relê os Items', async () => {
      await open([claimed()]);
      button(chip('Maria (2)'), '−1').click();

      const reduce = http.expectOne('/api/claims/c2/reduce');
      expect(reduce.request.method).toBe('POST');
      reduce.flush(null, NO_CONTENT);
      await flushItems([
        item({
          quantity_claimed: 2,
          quantity_remaining: 1,
          groups: [
            { guest_name: 'Maria', guest_name_key: 'maria', quantity: 1, claims: [{ id: 'c1', quantity: 1 }] },
            { guest_name: 'José', guest_name_key: 'jose', quantity: 1, claims: [{ id: 'c3', quantity: 1 }] },
          ],
        }),
      ]);

      expect(buttons(chip('Maria (1)'), 'Desfazer')).toHaveLength(1);
      expect(page.textContent).toContain('2 de 3 escolhido(s)');
    });

    it('vale também com a List Closed', async () => {
      const closed = { ...LIST, closed: true };
      await open([claimed()], closed);
      button(chip('José (1)'), 'Desfazer').click();

      http.expectOne('/api/claims/c3/reduce').flush(null, NO_CONTENT);
      await flushItems(
        [
          item({
            quantity_claimed: 2,
            quantity_remaining: 1,
            groups: [{ guest_name: 'Maria', guest_name_key: 'maria', quantity: 2, claims: [{ id: 'c1', quantity: 1 }, { id: 'c2', quantity: 1 }] }],
          }),
        ],
        closed,
      );

      expect(page.querySelectorAll('.chip')).toHaveLength(1);
      expect(buttons(chip('Maria (2)'), '−1')).toHaveLength(1);
    });

    it('erro na Reduction aparece no próprio Item, que relê os Items', async () => {
      await open([claimed()]);
      button(chip('José (1)'), 'Desfazer').click();

      http.expectOne('/api/claims/c3/reduce').flush({ error: 'Escolha não encontrada.' }, { status: 404, statusText: 'Not Found' });
      await flushItems([claimed()]);

      expect(page.querySelector('.item')?.textContent).toContain('Escolha não encontrada.');
    });
  });

  it('List de outro Host ou inexistente mostra a mensagem do back-end', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'minhas-listas/:id', component: ListEditorPage }]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/minhas-listas/l1');
    await settle();
    http.expectOne('/api/lists/l1').flush({ error: 'Lista não encontrada.' }, { status: 404, statusText: 'Not Found' });
    await navigation;
    await settle();

    expect(harness.routeNativeElement?.textContent).toContain('Lista não encontrada.');
  });

  describe('tempo real', () => {
    const NEW_CODE = 'zzzzzzzzzz999999';
    const streamUrl = (code: string) => `${environment.sseBaseUrl}/sse/lists/${code}`;

    // O stream aberto pela tela (um só)
    const stream = () => {
      const open = FakeEventSource.open();
      expect(open).toHaveLength(1);
      return open[0]!;
    };

    // O back-end envia um estado pelo stream
    async function push(list: PublicList) {
      stream().send(list);
      await settle();
    }

    it('abre o stream pelo Share link da List depois de carregar', async () => {
      await open([item({})]);
      expect(stream().url).toBe(streamUrl(LIST.shareCode));
    });

    it('um Claim feito por um Guest aparece sem recarregar, com os Items na ordem do Host', async () => {
      await open([item({ id: 'i1', name: 'Copos', sort_order: 1 }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]);
      await push(
        publicList([
          item({ id: 'i2', name: 'Pratos', sort_order: 2 }),
          item({
            id: 'i1',
            name: 'Copos',
            sort_order: 1,
            quantity_claimed: 3,
            quantity_remaining: 0,
            groups: [{ guest_name: 'Maria', guest_name_key: 'maria', quantity: 3, claims: [{ id: 'c1', quantity: 3 }] }],
          }),
        ]),
      );

      expect(itemNames()).toEqual(['Copos', 'Pratos']);
      expect(page.textContent).toContain('3 de 3 escolhido(s)');
      expect([...page.querySelectorAll('.chip-label')].map((c) => c.textContent?.trim())).toEqual(['Maria (3)']);
    });

    it('uma mudança na List feita fora da tela atualiza o cabeçalho e os campos que o Host não está editando', async () => {
      await open([]);
      // O Host começou a editar a mensagem, mas não salvou
      type(page.querySelector<HTMLTextAreaElement>('textarea[name=message]')!, 'Rascunho');
      await settle();

      await push({
        title: 'Chá da Ana e do Beto',
        event_at: null,
        location: 'Rua Nova, 5',
        message: 'Venham cedo!',
        cover_url: null,
        closed: true,
        items: [],
      });

      expect(page.querySelector('h1')?.textContent).toContain('Chá da Ana e do Beto');
      expect(page.textContent).toContain('Encerrada');
      expect(page.querySelector<HTMLInputElement>('input[name=title]')?.value).toBe('Chá da Ana e do Beto');
      expect(page.querySelector<HTMLInputElement>('input[name=location]')?.value).toBe('Rua Nova, 5');
      expect(page.querySelector<HTMLTextAreaElement>('textarea[name=message]')?.value).toBe('Rascunho');
    });

    it('"Gerar novo link" passa a ouvir o stream do código novo', async () => {
      await open([]);
      const old = stream();
      button(page, 'Gerar novo link').click();
      await settle();
      button(modal(), 'Gerar novo link').click();
      http.expectOne('/api/lists/l1/share-code').flush({ ...LIST, shareCode: NEW_CODE, shareUrl: `https://potluck.test/l/${NEW_CODE}` });
      await settle();

      expect(old.closed).toBe(true);
      expect(stream().url).toBe(streamUrl(NEW_CODE));
    });

    it('com o link trocado em outra aba, relê a List e segue o código novo', async () => {
      await open([]);
      stream().fail();
      await settle();
      http.expectOne(`/api/public/lists/${LIST.shareCode}`).flush({ error: 'Esta lista não existe' }, { status: 404, statusText: 'Not Found' });
      await settle();
      http.expectOne('/api/lists/l1').flush({ ...LIST, shareCode: NEW_CODE, shareUrl: `https://potluck.test/l/${NEW_CODE}` });
      await settle();

      expect(stream().url).toBe(streamUrl(NEW_CODE));
      expect(page.querySelector<HTMLInputElement>('.share-url')?.value).toBe(`https://potluck.test/l/${NEW_CODE}`);
      await push(publicList([item({ name: 'Pratos' })]));
      expect(itemNames()).toEqual(['Pratos']);
    });

    it('com a List apagada em outra aba, mostra o erro', async () => {
      await open([]);
      stream().fail();
      await settle();
      http.expectOne(`/api/public/lists/${LIST.shareCode}`).flush({ error: 'Esta lista não existe' }, { status: 404, statusText: 'Not Found' });
      await settle();
      http.expectOne('/api/lists/l1').flush({ error: 'Lista não encontrada.' }, { status: 404, statusText: 'Not Found' });
      await settle();

      expect(page.textContent).toContain('Lista não encontrada.');
      expect(FakeEventSource.open()).toHaveLength(0);
    });

    it('fecha o stream ao sair da tela', async () => {
      await open([]);
      harness.fixture.destroy();
      expect(FakeEventSource.open()).toHaveLength(0);
    });
  });

  describe('imagens', () => {
    const COVER_URL = '/dev/images/lists/l1/cover-a.webp';
    const coverField = () => page.querySelector<HTMLElement>('.cover-section app-image-field')!;
    const messages = () => document.querySelector('.cdk-overlay-container')?.textContent ?? '';

    it('envia a capa já reduzida, mostra, troca e remove sem perder o que o Host está digitando', async () => {
      await open([]);
      expect(coverField().querySelector('img')).toBeNull();
      expect(buttons(coverField(), 'Remover imagem')).toHaveLength(0);
      type(page.querySelector<HTMLInputElement>('input[name=title]')!, 'Rascunho do título');

      pickFile(coverField());
      await settle();
      const upload = http.expectOne('/api/lists/l1/cover');
      expect(upload.request.method).toBe('PUT');
      const body = upload.request.body as FormData;
      expect(body).toBeInstanceOf(FormData);
      const sent = body.get('image') as File;
      expect(sent.type).toBe('image/jpeg');
      expect(await sent.text()).toBe('jpeg reduzido');
      upload.flush({ ...LIST, coverUrl: COVER_URL });
      await settle();

      expect(coverField().querySelector<HTMLImageElement>('img')?.getAttribute('src')).toBe(COVER_URL);
      expect(page.querySelector<HTMLInputElement>('input[name=title]')?.value).toBe('Rascunho do título');

      // Trocar
      expect(buttons(coverField(), 'Trocar imagem')).toHaveLength(1);
      pickFile(coverField());
      await settle();
      http.expectOne('/api/lists/l1/cover').flush({ ...LIST, coverUrl: '/dev/images/lists/l1/cover-b.webp' });
      await settle();
      expect(coverField().querySelector('img')?.getAttribute('src')).toBe('/dev/images/lists/l1/cover-b.webp');

      // Remover
      button(coverField(), 'Remover imagem').click();
      const remove = http.expectOne('/api/lists/l1/cover');
      expect(remove.request.method).toBe('DELETE');
      remove.flush(null, NO_CONTENT);
      await settle();
      expect(coverField().querySelector('img')).toBeNull();
    });

    it('mostra a imagem do Item na lista e, na edição, troca e remove', async () => {
      const withImage = item({ image_url: '/dev/images/lists/l1/items/i1-a.webp' });
      await open([withImage]);
      expect(page.querySelector<HTMLImageElement>('.item img')?.getAttribute('src')).toBe('/dev/images/lists/l1/items/i1-a.webp');

      button(page, 'Editar').click();
      await settle();
      const field = () => page.querySelector<HTMLElement>('.item app-image-field')!;
      pickFile(field());
      await settle();
      const upload = http.expectOne('/api/items/i1/image');
      expect(upload.request.method).toBe('PUT');
      expect(await ((upload.request.body as FormData).get('image') as File).text()).toBe('jpeg reduzido');
      upload.flush({ id: 'i1', listId: 'l1', name: 'Copos', needed: 3, description: null, imageUrl: '/dev/images/lists/l1/items/i1-b.webp', createdAt: LIST.createdAt });
      await flushItems([item({ image_url: '/dev/images/lists/l1/items/i1-b.webp' })]);
      expect(field().querySelector('img')?.getAttribute('src')).toBe('/dev/images/lists/l1/items/i1-b.webp');

      button(field(), 'Remover imagem').click();
      const remove = http.expectOne('/api/items/i1/image');
      expect(remove.request.method).toBe('DELETE');
      remove.flush(null, NO_CONTENT);
      await flushItems([item({})]);
      expect(field().querySelector('img')).toBeNull();
      expect(buttons(field(), 'Enviar imagem')).toHaveLength(1);
    });

    it('imagem que continua grande demais depois de reduzida não é enviada', async () => {
      await open([]);
      resized = new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: 'image/jpeg' });
      pickFile(coverField());
      await settle();
      http.expectNone('/api/lists/l1/cover');
      expect(messages()).toContain('grande demais');
    });

    it('a recusa do back-end aparece em mensagem', async () => {
      await open([]);
      pickFile(coverField());
      await settle();
      http
        .expectOne('/api/lists/l1/cover')
        .flush({ error: 'O arquivo precisa ser uma imagem.' }, { status: 400, statusText: 'Bad Request' });
      await settle();
      expect(messages()).toContain('O arquivo precisa ser uma imagem.');
      expect(coverField().querySelector('img')).toBeNull();
    });
  });
});
