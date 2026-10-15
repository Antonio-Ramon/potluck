import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { shortEventDate } from '../../event-date';
import { HostListSummary } from '../../host/host-list.service';
import { GLOBAL_ICONS } from '../../icons';
import { Host, SessionService } from '../../session/session.service';
import { MyListsPage } from './my-lists-page';

const ANA: Host = { id: 'h1', name: 'Ana Souza', email: 'ana@example.com', avatarUrl: null, maxLists: 2 };

function summary(overrides: Partial<HostListSummary>): HostListSummary {
  return {
    id: 'l1',
    title: 'Chá da Ana',
    eventAt: null,
    location: null,
    message: null,
    shareCode: 'abcdefghij012345',
    shareUrl: 'https://potluck.test/l/abcdefghij012345',
    closed: false,
    coverUrl: null,
    createdAt: '2026-10-01T12:00:00.000Z',
    itemCount: 0,
    completeItemCount: 0,
    guestCount: 0,
    ...overrides,
  };
}

describe('MyListsPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<MyListsPage>;

  // Abre a página com a Ana logada; a resposta de /api/lists fica pendente
  async function render(host: Host = ANA) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNzIcons(GLOBAL_ICONS)],
    });
    http = TestBed.inject(HttpTestingController);
    const loading = TestBed.inject(SessionService).load();
    http.expectOne('/api/me').flush(host);
    await loading;

    fixture = TestBed.createComponent(MyListsPage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  // Abre a página já com as Lists dadas
  async function open(lists: HostListSummary[], host: Host = ANA) {
    const page = await render(host);
    http.expectOne('/api/lists').flush(lists);
    await settle();
    return page;
  }

  // Deixa terminar as promessas pendentes (respostas HTTP já entregues) e atualiza a tela
  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  const button = (root: ParentNode, text: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
  const toast = () => document.querySelector('.ant-message')?.textContent ?? '';
  const titleInput = () => document.querySelector<HTMLInputElement>('#new-list-title')!;

  // Abre o modal "Nova lista" e digita o título
  async function openCreate(page: HTMLElement, title: string) {
    button(page, 'Nova lista')!.click();
    await settle();
    titleInput().value = title;
    titleInput().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  // Envia o modal e devolve o POST pendente
  async function submitCreate(): Promise<TestRequest> {
    button(document, 'Criar')!.click();
    await fixture.whenStable();
    const create = http.expectOne({ method: 'POST', url: '/api/lists' });
    return create;
  }

  afterEach(() => {
    http.verify();
    // Os modais, tooltips e toasts do NG-ZORRO ficam no overlay, fora do componente
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.remove());
  });

  it('saúda o Host pelo primeiro nome e mostra "N de M listas"', async () => {
    const page = await open([summary({ id: 'l1' })]);
    expect(page.querySelector('.greeting')?.textContent?.trim()).toBe('Olá, Ana');
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Minhas listas');
    expect(page.querySelector('.count')?.textContent?.trim()).toBe('1 de 2 listas');
  });

  it('mostra os cards com título, data curta, "X de Y itens completos" e convidados', async () => {
    const eventAt = '2026-11-20T22:00:00.000Z';
    const page = await open([
      summary({ id: 'l1', title: 'Chá da Ana', eventAt, itemCount: 3, completeItemCount: 1, guestCount: 4 }),
      summary({ id: 'l2', title: 'Chá da praia', guestCount: 1 }),
    ]);

    const cards = page.querySelectorAll('app-list-card');
    expect(cards).toHaveLength(2);
    expect(cards[0]!.querySelector('h2')?.textContent?.trim()).toBe('Chá da Ana');
    expect(cards[0]!.querySelector('.list-date')?.textContent?.trim()).toBe(shortEventDate(eventAt));
    expect(cards[0]!.textContent).toContain('1 de 3 itens completos');
    expect(cards[0]!.querySelector('.guests')?.textContent?.trim()).toBe('4 convidados');
    expect(cards[1]!.querySelector('.list-date')?.textContent?.trim()).toBe('Sem data definida');
    expect(cards[1]!.querySelector('.guests')?.textContent?.trim()).toBe('1 convidado');

    // O card inteiro leva ao editor
    const link = cards[0]!.querySelector('a.list-link');
    expect(link?.getAttribute('href')).toBe('/minhas-listas/l1');
    expect(link?.getAttribute('aria-label')).toBe('Chá da Ana');
  });

  it('a barra de progresso tem o percentual e o rótulo; 100% fica verde; sem Items fica vazia', async () => {
    const page = await open([
      summary({ id: 'l1', itemCount: 3, completeItemCount: 1 }),
      summary({ id: 'l2', itemCount: 4, completeItemCount: 4 }),
      summary({ id: 'l3', itemCount: 0, completeItemCount: 0 }),
    ]);

    const bars = [...page.querySelectorAll('nz-progress')];
    expect(bars.map((b) => b.getAttribute('aria-valuenow'))).toEqual(['33', '100', '0']);
    expect(bars[0]!.getAttribute('role')).toBe('progressbar');
    expect(bars[0]!.getAttribute('aria-label')).toBe('1 de 3 itens completos');
    expect(bars[0]!.querySelector('.ant-progress-status-success')).toBeNull();
    expect(bars[1]!.querySelector('.ant-progress-status-success')).not.toBeNull();
    expect(bars[2]!.querySelector('.ant-progress-status-success')).toBeNull();
  });

  it('com capa mostra a imagem; sem capa, o placeholder do presente', async () => {
    const page = await open([
      summary({ id: 'l1', coverUrl: 'https://img.test/capa.jpg' }),
      summary({ id: 'l2', coverUrl: null }),
    ]);

    const [withCover, withoutCover] = [...page.querySelectorAll('app-list-card')];
    expect(withCover!.querySelector('img.cover-image')?.getAttribute('src')).toBe('https://img.test/capa.jpg');
    expect(withCover!.querySelector('.cover-placeholder')).toBeNull();
    expect(withoutCover!.querySelector('img')).toBeNull();
    expect(withoutCover!.querySelector('.cover-placeholder nz-icon')?.getAttribute('nztype')).toBe('gift');
  });

  it('List encerrada: tag "Encerrada" sobre a capa desbotada', async () => {
    const page = await open([summary({ id: 'l1', closed: true }), summary({ id: 'l2' })]);

    const [closed, open_] = [...page.querySelectorAll('app-list-card')];
    expect(closed!.querySelector('.cover nz-tag')?.textContent?.trim()).toBe('Encerrada');
    expect(closed!.querySelector('.cover')?.classList).toContain('cover-closed');
    expect(open_!.querySelector('nz-tag')).toBeNull();
    expect(open_!.querySelector('.cover')?.classList).not.toContain('cover-closed');
  });

  it('carregando: skeleton com a forma da grade (3 cards) e "Nova lista" bloqueado', async () => {
    const page = await render();

    const loading = page.querySelector('.loading');
    expect(loading?.getAttribute('aria-busy')).toBe('true');
    expect(loading?.querySelectorAll('.skeleton-card')).toHaveLength(3);
    expect(loading?.querySelectorAll('nz-skeleton-element')).toHaveLength(3);
    expect(page.querySelector('.count')).toBeNull();
    expect(button(page, 'Nova lista')?.disabled).toBe(true);

    http.expectOne('/api/lists').flush([summary({ id: 'l1' })]);
    await settle();
    expect(page.querySelector('.loading')).toBeNull();
    expect(page.querySelectorAll('app-list-card')).toHaveLength(1);
  });

  it('sem Lists, mostra o convite para criar a primeira, com o botão "Nova lista"', async () => {
    const page = await open([]);

    const empty = page.querySelector('.empty');
    expect(empty?.textContent).toContain('Você ainda não tem listas. Crie a primeira em “Nova lista”.');
    expect(empty?.querySelector('.empty-image nz-icon')?.getAttribute('nztype')).toBe('gift');
    expect(button(empty!, 'Nova lista')?.disabled).toBe(false);
    expect(page.querySelector('.count')?.textContent?.trim()).toBe('0 de 2 listas');

    button(empty!, 'Nova lista')!.click();
    await settle();
    expect(document.querySelector('.ant-modal-title')?.textContent?.trim()).toBe('Nova lista');
  });

  it('erro ao carregar: mostra o resultado de erro e "Tentar de novo" carrega de novo', async () => {
    const page = await render();
    http.expectOne('/api/lists').flush({ error: 'Erro interno' }, { status: 500, statusText: 'Server Error' });
    await settle();

    const result = page.querySelector('nz-result');
    expect(result?.textContent).toContain('Não deu para carregar suas listas');
    expect(result?.textContent).toContain('Verifique sua conexão e tente de novo.');
    expect(button(page, 'Nova lista')?.disabled).toBe(true);

    button(page, 'Tentar de novo')!.click();
    await fixture.whenStable();
    // Enquanto tenta de novo, volta o skeleton
    expect(page.querySelector('nz-result')).toBeNull();
    expect(page.querySelector('.loading')).not.toBeNull();

    http.expectOne('/api/lists').flush([summary({ id: 'l1', title: 'Chá da Ana' })]);
    await settle();
    expect(page.querySelector('nz-result')).toBeNull();
    expect(page.querySelector('app-list-card')?.textContent).toContain('Chá da Ana');
  });

  it('no limite, bloqueia "Nova lista", mostra o alerta e o tooltip com a mensagem do limite', async () => {
    const page = await open([summary({ id: 'l1' }), summary({ id: 'l2' })]);
    const message = 'Você atingiu o limite de 2 listas. Apague uma antiga para criar outra.';

    expect(button(page, 'Nova lista')?.disabled).toBe(true);
    expect(page.querySelector('nz-alert')?.textContent?.trim()).toBe(message);
    expect(page.querySelector('.count')?.textContent?.trim()).toBe('2 de 2 listas');

    // O tooltip fica no span em volta do botão desabilitado
    page.querySelector('.new-list-wrap')!.dispatchEvent(new MouseEvent('mouseenter'));
    await new Promise((resolve) => setTimeout(resolve, 200));
    await settle();
    expect(document.querySelector('.ant-tooltip-inner')?.textContent?.trim()).toBe(message);
  });

  it('abaixo do limite, não há alerta nem tooltip', async () => {
    const page = await open([summary({ id: 'l1' })]);
    expect(page.querySelector('nz-alert')).toBeNull();

    page.querySelector('.new-list-wrap')!.dispatchEvent(new MouseEvent('mouseenter'));
    await new Promise((resolve) => setTimeout(resolve, 200));
    await settle();
    expect(document.querySelector('.ant-tooltip-inner')).toBeNull();
  });

  it('"Nova lista": textos do modal, e "Criar" só habilita com título', async () => {
    const page = await open([]);
    button(page, 'Nova lista')!.click();
    await settle();

    expect(document.querySelector('.ant-modal-title')?.textContent?.trim()).toBe('Nova lista');
    expect(document.body.textContent).toContain('Data, local, mensagem, capa e itens você preenche depois.');
    expect(titleInput().getAttribute('maxlength')).toBe('120');
    expect(titleInput().placeholder).toBe('Ex.: Chá de casa nova da Ana');
    expect(button(document, 'Criar')?.disabled).toBe(true);

    titleInput().value = '   ';
    titleInput().dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(button(document, 'Criar')?.disabled).toBe(true);

    titleInput().value = 'Chá da Ana';
    titleInput().dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(button(document, 'Criar')?.disabled).toBe(false);
  });

  it('"Nova lista" cria a List pelo título, mostra "Lista criada." e abre o editor dela', async () => {
    const page = await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await openCreate(page, '  Chá da Ana  ');

    const create = await submitCreate();
    expect(create.request.body).toEqual({ title: 'Chá da Ana' });

    // Criando: "Criar" em loading e "Cancelar" desabilitado
    expect(button(document, 'Criar')?.classList).toContain('ant-btn-loading');
    expect(button(document, 'Cancelar')?.disabled).toBe(true);
    expect(titleInput().disabled).toBe(true);

    create.flush(summary({ id: 'nova' }));
    await settle();

    expect(navigate).toHaveBeenCalledWith('/minhas-listas/nova');
    expect(toast()).toContain('Lista criada.');
  });

  it('Enter no campo envia o formulário', async () => {
    const page = await open([]);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await openCreate(page, 'Chá da Ana');

    titleInput().form!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    http.expectOne({ method: 'POST', url: '/api/lists' }).flush(summary({ id: 'nova' }));
    await settle();
  });

  it('erro ao criar: mostra a mensagem do servidor e o modal continua aberto', async () => {
    const page = await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await openCreate(page, 'Chá da Ana');

    const create = await submitCreate();
    create.flush(
      { error: 'Você atingiu o limite de 2 listas. Apague uma antiga para criar outra.' },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();

    expect(navigate).not.toHaveBeenCalled();
    expect(toast()).toContain('Você atingiu o limite de 2 listas.');
    expect(document.querySelector('.ant-modal-title')?.textContent?.trim()).toBe('Nova lista');
    expect(button(document, 'Criar')?.classList).not.toContain('ant-btn-loading');
    expect(button(document, 'Cancelar')?.disabled).toBe(false);
  });

  it('"Cancelar" fecha o modal sem criar', async () => {
    const page = await open([]);
    await openCreate(page, 'Chá da Ana');

    button(document, 'Cancelar')!.click();
    await settle();
    // O modal some com a animação; o que importa é não ter POST e o estado ter voltado
    http.expectNone({ method: 'POST', url: '/api/lists' });
    button(page, 'Nova lista')!.click();
    await settle();
    expect(titleInput().value).toBe('');
  });
});
