import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { App } from './app';
import { GLOBAL_ICONS } from './icons';
import { LiveStatus } from './realtime/live-status';
import { Host, SessionService } from './session/session.service';

@Component({ template: '' })
class Blank {}

const ANA: Host = { id: 'h1', name: 'Ana', email: 'ana@example.com', avatarUrl: null, maxLists: 5 };

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;

  // Os blocos @defer importam estes módulos; carregar antes evita estourar o tempo do teste com a suíte inteira rodando
  beforeAll(async () => {
    await Promise.all([import('./session/account-menu'), import('./realtime/live-indicator')]);
  }, 30_000);

  // Abre a moldura na URL dada; `host` = Host logado (undefined = sessão ainda não consultada)
  async function render(url = '/', host?: Host) {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([
          { path: '', component: Blank },
          { path: 'privacidade', component: Blank },
          { path: 'minhas-listas', component: Blank },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNzIcons(GLOBAL_ICONS),
      ],
    });
    if (host) {
      const loading = TestBed.inject(SessionService).load();
      TestBed.inject(HttpTestingController).expectOne('/api/me').flush(host);
      await loading;
    }
    fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl(url);
    await settle();
    page = fixture.nativeElement as HTMLElement;
  }

  // Deixa carregar os blocos @defer e atualiza a tela
  async function settle() {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  const link = (text: string) => [...page.querySelectorAll('a')].find((a) => a.textContent?.trim() === text);

  it('mostra a marca levando à página inicial e o link de privacidade no rodapé', async () => {
    await render('/');

    const brand = page.querySelector<HTMLAnchorElement>('.brand');
    expect(brand?.textContent?.trim()).toBe('Potluck');
    expect(brand?.getAttribute('href')).toBe('/');
    expect(brand?.getAttribute('aria-label')).toBe('Potluck, página inicial');
    expect(brand?.querySelector('img')?.getAttribute('src')).toBe('potluck-favicon-64.png');
    expect(link('Privacidade')?.getAttribute('href')).toBe('/privacidade');
  });

  it('o rodapé traz a assinatura com o nome levando ao GitHub', async () => {
    await render('/');
    const github = link('Antonio Ramon');
    expect(github?.getAttribute('href')).toBe('https://github.com/Antonio-Ramon');
    expect(github?.getAttribute('target')).toBe('_blank');
    expect(github?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(page.querySelector('.signature')?.textContent).toContain(`© ${new Date().getFullYear()}`);
  });

  it('na privacidade, o rodapé leva de volta ao início', async () => {
    await render('/privacidade');
    expect(link('Voltar ao início')?.getAttribute('href')).toBe('/');
    expect(link('Privacidade')).toBeUndefined();
  });

  it('na página inicial sem sessão, mostra "Entrar" levando ao login', async () => {
    await render('/');
    expect(link('Entrar')?.getAttribute('href')).toBe('/auth/google');
    expect(page.querySelector('app-account-menu')).toBeNull();
  });

  it('fora da inicial e sem sessão, o cabeçalho só tem a marca', async () => {
    await render('/privacidade');
    expect(link('Entrar')).toBeUndefined();
    expect(page.querySelector('app-account-menu')).toBeNull();
  });

  it('com o Host logado, mostra o avatar com o menu da conta no lugar de "Entrar"', async () => {
    await render('/', ANA);

    const trigger = page.querySelector<HTMLButtonElement>('button[aria-label="Menu da conta"]');
    expect(trigger?.textContent).toContain('A');
    expect(link('Entrar')).toBeUndefined();
  });

  it('mostra o indicador "ao vivo" só quando a tela informa o tempo real', async () => {
    await render('/');
    const live = TestBed.inject(LiveStatus);
    const indicator = () => page.querySelector('app-live-indicator');
    expect(indicator()).toBeNull();

    live.state.set('connected');
    await settle();
    expect(indicator()?.textContent).toContain('ao vivo');

    live.state.set('reconnecting');
    await settle();
    expect(indicator()?.textContent).toContain('reconectando…');

    live.state.set(null);
    await settle();
    expect(indicator()).toBeNull();
  });
});
