import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Host, SessionService } from './session.service';

const ANA: Host = { id: 'h1', name: 'Ana', email: 'ana@example.com', avatarUrl: null, maxLists: 5 };

describe('SessionService', () => {
  let session: SessionService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    session = TestBed.inject(SessionService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('começa sem saber quem é o Host', () => {
    expect(session.host()).toBeUndefined();
  });

  it('carrega o Host do /api/me uma vez só', async () => {
    const first = session.load();
    const second = session.load();
    http.expectOne('/api/me').flush(ANA);

    expect(await first).toEqual(ANA);
    expect(await second).toEqual(ANA);
    expect(session.host()).toEqual(ANA);
  });

  it('401 no /api/me quer dizer sem sessão', async () => {
    const loading = session.load();
    http.expectOne('/api/me').flush({ error: 'Entre com sua conta Google para continuar.' }, { status: 401, statusText: 'Unauthorized' });

    expect(await loading).toBeNull();
    expect(session.host()).toBeNull();
  });

  it('erro de servidor não fica guardado: a próxima chamada tenta de novo', async () => {
    const failing = session.load();
    http.expectOne('/api/me').flush(null, { status: 500, statusText: 'Server Error' });
    await expect(failing).rejects.toBeTruthy();

    const retry = session.load();
    http.expectOne('/api/me').flush(ANA);
    expect(await retry).toEqual(ANA);
  });

  it('logout chama /auth/logout e esquece o Host', async () => {
    const loading = session.load();
    http.expectOne('/api/me').flush(ANA);
    await loading;

    const out = session.logout();
    const req = http.expectOne('/auth/logout');
    expect(req.request.method).toBe('POST');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await out;

    expect(session.host()).toBeNull();
    expect(await session.load()).toBeNull();
  });

  it('deleteAccount manda o e-mail de confirmação e esquece o Host', async () => {
    const removing = session.deleteAccount('ana@example.com');
    const req = http.expectOne('/api/me');
    expect(req.request.method).toBe('DELETE');
    expect(req.request.body).toEqual({ confirmEmail: 'ana@example.com' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await removing;

    expect(session.host()).toBeNull();
  });
});
