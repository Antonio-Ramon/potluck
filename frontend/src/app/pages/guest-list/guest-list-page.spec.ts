import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localePt from '@angular/common/locales/pt';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../../environments/environment';
import type { ItemStatus, PublicList } from '../../api-types';
import { CLAIMS_KEY, NAME_KEY } from '../../guest/guest-device.service';
import { FakeEventSource, provideFakeEventSource } from '../../realtime/fake-event-source';
import { GuestListPage } from './guest-list-page';

registerLocaleData(localePt);

const CODE = 'abcdefghij012345';
const LIST_URL = `/api/public/lists/${CODE}`;
const GONE = 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.';
const NO_CONTENT = { status: 204, statusText: 'No Content' };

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

function publicList(items: ItemStatus[], overrides: Partial<PublicList> = {}): PublicList {
  return {
    title: 'Chá da Ana',
    event_at: null,
    location: null,
    message: null,
    cover_url: null,
    closed: false,
    items,
    ...overrides,
  };
}

describe('GuestListPage', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  // Abre /l/:shareCode e responde à leitura da List
  async function open(response: PublicList | { error: string; status: number }) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'l/:shareCode', component: GuestListPage }]),
        { provide: LOCALE_ID, useValue: 'pt-BR' },
        provideFakeEventSource(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(`/l/${CODE}`);
    await settle();
    const req = http.expectOne(LIST_URL);
    if ('status' in response) req.flush({ error: response.error }, { status: response.status, statusText: 'Erro' });
    else req.flush(response);
    await navigation;
    await settle();
    page = harness.routeNativeElement!;
  }

  // Responde à releitura da List depois de um Claim
  async function flushList(list: PublicList) {
    await settle();
    http.expectOne(LIST_URL).flush(list);
    await settle();
  }

  const buttons = (root: ParentNode, text: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === text);
  const button = (root: ParentNode, text: string) => buttons(root, text)[0]!;
  // O modal mais recente: no jsdom, o que fechou pode continuar no overlay
  const modal = () => [...document.querySelectorAll<HTMLElement>('.ant-modal')].at(-1) ?? null;
  const cards = () => [...page.querySelectorAll<HTMLElement>('.item-card')];
  const card = (name: string) => cards().find((c) => c.querySelector('.item-name')?.textContent?.trim() === name)!;

  function type(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  beforeEach(() => localStorage.clear());

  afterEach(() => {
    http.verify();
    localStorage.clear();
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.remove());
  });

  describe('com o nome já salvo no aparelho', () => {
    beforeEach(() => localStorage.setItem(NAME_KEY, 'Maria'));

    it('mostra o cabeçalho da List: capa, título, data, local e mensagem', async () => {
      await open(
        publicList([], {
          cover_url: 'https://img.test/capa.webp',
          event_at: new Date(2026, 10, 20, 19, 0).toISOString(),
          location: 'Rua das Flores, 10',
          message: 'Venham!',
        }),
      );

      expect(page.querySelector<HTMLImageElement>('img.cover')?.src).toBe('https://img.test/capa.webp');
      expect(page.querySelector('h1')?.textContent).toContain('Chá da Ana');
      expect(page.textContent).toContain('20 de novembro às 19:00');
      expect(page.textContent).toContain('Rua das Flores, 10');
      expect(page.textContent).toContain('Venham!');
      expect(modal()).toBeNull();
    });

    it('mostra "Olá, Maria · trocar"; "trocar" muda o nome salvo', async () => {
      await open(publicList([]));
      expect(page.querySelector('.greeting')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Olá, Maria · trocar');

      button(page, 'trocar').click();
      await settle();
      const input = modal()!.querySelector<HTMLInputElement>('input')!;
      expect(input.value).toBe('Maria');
      type(input, 'Maria Clara');
      await settle();
      button(modal()!, 'Salvar').click();
      await settle();

      expect(localStorage.getItem(NAME_KEY)).toBe('Maria Clara');
      expect(page.querySelector('.greeting')?.textContent).toContain('Olá, Maria Clara');
    });

    it('mostra os cards com imagem, nome, descrição, progresso e chips "Nome (qtd)"', async () => {
      await open(
        publicList([
          item({
            image_url: 'https://img.test/copos.webp',
            description: 'De vidro',
            quantity_claimed: 2,
            quantity_remaining: 1,
            groups: [
              { guest_name: 'Maria', guest_name_key: 'maria', quantity: 1, claims: [{ id: 'c1', quantity: 1 }] },
              { guest_name: 'José', guest_name_key: 'jose', quantity: 1, claims: [{ id: 'c2', quantity: 1 }] },
            ],
          }),
        ]),
      );

      const copos = card('Copos');
      expect(copos.querySelector<HTMLImageElement>('img')?.src).toBe('https://img.test/copos.webp');
      expect(copos.querySelector<HTMLImageElement>('img')?.alt).toBe('Copos');
      expect(copos.textContent).toContain('De vidro');
      expect(copos.textContent).toContain('2 de 3 já escolhido(s)');
      expect(copos.querySelector('nz-progress')).not.toBeNull();
      expect([...copos.querySelectorAll('.chip')].map((c) => c.textContent?.trim())).toEqual(['Maria (1)', 'José (1)']);
      expect(buttons(copos, 'Vou levar')).toHaveLength(1);
    });

    it('Item Complete mostra "Completo ✓" sem "Vou levar"', async () => {
      await open(publicList([item({ quantity_claimed: 3, quantity_remaining: 0 })]));
      expect(card('Copos').textContent).toContain('Completo ✓');
      expect(buttons(card('Copos'), 'Vou levar')).toHaveLength(0);
    });

    it('"Vou levar" abre um formulário por vez, com quantidade de 1 até o Remaining', async () => {
      await open(publicList([item({ id: 'i1', name: 'Copos' }), item({ id: 'i2', name: 'Pratos', quantity_remaining: 2 })]));

      button(card('Copos'), 'Vou levar').click();
      await settle();
      expect(card('Copos').querySelector('form')).not.toBeNull();

      button(card('Pratos'), 'Vou levar').click();
      await settle();
      expect(card('Copos').querySelector('form')).toBeNull();
      const form = card('Pratos').querySelector('form')!;
      const quantity = form.querySelector<HTMLInputElement>('input[name=quantity]')!;
      expect(quantity.value).toBe('1');
      expect(quantity.max).toBe('2');

      type(quantity, '3');
      await settle();
      expect(button(form, 'Confirmar').disabled).toBe(true);
      type(quantity, '0');
      await settle();
      expect(button(form, 'Confirmar').disabled).toBe(true);
      type(quantity, '2');
      await settle();
      expect(button(form, 'Confirmar').disabled).toBe(false);

      button(form, 'Cancelar').click();
      await settle();
      expect(card('Pratos').querySelector('form')).toBeNull();
    });

    it('Claim com sucesso: guarda o token no aparelho, fecha o formulário e mostra o chip', async () => {
      await open(publicList([item({})]));
      button(card('Copos'), 'Vou levar').click();
      await settle();
      type(card('Copos').querySelector<HTMLInputElement>('input[name=quantity]')!, '2');
      await settle();
      button(card('Copos'), 'Confirmar').click();

      const claim = http.expectOne(`${LIST_URL}/items/i1/claims`);
      expect(claim.request.method).toBe('POST');
      expect(claim.request.body).toEqual({ guestName: 'Maria', quantity: 2 });
      claim.flush({ claimId: 'c9', cancelToken: 'segredo' }, { status: 201, statusText: 'Created' });
      await flushList(
        publicList([
          item({
            quantity_claimed: 2,
            quantity_remaining: 1,
            groups: [{ guest_name: 'Maria', guest_name_key: 'maria', quantity: 2, claims: [{ id: 'c9', quantity: 2 }] }],
          }),
        ]),
      );

      expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c9: 'segredo' });
      expect(card('Copos').querySelector('form')).toBeNull();
      expect(card('Copos').querySelector('.chip-label')?.textContent?.trim()).toBe('Maria (2)');
      expect(card('Copos').textContent).toContain('2 de 3 já escolhido(s)');
    });

    describe('"−1"/"Desfazer" nos chips (regras 20 e 21)', () => {
      const maria = (claims: { id: string; quantity: number }[]) => ({
        guest_name: 'Maria',
        guest_name_key: 'maria',
        quantity: claims.reduce((sum, c) => sum + c.quantity, 0),
        claims,
      });
      const chip = (root: ParentNode, label: string) =>
        [...root.querySelectorAll<HTMLElement>('.chip')].find((c) => c.querySelector('.chip-label')?.textContent?.trim() === label)!;

      it('chip com 2+ unidades do aparelho mostra "−1", que reduz o Claim mais recente do aparelho', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c1: 't1', c2: 't2' }));
        await open(
          publicList([
            item({
              quantity_claimed: 3,
              quantity_remaining: 0,
              groups: [maria([{ id: 'c1', quantity: 1 }, { id: 'c2', quantity: 1 }, { id: 'c3', quantity: 1 }])],
            }),
          ]),
        );

        const maria3 = chip(card('Copos'), 'Maria (3)');
        expect(buttons(maria3, 'Desfazer')).toHaveLength(0);
        button(maria3, '−1').click();

        const reduce = http.expectOne('/api/public/claims/c2/reduce');
        expect(reduce.request.method).toBe('POST');
        expect(reduce.request.body).toEqual({ cancelToken: 't2' });
        reduce.flush(null, NO_CONTENT);
        await flushList(
          publicList([
            item({
              quantity_claimed: 2,
              quantity_remaining: 1,
              groups: [maria([{ id: 'c1', quantity: 1 }, { id: 'c3', quantity: 1 }])],
            }),
          ]),
        );

        expect(chip(card('Copos'), 'Maria (2)')).toBeDefined();
        expect(card('Copos').textContent).toContain('2 de 3 já escolhido(s)');
        // O Claim c2 foi apagado: o token sai do aparelho
        expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c1: 't1' });
      });

      it('com 1 unidade do aparelho, o botão vira "Desfazer", mesmo que o chip tenha mais de outro aparelho', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c2: 't2' }));
        await open(
          publicList([
            item({ quantity_claimed: 2, quantity_remaining: 1, groups: [maria([{ id: 'c1', quantity: 1 }, { id: 'c2', quantity: 1 }])] }),
          ]),
        );

        const maria2 = chip(card('Copos'), 'Maria (2)');
        expect(buttons(maria2, '−1')).toHaveLength(0);
        button(maria2, 'Desfazer').click();

        const reduce = http.expectOne('/api/public/claims/c2/reduce');
        expect(reduce.request.body).toEqual({ cancelToken: 't2' });
        reduce.flush(null, NO_CONTENT);
        await flushList(publicList([item({ quantity_claimed: 1, quantity_remaining: 2, groups: [maria([{ id: 'c1', quantity: 1 }])] })]));

        // O que sobrou é do outro aparelho: sem botões
        const left = chip(card('Copos'), 'Maria (1)');
        expect(left.querySelectorAll('button')).toHaveLength(0);
      });

      it('Claim de 2 unidades: "−1" tira 1 e mantém o token, porque o Claim continua existindo', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c1: 't1' }));
        await open(publicList([item({ quantity_claimed: 2, quantity_remaining: 1, groups: [maria([{ id: 'c1', quantity: 2 }])] })]));

        button(chip(card('Copos'), 'Maria (2)'), '−1').click();
        http.expectOne('/api/public/claims/c1/reduce').flush(null, NO_CONTENT);
        await flushList(publicList([item({ quantity_claimed: 1, quantity_remaining: 2, groups: [maria([{ id: 'c1', quantity: 1 }])] })]));

        expect(button(chip(card('Copos'), 'Maria (1)'), 'Desfazer')).toBeDefined();
        expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c1: 't1' });
      });

      it('chips de outro aparelho não mostram "−1" nem "Desfazer"', async () => {
        await open(
          publicList([
            item({
              quantity_claimed: 3,
              quantity_remaining: 0,
              groups: [maria([{ id: 'c1', quantity: 2 }]), { ...maria([{ id: 'c2', quantity: 1 }]), guest_name: 'José', guest_name_key: 'jose' }],
            }),
          ]),
        );
        expect(card('Copos').querySelectorAll('.chip')).toHaveLength(2);
        expect(card('Copos').querySelectorAll('.chip button')).toHaveLength(0);
      });

      it('erro na Reduction aparece no card, que relê a List', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c1: 't1' }));
        await open(publicList([item({ quantity_claimed: 1, quantity_remaining: 2, groups: [maria([{ id: 'c1', quantity: 1 }])] })]));

        button(chip(card('Copos'), 'Maria (1)'), 'Desfazer').click();
        http
          .expectOne('/api/public/claims/c1/reduce')
          .flush({ error: 'Você não pode alterar esta escolha.' }, { status: 403, statusText: 'Forbidden' });
        await flushList(publicList([item({ quantity_claimed: 1, quantity_remaining: 2, groups: [maria([{ id: 'c1', quantity: 1 }])] })]));

        expect(card('Copos').textContent).toContain('Você não pode alterar esta escolha.');
        expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c1: 't1' });
      });
    });

    describe('List Closed (regra 5)', () => {
      const closedList = () =>
        publicList(
          [
            item({
              quantity_claimed: 2,
              quantity_remaining: 1,
              groups: [{ guest_name: 'Maria', guest_name_key: 'maria', quantity: 2, claims: [{ id: 'c1', quantity: 2 }] }],
            }),
          ],
          { closed: true },
        );

      it('mostra a faixa de encerrada e esconde "Vou levar", "−1" e "Desfazer"', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c1: 't1' }));
        await open(closedList());

        expect(page.textContent).toContain('Esta lista foi encerrada pelo anfitrião.');
        const copos = card('Copos');
        expect(copos.querySelector('.chip-label')?.textContent?.trim()).toBe('Maria (2)');
        expect(buttons(copos, 'Vou levar')).toHaveLength(0);
        expect(copos.querySelectorAll('.chip button')).toHaveLength(0);
      });

      it('List aberta não mostra a faixa', async () => {
        await open(publicList([item({})]));
        expect(page.textContent).not.toContain('Esta lista foi encerrada pelo anfitrião.');
      });

      it('se a List foi encerrada enquanto o formulário estava aberto, o Claim recusado fecha o formulário e mostra a faixa', async () => {
        await open(publicList([item({})]));
        button(card('Copos'), 'Vou levar').click();
        await settle();
        button(card('Copos'), 'Confirmar').click();

        http
          .expectOne(`${LIST_URL}/items/i1/claims`)
          .flush({ error: 'Esta lista foi encerrada.' }, { status: 409, statusText: 'Conflict' });
        await flushList(publicList([item({})], { closed: true }));

        expect(page.textContent).toContain('Esta lista foi encerrada pelo anfitrião.');
        expect(card('Copos').querySelector('form')).toBeNull();
        expect(buttons(card('Copos'), 'Vou levar')).toHaveLength(0);
      });
    });

    it('erro no Claim fica no formulário, que continua aberto, e o card mostra o saldo atualizado', async () => {
      await open(publicList([item({})]));
      button(card('Copos'), 'Vou levar').click();
      await settle();
      type(card('Copos').querySelector<HTMLInputElement>('input[name=quantity]')!, '3');
      await settle();
      button(card('Copos'), 'Confirmar').click();

      http
        .expectOne(`${LIST_URL}/items/i1/claims`)
        .flush({ error: 'Quantidade indisponível. Restam apenas 1 unidade(s).' }, { status: 409, statusText: 'Conflict' });
      await flushList(publicList([item({ quantity_claimed: 2, quantity_remaining: 1 })]));

      const form = card('Copos').querySelector('form')!;
      expect(form.textContent).toContain('Quantidade indisponível. Restam apenas 1 unidade(s).');
      expect(card('Copos').textContent).toContain('2 de 3 já escolhido(s)');
      expect(form.querySelector<HTMLInputElement>('input[name=quantity]')!.max).toBe('1');
      expect(localStorage.getItem(CLAIMS_KEY)).toBeNull();
    });
  });

  describe('sem nome no aparelho', () => {
    it('pergunta "Como você se chama?" ao abrir; o nome fica salvo para todas as Lists', async () => {
      await open(publicList([]));
      expect(modal()?.textContent).toContain('Como você se chama?');

      type(modal()!.querySelector<HTMLInputElement>('input')!, ' Maria ');
      await settle();
      button(modal()!, 'Continuar').click();
      await settle();

      expect(localStorage.getItem(NAME_KEY)).toBe('Maria');
      expect(page.querySelector('.greeting')?.textContent).toContain('Olá, Maria');
    });

    it('numa List Closed, não pergunta o nome ao abrir (não há Claim a fazer)', async () => {
      await open(publicList([item({})], { closed: true }));
      expect(modal()).toBeNull();
      expect(page.textContent).toContain('Esta lista foi encerrada pelo anfitrião.');
    });

    it('o nome precisa de 2 a 80 caracteres', async () => {
      await open(publicList([]));
      const input = modal()!.querySelector<HTMLInputElement>('input')!;
      type(input, ' M ');
      await settle();
      expect(button(modal()!, 'Continuar').disabled).toBe(true);
      type(input, 'Mi');
      await settle();
      expect(button(modal()!, 'Continuar').disabled).toBe(false);
    });

    it('"Só quero olhar" fecha o pedido; "Vou levar" pede o nome e depois abre o formulário', async () => {
      await open(publicList([item({})]));
      button(modal()!, 'Só quero olhar').click();
      await settle();
      expect(localStorage.getItem(NAME_KEY)).toBeNull();

      button(card('Copos'), 'Vou levar').click();
      await settle();
      expect(card('Copos').querySelector('form')).toBeNull();
      const ask = modal()!;
      expect(ask.textContent).toContain('Como você se chama?');
      type(ask.querySelector<HTMLInputElement>('input')!, 'Maria');
      await settle();
      button(ask, 'Continuar').click();
      await settle();

      expect(localStorage.getItem(NAME_KEY)).toBe('Maria');
      expect(card('Copos').querySelector('form')).not.toBeNull();
    });
  });

  it('Share link inválido ou trocado mostra a mensagem de link inválido', async () => {
    localStorage.setItem(NAME_KEY, 'Maria');
    await open({ error: GONE, status: 404 });
    expect(page.textContent).toContain(GONE);
    expect(page.querySelector('h1')).toBeNull();
  });

  describe('tempo real', () => {
    beforeEach(() => localStorage.setItem(NAME_KEY, 'Maria'));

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

    it('abre o stream pelo Share link depois de carregar a List', async () => {
      await open(publicList([item({})]));
      expect(stream().url).toBe(`${environment.sseBaseUrl}/sse/lists/${CODE}`);
    });

    it('não abre o stream com o Share link inválido', async () => {
      await open({ error: GONE, status: 404 });
      expect(FakeEventSource.instances).toHaveLength(0);
    });

    it('um Claim feito em outro aparelho aparece sem recarregar', async () => {
      await open(publicList([item({})]));
      await push(
        publicList([
          item({
            quantity_claimed: 2,
            quantity_remaining: 1,
            groups: [{ guest_name: 'José', guest_name_key: 'jose', quantity: 2, claims: [{ id: 'c9', quantity: 2 }] }],
          }),
        ]),
      );

      expect(card('Copos').textContent).toContain('2 de 3 já escolhido(s)');
      expect([...card('Copos').querySelectorAll('.chip')].map((c) => c.textContent?.trim())).toEqual(['José (2)']);
    });

    it('uma edição do Host (título e Items) aparece sem recarregar', async () => {
      await open(publicList([item({})]));
      await push(publicList([item({ name: 'Copos de vidro' }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })], { title: 'Chá da Ana e do Beto' }));

      expect(page.querySelector('h1')?.textContent).toContain('Chá da Ana e do Beto');
      expect(cards().map((c) => c.querySelector('.item-name')?.textContent?.trim())).toEqual(['Copos de vidro', 'Pratos']);
    });

    it('depois de uma queda, o estado completo enviado na reconexão substitui a tela', async () => {
      await open(publicList([item({ id: 'i1', name: 'Copos' }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]));
      stream().drop();
      await settle();
      // O navegador reconecta sozinho e o back-end manda a List inteira de novo
      await push(publicList([item({ id: 'i2', name: 'Pratos', sort_order: 2 })]));

      expect(cards().map((c) => c.querySelector('.item-name')?.textContent?.trim())).toEqual(['Pratos']);
    });

    it('List encerrada pelo Host: a faixa aparece e o formulário aberto fecha', async () => {
      await open(publicList([item({})]));
      button(card('Copos'), 'Vou levar').click();
      await settle();
      expect(card('Copos').querySelector('form')).not.toBeNull();

      await push(publicList([item({})], { closed: true }));
      expect(page.textContent).toContain('Esta lista foi encerrada pelo anfitrião.');
      expect(card('Copos').querySelector('form')).toBeNull();
    });

    it('com o Share link regenerado, mostra a mensagem de link inválido', async () => {
      await open(publicList([item({})]));
      // O back-end encerra o stream do código antigo; a reconexão recebe 404 e o navegador desiste
      stream().fail();
      await settle();
      http.expectOne(LIST_URL).flush({ error: GONE }, { status: 404, statusText: 'Not Found' });
      await settle();

      expect(page.textContent).toContain(GONE);
      expect(page.querySelector('h1')).toBeNull();
      expect(FakeEventSource.open()).toHaveLength(0);
    });

    it('fecha o stream ao sair da tela', async () => {
      await open(publicList([item({})]));
      harness.fixture.destroy();
      expect(FakeEventSource.open()).toHaveLength(0);
    });
  });
});
