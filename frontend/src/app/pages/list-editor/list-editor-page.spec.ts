import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { provideNzNativeDateAdapter } from 'ng-zorro-antd/core/time';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { NzTypographyComponent } from 'ng-zorro-antd/typography';
import type { ClaimGroup, ItemStatus, PublicList } from '../../api-types';
import { environment } from '../../../environments/environment';
import { HostList } from '../../host/host-list.service';
import { GLOBAL_ICONS } from '../../icons';
import { ImageCropService } from '../../images/image-crop';
import { ImageResizer } from '../../images/image-resizer';
import { FakeEventSource, provideFakeEventSource } from '../../realtime/fake-event-source';
import { LiveStatus } from '../../realtime/live-status';
import { ListEditorPage } from './list-editor-page';
import { RouterTestingHarness } from '@angular/router/testing';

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

function group(name: string, quantity: number, claimIds: string[]): ClaimGroup {
  return {
    guest_name: name,
    guest_name_key: name.toLowerCase(),
    quantity,
    claims: claimIds.map((id) => ({ id, quantity: 1 })),
  };
}

function publicList(items: ItemStatus[], list: HostList = LIST): PublicList {
  return {
    title: list.title,
    event_at: list.eventAt,
    location: list.location,
    message: list.message,
    cover_url: list.coverUrl,
    closed: list.closed,
    items,
  };
}

const NO_CONTENT = { status: 204, statusText: 'No Content' };
const CONFLICT = { status: 409, statusText: 'Conflict' };
const NOT_FOUND = { status: 404, statusText: 'Not Found' };

// O modal de recorte fica fora destes testes (o ImageCropService é trocado), mas a biblioteca dele cria um
// Blob com Uint8Array ao ser importada, o que o jsdom não aceita
vi.mock('ngx-image-cropper', () => ({ ImageCropperComponent: class ImageCropperComponent {} }));

// A tela é grande (drawers, popconfirms, upload): o primeiro teste compila tudo e passa dos 5 s padrão
describe('ListEditorPage', { timeout: 20_000 }, () => {
  let http: HttpTestingController;
  // O que o ImageResizer falso devolve para qualquer foto
  let resized: Blob;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  // Por padrão o recorte devolve a própria foto escolhida; um teste pode trocar por um recorte ou por um cancelamento
  let crop: ReturnType<typeof vi.fn<(file: File, options: { title: string; aspectRatio: number }) => Promise<File | null>>>;

  function configure() {
    crop = vi.fn(async (file: File) => file);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          {
            path: 'minhas-listas/:id',
            component: ListEditorPage,
            providers: [provideNzNativeDateAdapter({ locale: 'pt-BR', firstDayOfWeek: 0 })],
          },
        ]),
        provideFakeEventSource(),
        // Ícones da moldura (o app.config registra no app inteiro)
        provideNzIcons(GLOBAL_ICONS),
        // O jsdom não decodifica imagens: a redução é testada à parte (image-resizer.spec.ts)
        { provide: ImageResizer, useValue: { resize: async () => resized } },
      ],
    });
    // O recorte abre um modal com canvas, que o jsdom não tem: ele é testado à parte (image-crop.spec.ts)
    TestBed.overrideComponent(ListEditorPage, {
      remove: { providers: [ImageCropService] },
      add: { providers: [{ provide: ImageCropService, useValue: { crop } }] },
    });
    http = TestBed.inject(HttpTestingController);
  }

  // Navega para o editor e responde a leitura da List (sem os Items)
  async function start(list: HostList = LIST) {
    configure();
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/minhas-listas/l1');
    await settle();
    http.expectOne('/api/lists/l1').flush(list);
    await settle();
    return navigation;
  }

  // Abre o editor da LIST com os Items dados (na ordem em que a rota pública devolve)
  async function open(items: ItemStatus[], list: HostList = LIST) {
    const navigation = await start(list);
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
  const labelled = (root: ParentNode, label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`)];
  const overlay = () => document.querySelector<HTMLElement>('.cdk-overlay-container')!;
  const messages = () => overlay()?.textContent ?? '';
  const modal = () => document.querySelector<HTMLElement>('.ant-modal')!;
  const drawer = () => document.querySelector<HTMLElement>('.ant-drawer-open .ant-drawer-content');
  const popconfirm = () => document.querySelector<HTMLElement>('.ant-popover')!;
  const itemNames = () => [...page.querySelectorAll('app-editor-item .name')].map((el) => el.textContent?.trim());
  const row = (index = 0) => page.querySelectorAll<HTMLElement>('nz-list-item')[index]!;
  // O link da lateral (o nzEllipsis do jsdom, sem layout, mostraria só "...")
  const shareUrl = () =>
    (harness.fixture.debugElement.query(By.css('.share-url'))?.componentInstance as NzTypographyComponent | undefined)?.nzContent;
  // matchMedia de um celular: nenhuma media query de largura vale
  const phone = () =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }));
  const switchButton = () => page.querySelector<HTMLButtonElement>('.state-switch button')!;

  function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  // Escolhe a foto no <input type="file"> do nz-upload
  function pickFile(field: ParentNode, file = new File(['foto do celular'], 'foto.jpg', { type: 'image/jpeg' })) {
    const input = field.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  // Escolhe uma aba do Segmented da lateral
  async function showTab(label: string) {
    const option = [...page.querySelectorAll<HTMLElement>('.ant-segmented-item')].find((o) => o.textContent?.trim() === label)!;
    option.click();
    await settle();
  }

  async function openDetails() {
    button(page, 'Editar dados').click();
    await settle();
    return drawer()!;
  }

  async function openAdd() {
    button(page, 'Adicionar item').click();
    await settle();
    return drawer()!;
  }

  beforeEach(() => {
    resized = new Blob(['jpeg reduzido'], { type: 'image/jpeg' });
  });

  afterEach(() => {
    http.verify();
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.remove());
    vi.unstubAllGlobals();
  });

  describe('estados da tela', () => {
    it('mostra o skeleton enquanto carrega', async () => {
      const navigation = await start();
      expect(harness.routeNativeElement?.querySelector('app-editor-skeleton')).not.toBeNull();
      http.expectOne(`/api/public/lists/${LIST.shareCode}`).flush(publicList([]));
      await navigation;
      await settle();
      expect(harness.routeNativeElement?.querySelector('app-editor-skeleton')).toBeNull();
    });

    it('List de outro Host ou inexistente mostra o 404 com o caminho de volta', async () => {
      configure();
      harness = await RouterTestingHarness.create();
      const navigation = harness.navigateByUrl('/minhas-listas/l1');
      await settle();
      http.expectOne('/api/lists/l1').flush({ error: 'Lista não encontrada.' }, NOT_FOUND);
      await navigation;
      await settle();
      page = harness.routeNativeElement!;

      expect(page.textContent).toContain('404');
      expect(page.querySelector('.ant-result-title')?.textContent).toContain('Lista não encontrada');
      expect(page.textContent).toContain('Ela pode ter sido apagada, ou o endereço está errado.');
      expect(button(page, 'Voltar para Minhas listas').getAttribute('href')).toBe('/minhas-listas');
    });

    it('erro de rede mostra "Tentar de novo", que carrega de novo', async () => {
      configure();
      harness = await RouterTestingHarness.create();
      const navigation = harness.navigateByUrl('/minhas-listas/l1');
      await settle();
      http.expectOne('/api/lists/l1').error(new ProgressEvent('error'));
      await navigation;
      await settle();
      page = harness.routeNativeElement!;
      expect(page.textContent).toContain('Não deu para carregar a lista');
      expect(page.textContent).toContain('Verifique sua conexão e tente de novo.');

      button(page, 'Tentar de novo').click();
      await settle();
      http.expectOne('/api/lists/l1').flush(LIST);
      await flushItems([item({})]);
      expect(itemNames()).toEqual(['Copos']);
    });

    it('List sem Items mostra o vazio, que abre o drawer de adicionar', async () => {
      await open([]);
      expect(page.textContent).toContain('Sua lista ainda está vazia');
      expect(page.textContent).toContain('Comece pelo que mais faz falta na casa nova: copos, toalhas, panelas…');
      expect(page.textContent).toContain('0 de 100');

      button(page, 'Adicionar o primeiro item').click();
      await settle();
      expect(drawer()?.querySelector('.ant-drawer-title')?.textContent).toContain('Adicionar item');
    });
  });

  it('mostra o cabeçalho e os Items na ordem do Host, mesmo que a visão do Guest seja outra', async () => {
    // Na visão do Guest, o Item Complete vai para o fim
    await open(
      [
        item({ id: 'i2', name: 'Pratos', sort_order: 2, description: 'Brancos, fundos' }),
        item({ id: 'i1', name: 'Copos', sort_order: 1, quantity_claimed: 3, quantity_remaining: 0 }),
      ],
      { ...LIST, eventAt: new Date(2026, 10, 15, 16, 0).toISOString(), message: 'Venham!' },
    );

    expect(page.querySelector('h1')?.textContent).toContain('Chá da Ana');
    expect(page.textContent).toContain('Domingo, 15 de novembro às 16h');
    expect(page.textContent).toContain('Rua das Flores, 10');
    expect(page.textContent).toContain('Venham!');
    expect(itemNames()).toEqual(['Copos', 'Pratos']);
    expect(row(0).textContent).toContain('Completo ✓');
    expect(row(0).textContent).toContain('3 de 3 escolhido(s)');
    expect(row(0).querySelector('[role=progressbar]')?.getAttribute('aria-label')).toBe('3 de 3 escolhido(s)');
    expect(row(1).textContent).toContain('Brancos, fundos');
    expect(page.textContent).toContain('2 de 100');
  });

  describe('lateral', () => {
    it('Compartilhar (padrão): link sem o https://, QR Code e "Ver como convidado"', async () => {
      await open([]);
      expect(shareUrl()).toBe(`${window.location.host}/l/abcdefghij012345`);
      expect(page.querySelector('nz-qrcode')).not.toBeNull();
      expect(button(page, 'Ver como convidado').getAttribute('href')).toBe('/l/abcdefghij012345');
      expect(page.textContent).toContain('Quem apontar a câmera para o código abre a lista direto, sem digitar nada.');
    });

    it('"Copiar" copia o Share link e avisa', async () => {
      await open([]);
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
      button(page, 'Copiar').click();
      await settle();
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/l/${LIST.shareCode}`);
      expect(messages()).toContain('Link copiado.');
    });

    it('Resumo: Items completos, unidades, Guests distintos e o estado da List', async () => {
      await open([
        item({ id: 'i1', quantity_needed: 2, quantity_claimed: 2, quantity_remaining: 0, groups: [group('Maria', 2, ['c1', 'c2'])] }),
        item({ id: 'i2', quantity_needed: 4, quantity_claimed: 1, quantity_remaining: 3, groups: [group('Maria', 1, ['c3'])] }),
        item({ id: 'i3', quantity_needed: 1, quantity_claimed: 1, quantity_remaining: 0, groups: [group('José', 1, ['c4'])] }),
      ]);
      await showTab('Resumo');

      const stats = [...page.querySelectorAll('nz-statistic')].map((s) => s.textContent?.replace(/\s+/g, ''));
      expect(stats).toEqual(['Itenscompletos2/3', 'Unidades4/7', 'Convidados2']);
      expect(page.textContent).toContain('Lista aberta');
      expect(page.textContent).toContain('Convidados podem escolher itens.');
    });

    it('"Gerar novo link" pede confirmação no Popconfirm e mostra o link novo', async () => {
      await open([]);
      page.querySelector<HTMLButtonElement>('.new-link')!.click();
      await settle();
      expect(popconfirm().textContent).toContain('O link atual para de funcionar na hora. Quem já recebeu precisa do novo.');
      button(popconfirm(), 'Gerar novo link').click();
      await settle();

      const req = http.expectOne('/api/lists/l1/share-code');
      expect(req.request.method).toBe('POST');
      req.flush({ ...LIST, shareCode: 'zzzzzzzzzz999999', shareUrl: 'https://potluck.test/l/zzzzzzzzzz999999' });
      await settle();
      expect(shareUrl()).toBe(`${window.location.host}/l/zzzzzzzzzz999999`);
      expect(button(page, 'Ver como convidado').getAttribute('href')).toBe('/l/zzzzzzzzzz999999');
      expect(messages()).toContain('Novo link gerado. O antigo parou de funcionar.');
    });

    it('o switch encerra e reabre sem confirmação, com o rótulo e a tag "Encerrada"', async () => {
      await open([]);
      expect(switchButton().getAttribute('role')).toBe('switch');
      expect(switchButton().getAttribute('aria-checked')).toBe('true');
      expect(switchButton().getAttribute('aria-label')).toBe('Encerrar lista');

      switchButton().click();
      await settle();
      // Enquanto salva, o switch gira
      expect(switchButton().classList).toContain('ant-switch-loading');
      http.expectOne('/api/lists/l1/close').flush({ ...LIST, closed: true });
      await settle();
      expect(page.querySelector('app-list-header')?.textContent).toContain('Encerrada');
      expect(page.querySelector('.state-switch')?.textContent).toContain('Lista encerrada');
      expect(switchButton().getAttribute('aria-checked')).toBe('false');
      expect(switchButton().getAttribute('aria-label')).toBe('Reabrir lista');
      expect(messages()).toContain('Lista encerrada.');

      switchButton().click();
      await settle();
      http.expectOne('/api/lists/l1/reopen').flush(LIST);
      await settle();
      expect(page.querySelector('app-list-header')?.textContent).not.toContain('Encerrada');
      expect(messages()).toContain('Lista reaberta.');
    });

    it('o botão da aba Resumo também encerra', async () => {
      await open([]);
      await showTab('Resumo');
      button(page, 'Encerrar lista').click();
      await settle();
      http.expectOne('/api/lists/l1/close').flush({ ...LIST, closed: true });
      await settle();
      expect(page.textContent).toContain('Convidados só veem; não escolhem.');
      expect(buttons(page, 'Reabrir lista')).toHaveLength(1);
    });

    it('no celular, a lateral fica recolhida no topo com o resumo', async () => {
      phone();
      await open([item({ quantity_claimed: 3, quantity_remaining: 0 }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]);
      const header = page.querySelector<HTMLElement>('.ant-collapse-header')!;
      expect(header.textContent).toContain('Resumo e compartilhamento');
      expect(header.textContent).toContain('1/2 completos');
      expect(page.querySelector('nz-affix')).toBeNull();
      expect(page.querySelector('.ant-collapse-item-active')).toBeNull();

      header.click();
      await settle();
      expect(page.querySelector('.ant-collapse-item-active')).not.toBeNull();
      expect(shareUrl()).toBe(`${window.location.host}/l/abcdefghij012345`);
    });
  });

  describe('dados da List (drawer)', () => {
    it('abre com os valores atuais, conta o título e avisa sobre o local', async () => {
      await open([]);
      const details = await openDetails();
      expect(details.querySelector('.ant-drawer-title')?.textContent).toContain('Dados da lista');
      expect(details.querySelector<HTMLInputElement>('#list-title')?.value).toBe('Chá da Ana');
      expect(details.textContent).toContain('10/120');
      expect(details.querySelector<HTMLInputElement>('#list-location')?.value).toBe('Rua das Flores, 10');
      expect(details.textContent).toContain('Visível para todos com o link.');

      type(details.querySelector<HTMLInputElement>('#list-title')!, 'Chá');
      await settle();
      expect(details.textContent).toContain('3/120');
    });

    it('salva título, data, local e mensagem; campo opcional vazio vira null', async () => {
      await open([]);
      const details = await openDetails();
      type(details.querySelector<HTMLInputElement>('#list-title')!, '  Chá da Ana e do Beto ');
      type(details.querySelector<HTMLInputElement>('#list-location')!, '   ');
      type(details.querySelector<HTMLTextAreaElement>('#list-message')!, 'Venham!');

      // DatePicker com hora: digitar no formato dd/MM/yyyy HH:mm e confirmar com Enter
      const picker = details.querySelector<HTMLElement>('nz-date-picker')!;
      picker.click();
      await settle();
      const dateInput = details.querySelector<HTMLInputElement>('#list-event-at')!;
      dateInput.focus();
      type(dateInput, '20/11/2026 19:00');
      dateInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
      await settle();

      button(drawer()!.parentElement!, 'Salvar').click();
      await settle();
      const save = http.expectOne('/api/lists/l1');
      expect(save.request.method).toBe('PATCH');
      expect(save.request.body).toEqual({
        title: 'Chá da Ana e do Beto',
        eventAt: new Date(2026, 10, 20, 19, 0).toISOString(),
        location: null,
        message: 'Venham!',
      });
      // Salvando: campos desativados
      expect(details.querySelector<HTMLInputElement>('#list-title')?.disabled).toBe(true);
      save.flush({ ...LIST, title: 'Chá da Ana e do Beto', location: null, message: 'Venham!' });
      await settle();

      expect(page.querySelector('h1')?.textContent).toContain('Chá da Ana e do Beto');
      expect(drawer()).toBeNull();
      expect(messages()).toContain('Lista salva.');
    });

    it('título vazio não salva; erro do back-end mantém o drawer aberto', async () => {
      await open([]);
      const details = await openDetails();
      type(details.querySelector<HTMLInputElement>('#list-title')!, '   ');
      await settle();
      const save = () => button(drawer()!.parentElement!, 'Salvar');
      expect(save().disabled).toBe(true);

      type(details.querySelector<HTMLInputElement>('#list-title')!, 'Outro');
      await settle();
      save().click();
      await settle();
      http.expectOne('/api/lists/l1').flush({ error: 'Título grande demais.' }, { status: 400, statusText: 'Bad Request' });
      await settle();
      expect(messages()).toContain('Título grande demais.');
      expect(drawer()).not.toBeNull();
    });
  });

  it('"Apagar lista" só libera com o título digitado e volta para Minhas listas', async () => {
    await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    expect(page.textContent).toContain('Zona de perigo');
    button(page, 'Apagar lista').click();
    await settle();

    const ok = () => button(modal(), 'Apagar lista');
    expect(modal().textContent).toContain('Isso apaga a lista, os itens, as escolhas dos convidados e as imagens. Não tem volta.');
    expect(ok().disabled).toBe(true);
    type(document.querySelector<HTMLInputElement>('#confirm-title')!, 'Chá da Bia');
    await settle();
    expect(ok().disabled).toBe(true);
    type(document.querySelector<HTMLInputElement>('#confirm-title')!, 'Chá da Ana');
    await settle();
    ok().click();
    await settle();

    const remove = http.expectOne('/api/lists/l1');
    expect(remove.request.method).toBe('DELETE');
    expect(remove.request.body).toEqual({ confirmTitle: 'Chá da Ana' });
    // Apagando: cancelar desativado
    expect(button(modal(), 'Cancelar').disabled).toBe(true);
    remove.flush(null, NO_CONTENT);
    await settle();
    expect(navigate).toHaveBeenCalledWith('/minhas-listas');
    expect(messages()).toContain('Lista apagada.');
  });

  describe('adicionar e editar Item', () => {
    it('adiciona um Item pelo drawer, que fecha com toast', async () => {
      await open([]);
      const form = await openAdd();
      const add = () => button(drawer()!.parentElement!, 'Adicionar');
      expect(add().disabled).toBe(true);
      type(form.querySelector<HTMLInputElement>('#item-name')!, ' Copos ');
      for (let i = 0; i < 5; i++) labelled(form, 'Mais uma unidade')[0]!.click();
      await settle();
      expect(form.querySelector<HTMLInputElement>('#item-needed')?.value).toBe('6');
      add().click();
      await settle();

      const create = http.expectOne('/api/lists/l1/items');
      expect(create.request.body).toEqual({ name: 'Copos', needed: 6, description: null });
      // Salvando: campos desativados
      expect(form.querySelector<HTMLInputElement>('#item-name')?.disabled).toBe(true);
      create.flush({ id: 'i1' });
      await flushItems([item({ name: 'Copos', quantity_needed: 6, quantity_remaining: 6 })]);

      expect(itemNames()).toEqual(['Copos']);
      expect(drawer()).toBeNull();
      expect(messages()).toContain('Item adicionado.');
    });

    it('a imagem escolhida para um Item novo sobe depois de criar o Item', async () => {
      await open([]);
      const form = await openAdd();
      type(form.querySelector<HTMLInputElement>('#item-name')!, 'Copos');
      pickFile(form.querySelector('app-item-form')!);
      await settle();
      http.expectNone('/api/items/i9/image');
      button(drawer()!.parentElement!, 'Adicionar').click();
      await settle();

      http.expectOne('/api/lists/l1/items').flush({ id: 'i9' });
      await settle();
      const upload = http.expectOne('/api/items/i9/image');
      expect(upload.request.method).toBe('PUT');
      expect(await ((upload.request.body as FormData).get('image') as File).text()).toBe('jpeg reduzido');
      upload.flush({ id: 'i9', imageUrl: '/dev/images/i9.webp' });
      await flushItems([item({ id: 'i9', image_url: '/dev/images/i9.webp' })]);
      expect(row(0).querySelector('img')?.getAttribute('src')).toBe('/dev/images/i9.webp');
    });

    it('o limite de Items aparece no próprio formulário', async () => {
      await open([]);
      const form = await openAdd();
      type(form.querySelector<HTMLInputElement>('#item-name')!, 'Copos');
      await settle();
      button(drawer()!.parentElement!, 'Adicionar').click();
      await settle();
      http.expectOne('/api/lists/l1/items').flush({ error: 'Esta lista atingiu o limite de 100 itens.' }, CONFLICT);
      await settle();
      expect(form.querySelector('[role=alert]')?.textContent).toContain('Esta lista atingiu o limite de 100 itens.');
      expect(drawer()).not.toBeNull();
    });

    it('a proteção dos Claims aparece no formulário, sem fechar o drawer', async () => {
      await open([item({ quantity_claimed: 2, quantity_remaining: 1, groups: [group('Maria', 2, ['c1', 'c2'])] })]);
      labelled(page, 'Editar item')[0]!.click();
      await settle();
      const form = drawer()!;
      expect(form.querySelector('.ant-drawer-title')?.textContent).toContain('Editar item');
      expect(form.querySelector<HTMLInputElement>('#item-name')?.value).toBe('Copos');
      labelled(form, 'Menos uma unidade')[0]!.click();
      labelled(form, 'Menos uma unidade')[0]!.click();
      await settle();
      button(drawer()!.parentElement!, 'Salvar').click();
      await settle();

      const save = http.expectOne('/api/items/i1');
      expect(save.request.body).toEqual({ name: 'Copos', needed: 1, description: null });
      save.flush({ error: 'Já há 2 unidade(s) escolhida(s). Cancele as escolhas antes.' }, CONFLICT);
      await settle();

      expect(form.querySelector('[role=alert]')?.textContent).toContain('Já há 2 unidade(s) escolhida(s). Cancele as escolhas antes.');
      expect(form.querySelector('.ant-form-item-has-error')).not.toBeNull();
      expect(drawer()).not.toBeNull();

      // Mexer na quantidade tira o erro
      labelled(form, 'Mais uma unidade')[0]!.click();
      await settle();
      expect(form.querySelector('[role=alert]')).toBeNull();
    });

    it('salvar a edição fecha o drawer com toast', async () => {
      await open([item({})]);
      labelled(page, 'Editar item')[0]!.click();
      await settle();
      type(drawer()!.querySelector<HTMLInputElement>('#item-name')!, 'Copos de vidro');
      await settle();
      button(drawer()!.parentElement!, 'Salvar').click();
      await settle();
      http.expectOne('/api/items/i1').flush({});
      await flushItems([item({ name: 'Copos de vidro' })]);
      expect(itemNames()).toEqual(['Copos de vidro']);
      expect(drawer()).toBeNull();
      expect(messages()).toContain('Item salvo.');
    });

    it('no celular, o formulário do Item abre num modal em tela cheia', async () => {
      phone();
      await open([]);
      button(page, 'Adicionar item').click();
      await settle();
      expect(document.querySelector('.pl-fullscreen-modal .ant-modal-title')?.textContent).toContain('Adicionar item');
      expect(modal().querySelector('#item-name')).not.toBeNull();
    });
  });

  describe('apagar e mover Items', () => {
    it('apagar pede confirmação no Popconfirm e some com toast', async () => {
      await open([item({})]);
      labelled(page, 'Apagar item')[0]!.click();
      await settle();
      expect(popconfirm().textContent).toContain('Apagar “Copos”? As escolhas dos convidados nesse item também somem.');
      button(popconfirm(), 'Apagar').click();
      await settle();

      const remove = http.expectOne('/api/items/i1');
      expect(remove.request.method).toBe('DELETE');
      // O OK do Popconfirm fica em loading até responder
      expect(button(popconfirm(), 'Apagar').classList).toContain('ant-btn-loading');
      remove.flush(null, NO_CONTENT);
      await flushItems([]);
      expect(itemNames()).toEqual([]);
      expect(messages()).toContain('Item apagado.');
    });

    it('apagar Item com Claims mostra a recusa no próprio Item', async () => {
      await open([item({ quantity_claimed: 1, quantity_remaining: 2 })]);
      labelled(page, 'Apagar item')[0]!.click();
      await settle();
      button(popconfirm(), 'Apagar').click();
      await settle();

      const remove: TestRequest = http.expectOne('/api/items/i1');
      remove.flush({ error: 'Já há 1 unidade(s) escolhida(s). Cancele as escolhas antes.' }, CONFLICT);
      await settle();
      expect(row(0).textContent).toContain('Já há 1 unidade(s) escolhida(s)');
    });

    it('↑/↓ movem o Item; na ponta o botão fica desativado e, enquanto move, todas as ações esperam', async () => {
      await open([item({ id: 'i1', name: 'Copos', sort_order: 1 }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]);
      const [upFirst, upSecond] = labelled(page, 'Subir');
      const [downFirst, downSecond] = labelled(page, 'Descer');
      expect(upFirst!.disabled).toBe(true);
      expect(downSecond!.disabled).toBe(true);
      expect(downFirst!.disabled).toBe(false);

      upSecond!.click();
      await settle();
      const move = http.expectOne('/api/items/i2/move');
      expect(move.request.body).toEqual({ direction: -1 });
      expect([...labelled(page, 'Editar item'), ...labelled(page, 'Apagar item'), ...labelled(page, 'Descer')].every((b) => b.disabled)).toBe(
        true,
      );
      move.flush(null, NO_CONTENT);
      await flushItems([item({ id: 'i2', name: 'Pratos', sort_order: 1 }), item({ id: 'i1', name: 'Copos', sort_order: 2 })]);

      expect(itemNames()).toEqual(['Pratos', 'Copos']);
      expect(labelled(page, 'Editar item').every((b) => !b.disabled)).toBe(true);
    });
  });

  describe('chips de Claims com "−1"/"Desfazer" (regra 24)', () => {
    const claimed = () =>
      item({
        quantity_claimed: 3,
        quantity_remaining: 0,
        groups: [group('Maria', 2, ['c1', 'c2']), { ...group('José', 1, ['c3']), guest_name_key: 'jose' }],
      });
    const chip = (label: string) =>
      [...page.querySelectorAll<HTMLElement>('.chip')].find((c) => c.querySelector('.chip-label')?.textContent?.trim() === label)!;

    it('o Host vê "−1" ou "Desfazer" em todos os chips, sem token no aparelho', async () => {
      await open([claimed()]);
      expect([...page.querySelectorAll('.chip-label')].map((c) => c.textContent?.trim())).toEqual(['Maria (2)', 'José (1)']);
      expect(buttons(chip('Maria (2)'), '−1')).toHaveLength(1);
      expect(buttons(chip('José (1)'), 'Desfazer')).toHaveLength(1);
      expect(chip('Maria (2)').querySelector('button')?.getAttribute('aria-label')).toBe('Tirar 1 unidade de Maria');
    });

    it('"−1" reduz o Claim mais recente do chip pela rota do Host, com toast', async () => {
      await open([claimed()]);
      button(chip('Maria (2)'), '−1').click();
      await settle();

      const reduce = http.expectOne('/api/claims/c2/reduce');
      expect(reduce.request.method).toBe('POST');
      // Uma Reduction por vez: todos os botões de chip desativados, o chip clicado meio apagado
      expect([...page.querySelectorAll<HTMLButtonElement>('.chip button')].every((b) => b.disabled)).toBe(true);
      expect(chip('Maria (2)').classList).toContain('chip-busy');
      reduce.flush(null, NO_CONTENT);
      await flushItems([
        item({
          quantity_claimed: 2,
          quantity_remaining: 1,
          groups: [group('Maria', 1, ['c1']), { ...group('José', 1, ['c3']), guest_name_key: 'jose' }],
        }),
      ]);

      expect(buttons(chip('Maria (1)'), 'Desfazer')).toHaveLength(1);
      expect(page.textContent).toContain('2 de 3 escolhido(s)');
      expect(messages()).toContain('Escolha desfeita.');
    });

    it('vale também com a List Closed', async () => {
      const closed = { ...LIST, closed: true };
      await open([claimed()], closed);
      button(chip('José (1)'), 'Desfazer').click();
      await settle();

      http.expectOne('/api/claims/c3/reduce').flush(null, NO_CONTENT);
      await flushItems([item({ quantity_claimed: 2, quantity_remaining: 1, groups: [group('Maria', 2, ['c1', 'c2'])] })], closed);

      expect(page.querySelectorAll('.chip')).toHaveLength(1);
      expect(buttons(chip('Maria (2)'), '−1')).toHaveLength(1);
    });

    it('erro na Reduction aparece no próprio Item, que relê os Items', async () => {
      await open([claimed()]);
      button(chip('José (1)'), 'Desfazer').click();
      await settle();

      http.expectOne('/api/claims/c3/reduce').flush({ error: 'Escolha não encontrada.' }, NOT_FOUND);
      await flushItems([claimed()]);

      expect(row(0).textContent).toContain('Escolha não encontrada.');
    });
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

    it('abre o stream pelo Share link da List e acende o "ao vivo"', async () => {
      await open([item({})]);
      expect(stream().url).toBe(streamUrl(LIST.shareCode));
      await push(publicList([item({})]));
      expect(TestBed.inject(LiveStatus).state()).toBe('connected');
    });

    it('um Claim feito por um Guest aparece sem recarregar, com realce no Item e chip novo', async () => {
      await open([item({ id: 'i1', name: 'Copos', sort_order: 1 }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]);
      await push(
        publicList([
          item({ id: 'i2', name: 'Pratos', sort_order: 2 }),
          item({ id: 'i1', name: 'Copos', sort_order: 1, quantity_claimed: 3, quantity_remaining: 0, groups: [group('Maria', 3, ['c1'])] }),
        ]),
      );

      expect(itemNames()).toEqual(['Copos', 'Pratos']);
      expect(page.textContent).toContain('3 de 3 escolhido(s)');
      expect([...page.querySelectorAll('.chip-label')].map((c) => c.textContent?.trim())).toEqual(['Maria (3)']);
      expect(row(0).classList).toContain('pl-flash');
      expect(row(1).classList).not.toContain('pl-flash');
      expect(page.querySelector('.chip')?.classList).toContain('pl-pop');
    });

    it('a mudança no Item de uma ação deste aparelho não pisca; a dos outros, sim', async () => {
      await open([item({ id: 'i1', name: 'Copos', sort_order: 1 }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]);
      labelled(page, 'Apagar item')[0]!.click();
      await settle();
      button(popconfirm(), 'Apagar').click();
      await settle();
      const remove = http.expectOne('/api/items/i1');

      // O stream chega antes da resposta: o Item apagado aqui não pisca; o que outro Guest mudou, sim
      await push(
        publicList([
          item({ id: 'i1', name: 'Copos', sort_order: 1, description: 'x' }),
          item({ id: 'i2', name: 'Pratos', sort_order: 2, quantity_claimed: 1, quantity_remaining: 2 }),
        ]),
      );
      expect(row(0).classList).not.toContain('pl-flash');
      expect(row(1).classList).toContain('pl-flash');

      remove.flush(null, NO_CONTENT);
      await flushItems([item({ id: 'i2', name: 'Pratos', sort_order: 2, quantity_claimed: 1, quantity_remaining: 2 })]);
      expect(itemNames()).toEqual(['Pratos']);
    });

    it('uma mudança na List feita fora da tela atualiza o cabeçalho e os campos que o Host não está editando', async () => {
      await open([]);
      const details = await openDetails();
      // O Host começou a editar a mensagem, mas não salvou
      type(details.querySelector<HTMLTextAreaElement>('#list-message')!, 'Rascunho');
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
      expect(page.querySelector('app-list-header')?.textContent).toContain('Encerrada');
      expect(details.querySelector<HTMLInputElement>('#list-title')?.value).toBe('Chá da Ana e do Beto');
      expect(details.querySelector<HTMLInputElement>('#list-location')?.value).toBe('Rua Nova, 5');
      expect(details.querySelector<HTMLTextAreaElement>('#list-message')?.value).toBe('Rascunho');
    });

    it('"Gerar novo link" passa a ouvir o stream do código novo', async () => {
      await open([]);
      const old = stream();
      page.querySelector<HTMLButtonElement>('.new-link')!.click();
      await settle();
      button(popconfirm(), 'Gerar novo link').click();
      await settle();
      http.expectOne('/api/lists/l1/share-code').flush({ ...LIST, shareCode: NEW_CODE, shareUrl: `https://potluck.test/l/${NEW_CODE}` });
      await settle();

      expect(old.closed).toBe(true);
      expect(stream().url).toBe(streamUrl(NEW_CODE));
    });

    it('com o link trocado em outra aba, relê a List e segue o código novo', async () => {
      await open([]);
      stream().fail();
      await settle();
      http.expectOne(`/api/public/lists/${LIST.shareCode}`).flush({ error: 'Esta lista não existe' }, NOT_FOUND);
      await settle();
      http.expectOne('/api/lists/l1').flush({ ...LIST, shareCode: NEW_CODE, shareUrl: `https://potluck.test/l/${NEW_CODE}` });
      await settle();

      expect(stream().url).toBe(streamUrl(NEW_CODE));
      expect(shareUrl()).toBe(`${window.location.host}/l/${NEW_CODE}`);
      await push(publicList([item({ name: 'Pratos' })]));
      expect(itemNames()).toEqual(['Pratos']);
    });

    it('com a List apagada em outra aba, mostra o 404', async () => {
      await open([]);
      stream().fail();
      await settle();
      http.expectOne(`/api/public/lists/${LIST.shareCode}`).flush({ error: 'Esta lista não existe' }, NOT_FOUND);
      await settle();
      http.expectOne('/api/lists/l1').flush({ error: 'Lista não encontrada.' }, NOT_FOUND);
      await settle();

      expect(page.textContent).toContain('Lista não encontrada');
      expect(FakeEventSource.open()).toHaveLength(0);
    });

    it('Item em edição apagado em outro lugar fecha o drawer', async () => {
      await open([item({})]);
      labelled(page, 'Editar item')[0]!.click();
      await settle();
      expect(drawer()).not.toBeNull();
      await push(publicList([]));
      expect(drawer()).toBeNull();
    });

    it('fecha o stream ao sair da tela', async () => {
      await open([]);
      harness.fixture.destroy();
      expect(FakeEventSource.open()).toHaveLength(0);
    });
  });

  describe('imagens', () => {
    const COVER_URL = '/dev/images/lists/l1/cover-a.webp';
    const header = () => page.querySelector<HTMLElement>('app-list-header')!;
    const coverImage = () => header().querySelector<HTMLImageElement>('.cover-image');

    it('envia a capa já reduzida, mostra, troca e remove sem perder o que o Host está digitando', async () => {
      await open([]);
      expect(coverImage()).toBeNull();
      expect(buttons(header(), 'Enviar capa')).toHaveLength(1);
      expect(labelled(header(), 'Remover capa')).toHaveLength(0);
      const details = await openDetails();
      type(details.querySelector<HTMLInputElement>('#list-title')!, 'Rascunho do título');

      pickFile(header());
      await settle();
      const upload = http.expectOne('/api/lists/l1/cover');
      expect(upload.request.method).toBe('PUT');
      const body = upload.request.body as FormData;
      expect(body).toBeInstanceOf(FormData);
      const sent = body.get('image') as File;
      expect(sent.type).toBe('image/jpeg');
      expect(await sent.text()).toBe('jpeg reduzido');
      // Enviando: a imagem fica meio apagada e o botão gira
      expect(header().querySelector('.cover')?.classList).toContain('cover-busy');
      upload.flush({ ...LIST, coverUrl: COVER_URL });
      await settle();

      expect(coverImage()?.getAttribute('src')).toBe(COVER_URL);
      expect(details.querySelector<HTMLInputElement>('#list-title')?.value).toBe('Rascunho do título');
      expect(messages()).toContain('Capa enviada.');

      // Trocar
      expect(buttons(header(), 'Trocar capa')).toHaveLength(1);
      pickFile(header());
      await settle();
      http.expectOne('/api/lists/l1/cover').flush({ ...LIST, coverUrl: '/dev/images/lists/l1/cover-b.webp' });
      await settle();
      expect(coverImage()?.getAttribute('src')).toBe('/dev/images/lists/l1/cover-b.webp');

      // Remover
      labelled(header(), 'Remover capa')[0]!.click();
      await settle();
      const remove = http.expectOne('/api/lists/l1/cover');
      expect(remove.request.method).toBe('DELETE');
      remove.flush(null, NO_CONTENT);
      await settle();
      expect(coverImage()).toBeNull();
      expect(messages()).toContain('Capa removida.');
    });

    it('mostra a miniatura do Item e, na edição, troca e remove a imagem na hora', async () => {
      const withImage = item({ image_url: '/dev/images/lists/l1/items/i1-a.webp' });
      await open([withImage]);
      expect(row(0).querySelector('img')?.getAttribute('src')).toBe('/dev/images/lists/l1/items/i1-a.webp');

      labelled(page, 'Editar item')[0]!.click();
      await settle();
      const field = () => drawer()!.querySelector<HTMLElement>('app-item-form')!;
      expect(field().querySelector('.image-preview')?.getAttribute('src')).toBe('/dev/images/lists/l1/items/i1-a.webp');
      pickFile(field());
      await settle();
      const upload = http.expectOne('/api/items/i1/image');
      expect(upload.request.method).toBe('PUT');
      expect(await ((upload.request.body as FormData).get('image') as File).text()).toBe('jpeg reduzido');
      upload.flush({ id: 'i1', imageUrl: '/dev/images/lists/l1/items/i1-b.webp' });
      await flushItems([item({ image_url: '/dev/images/lists/l1/items/i1-b.webp' })]);
      expect(field().querySelector('.image-preview')?.getAttribute('src')).toBe('/dev/images/lists/l1/items/i1-b.webp');
      expect(messages()).toContain('Imagem enviada.');

      button(field(), 'Remover imagem').click();
      await settle();
      const remove = http.expectOne('/api/items/i1/image');
      expect(remove.request.method).toBe('DELETE');
      remove.flush(null, NO_CONTENT);
      await flushItems([item({})]);
      expect(field().querySelector('.image-preview')).toBeNull();
      expect(messages()).toContain('Imagem removida.');
    });

    it('imagem que continua grande demais depois de reduzida não é enviada', async () => {
      await open([]);
      resized = new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: 'image/jpeg' });
      pickFile(header());
      await settle();
      http.expectNone('/api/lists/l1/cover');
      expect(messages()).toContain('grande demais');
    });

    it('a capa passa pelo recorte em 16:9 e o que é enviado é o recorte', async () => {
      await open([]);
      const picked = new File(['foto grande'], 'foto.png', { type: 'image/png' });
      const cropped = new File(['recorte'], 'foto.jpg', { type: 'image/jpeg' });
      crop.mockResolvedValueOnce(cropped);
      pickFile(header(), picked);
      await settle();
      expect(crop).toHaveBeenCalledWith(picked, { title: 'Recortar capa', aspectRatio: 16 / 9 });
      http.expectOne('/api/lists/l1/cover').flush({ ...LIST, coverUrl: '/dev/images/lists/l1/cover-c.webp' });
      await settle();
      expect(coverImage()?.getAttribute('src')).toBe('/dev/images/lists/l1/cover-c.webp');
    });

    it('cancelar o recorte da capa não envia nada', async () => {
      await open([]);
      crop.mockResolvedValueOnce(null);
      pickFile(header());
      await settle();
      expect(crop).toHaveBeenCalledTimes(1);
      http.expectNone('/api/lists/l1/cover');
      expect(messages()).not.toContain('Capa enviada.');
    });

    it('a imagem do item passa pelo recorte quadrado, e cancelar não envia nada', async () => {
      await open([item({ id: 'i1', image_url: null })]);
      labelled(page, 'Editar item')[0]!.click();
      await settle();
      const field = () => drawer()!.querySelector<HTMLElement>('app-item-form')!;
      crop.mockResolvedValueOnce(null);
      pickFile(field());
      await settle();
      expect(crop).toHaveBeenCalledWith(expect.any(File), { title: 'Recortar imagem do item', aspectRatio: 1 });
      http.expectNone('/api/items/i1/image');
    });

    it('a recusa do back-end aparece em mensagem', async () => {
      await open([]);
      pickFile(header());
      await settle();
      http.expectOne('/api/lists/l1/cover').flush({ error: 'O arquivo precisa ser uma imagem.' }, { status: 400, statusText: 'Bad Request' });
      await settle();
      expect(messages()).toContain('O arquivo precisa ser uma imagem.');
      expect(coverImage()).toBeNull();
    });
  });
});
