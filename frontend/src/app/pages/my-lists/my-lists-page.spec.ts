import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LOCALE_ID } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { HostListSummary } from '../../host/host-list.service';
import { Host, SessionService } from '../../session/session.service';
import { MyListsPage } from './my-lists-page';

registerLocaleData(localePt);

const ANA: Host = { id: 'h1', name: 'Ana', email: 'ana@example.com', avatarUrl: null, maxLists: 2 };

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
    ...overrides,
  };
}

describe('MyListsPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<MyListsPage>;

  // Abre a página com a Ana logada e as Lists dadas
  async function open(lists: HostListSummary[], host: Host = ANA) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: LOCALE_ID, useValue: 'pt-BR' }],
    });
    http = TestBed.inject(HttpTestingController);
    const loading = TestBed.inject(SessionService).load();
    http.expectOne('/api/me').flush(host);
    await loading;

    fixture = TestBed.createComponent(MyListsPage);
    http.expectOne('/api/lists').flush(lists);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  // Deixa terminar as promessas pendentes (respostas HTTP já entregues) e atualiza a tela
  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  const button = (root: ParentNode, text: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);

  afterEach(() => {
    http.verify();
    // Os modais do NG-ZORRO ficam no overlay, fora do componente
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.remove());
  });

  it('mostra os cards com título, data e "X de Y itens completos"', async () => {
    const page = await open([
      summary({ id: 'l1', title: 'Chá da Ana', eventAt: '2026-11-20T22:00:00.000Z', itemCount: 3, completeItemCount: 1 }),
      summary({ id: 'l2', title: 'Chá da praia', closed: true }),
    ]);

    const cards = page.querySelectorAll('nz-card');
    expect(cards).toHaveLength(2);
    expect(cards[0]!.textContent).toContain('Chá da Ana');
    expect(cards[0]!.textContent).toContain('1 de 3 itens completos');
    expect(cards[0]!.textContent).toMatch(/novembro/);
    expect(cards[1]!.textContent).toContain('Sem data definida');
    expect(cards[1]!.textContent).toContain('Encerrada');
    expect(page.querySelector('a.list-link')?.getAttribute('href')).toBe('/minhas-listas/l1');
  });

  it('sem Lists, mostra o convite para criar a primeira', async () => {
    const page = await open([]);
    expect(page.textContent).toContain('Você ainda não tem listas');
    expect(button(page, 'Nova lista')?.disabled).toBe(false);
  });

  it('no limite, bloqueia "Nova lista" e mostra a mensagem do limite', async () => {
    const page = await open([summary({ id: 'l1' }), summary({ id: 'l2' })]);
    expect(button(page, 'Nova lista')?.disabled).toBe(true);
    expect(page.textContent).toContain('Você atingiu o limite de 2 listas. Apague uma antiga para criar outra.');
  });

  it('"Nova lista" cria a List pelo título e abre o editor dela', async () => {
    const page = await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    button(page, 'Nova lista')!.click();
    await fixture.whenStable();

    const input = document.querySelector<HTMLInputElement>('#new-list-title')!;
    input.value = '  Chá da Ana  ';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    button(document, 'Criar')!.click();

    const create = http.expectOne('/api/lists');
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual({ title: 'Chá da Ana' });
    create.flush(summary({ id: 'nova' }));
    await settle();

    expect(navigate).toHaveBeenCalledWith('/minhas-listas/nova');
  });

  it('"Sair" encerra a sessão e volta para a página inicial', async () => {
    const page = await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    button(page, 'Sair')!.click();
    http.expectOne('/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('"Excluir minha conta" só libera com o e-mail da conta e manda confirmEmail', async () => {
    const page = await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    button(page, 'Excluir minha conta')!.click();
    await fixture.whenStable();

    const okButton = () => button(document, 'Excluir tudo')!;
    const input = document.querySelector<HTMLInputElement>('#confirm-email')!;
    expect(okButton().disabled).toBe(true);

    input.value = 'outra@example.com';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(okButton().disabled).toBe(true);

    input.value = ' ANA@example.com ';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(okButton().disabled).toBe(false);

    okButton().click();
    const remove = http.expectOne('/api/me');
    expect(remove.request.method).toBe('DELETE');
    expect(remove.request.body).toEqual({ confirmEmail: 'ANA@example.com' });
    remove.flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(navigate).toHaveBeenCalledWith('/');
  });
});
