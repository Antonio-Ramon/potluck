import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { GLOBAL_ICONS } from '../icons';
import { AccountMenu } from './account-menu';
import { Host, SessionService } from './session.service';

const ANA: Host = { id: 'h1', name: 'Ana', email: 'ana@example.com', avatarUrl: null, maxLists: 5 };
const NO_CONTENT = { status: 204, statusText: 'No Content' };

describe('AccountMenu', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AccountMenu>;
  let navigate: ReturnType<typeof vi.spyOn>;

  // Abre o componente com a Ana logada
  async function render(host: Host = ANA) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNzIcons(GLOBAL_ICONS)],
    });
    http = TestBed.inject(HttpTestingController);
    const loading = TestBed.inject(SessionService).load();
    http.expectOne('/api/me').flush(host);
    await loading;

    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(AccountMenu);
    fixture.componentRef.setInput('host', host);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  // Deixa terminar as promessas pendentes (respostas HTTP já entregues) e atualiza a tela
  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  // O menu e o modal ficam no overlay, fora do componente
  async function openMenu(page: HTMLElement) {
    page.querySelector<HTMLButtonElement>('button[aria-label="Menu da conta"]')!.click();
    // O Dropdown do NG-ZORRO abre depois de um auditTime de 150 ms
    await new Promise((resolve) => setTimeout(resolve, 200));
    await settle();
  }

  const menuItem = (text: string) =>
    [...document.querySelectorAll<HTMLElement>('.account-menu li')].find((li) => li.textContent?.trim() === text);
  const button = (text: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
  const toast = () => document.querySelector('.ant-message')?.textContent ?? '';

  afterEach(() => {
    http.verify();
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.remove());
  });

  it('mostra a inicial do nome no avatar (ou do e-mail, sem nome)', async () => {
    const page = await render();
    expect(page.querySelector('nz-avatar')?.textContent?.trim()).toBe('A');

    fixture.componentRef.setInput('host', { ...ANA, name: null, email: 'zeca@example.com' });
    await fixture.whenStable();
    expect(page.querySelector('nz-avatar')?.textContent?.trim()).toBe('Z');
  });

  it('mostra a foto da conta Google no avatar, quando houver', async () => {
    const page = await render({ ...ANA, avatarUrl: 'https://lh3.googleusercontent.com/a/ana' });
    expect(page.querySelector('nz-avatar img')?.getAttribute('src')).toBe('https://lh3.googleusercontent.com/a/ana');
  });

  it('o menu mostra o e-mail (desabilitado), "Minhas listas", "Sair" e "Excluir minha conta"', async () => {
    const page = await render();
    await openMenu(page);

    const email = menuItem('ana@example.com');
    expect(email?.classList).toContain('ant-dropdown-menu-item-disabled');
    expect(menuItem('Minhas listas')?.querySelector('a')?.getAttribute('href')).toBe('/minhas-listas');
    expect(menuItem('Sair')).toBeDefined();
    expect(menuItem('Excluir minha conta')?.classList).toContain('ant-dropdown-menu-item-danger');
  });

  it('"Sair" encerra a sessão e volta para a página inicial', async () => {
    const page = await render();
    await openMenu(page);

    menuItem('Sair')!.click();
    const logout = http.expectOne('/auth/logout');
    expect(logout.request.method).toBe('POST');
    logout.flush(null, NO_CONTENT);
    await settle();

    expect(navigate).toHaveBeenCalledWith('/');
    expect(TestBed.inject(SessionService).host()).toBeNull();
  });

  it('se "Sair" falha, avisa num toast e continua na tela', async () => {
    const page = await render();
    await openMenu(page);

    menuItem('Sair')!.click();
    http.expectOne('/auth/logout').flush({ error: 'Servidor fora do ar.' }, { status: 500, statusText: 'Erro' });
    await settle();

    expect(navigate).not.toHaveBeenCalled();
    expect(toast()).toContain('Servidor fora do ar.');
  });

  it('"Excluir minha conta" só libera com o e-mail da conta e manda confirmEmail', async () => {
    const page = await render();
    await openMenu(page);
    menuItem('Excluir minha conta')!.click();
    await settle();

    expect(document.querySelector('#delete-account-title')?.textContent).toBe('Excluir minha conta');
    const okButton = () => button('Excluir tudo')!;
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
    await fixture.whenStable();
    // Enquanto exclui: OK carregando e Cancelar desabilitado
    expect(okButton().classList).toContain('ant-btn-loading');
    expect(button('Cancelar')?.disabled).toBe(true);

    const remove = http.expectOne('/api/me');
    expect(remove.request.method).toBe('DELETE');
    expect(remove.request.body).toEqual({ confirmEmail: 'ANA@example.com' });
    remove.flush(null, NO_CONTENT);
    await settle();

    expect(navigate).toHaveBeenCalledWith('/');
    expect(toast()).toContain('Sua conta e todas as suas listas foram excluídas.');
  });

  it('se a exclusão falha, o modal continua aberto e o erro aparece num toast', async () => {
    const page = await render();
    await openMenu(page);
    menuItem('Excluir minha conta')!.click();
    await settle();

    const input = document.querySelector<HTMLInputElement>('#confirm-email')!;
    input.value = 'ana@example.com';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    button('Excluir tudo')!.click();

    http.expectOne('/api/me').flush({ error: 'O e-mail não confere.' }, { status: 400, statusText: 'Erro' });
    await settle();

    expect(navigate).not.toHaveBeenCalled();
    expect(toast()).toContain('O e-mail não confere.');
    expect(button('Excluir tudo')?.disabled).toBe(false);
    expect(document.querySelector('#confirm-email')).not.toBeNull();
  });
});
