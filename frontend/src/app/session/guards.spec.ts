import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { hostGuard, landingGuard } from './guards';
import { Host, SessionService } from './session.service';

const ANA: Host = { id: 'h1', name: 'Ana', email: 'ana@example.com', avatarUrl: null, maxLists: 5 };

// Sessão simulada: devolve o Host dado (ou falha)
function setup(load: () => Promise<Host | null>) {
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SessionService, useValue: { load } }] });
  const run = (guard: typeof hostGuard) =>
    TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)) as Promise<
      boolean | UrlTree
    >;
  const url = (result: boolean | UrlTree) => (result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : result);
  return { run, url };
}

describe('hostGuard', () => {
  it('deixa entrar quem tem sessão', async () => {
    const { run } = setup(async () => ANA);
    expect(await run(hostGuard)).toBe(true);
  });

  it('sem sessão, manda para a página inicial', async () => {
    const { run, url } = setup(async () => null);
    expect(url(await run(hostGuard))).toBe('/');
  });

  it('se a consulta da sessão falhar, também manda para a página inicial', async () => {
    const { run, url } = setup(async () => {
      throw new Error('sem rede');
    });
    expect(url(await run(hostGuard))).toBe('/');
  });
});

describe('landingGuard', () => {
  it('quem já está logado vai para Minhas listas', async () => {
    const { run, url } = setup(async () => ANA);
    expect(url(await run(landingGuard))).toBe('/minhas-listas');
  });

  it('sem sessão, mostra a página inicial', async () => {
    const { run } = setup(async () => null);
    expect(await run(landingGuard)).toBe(true);
  });
});
