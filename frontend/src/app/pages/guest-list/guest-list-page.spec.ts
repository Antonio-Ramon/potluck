import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localePt from '@angular/common/locales/pt';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { environment } from '../../../environments/environment';
import { GLOBAL_ICONS } from '../../icons';
import type { ItemStatus, PublicList } from '../../api-types';
import { CLAIMS_KEY, NAME_KEY } from '../../guest/guest-device.service';
import { FakeEventSource, provideFakeEventSource } from '../../realtime/fake-event-source';
import { LiveStatus } from '../../realtime/live-status';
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

  // Abre /l/:shareCode, sem responder ainda à leitura da List
  async function start() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'l/:shareCode', component: GuestListPage }]),
        { provide: LOCALE_ID, useValue: 'pt-BR' },
        provideFakeEventSource(),
        provideNzIcons(GLOBAL_ICONS),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/l/${CODE}`);
    await settle();
    page = harness.routeNativeElement!;
  }

  // Responde à leitura da List pendente
  async function respond(response: PublicList | { error: string; status: number }) {
    const req = http.expectOne(LIST_URL);
    if ('status' in response) req.flush({ error: response.error }, { status: response.status, statusText: 'Erro' });
    else req.flush(response);
    await settle();
  }

  // Abre /l/:shareCode e responde à leitura da List
  async function open(response: PublicList | { error: string; status: number }) {
    await start();
    await respond(response);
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
  const cards = () => [...page.querySelectorAll<HTMLElement>('app-guest-item-card')];
  const card = (name: string) => cards().find((c) => c.querySelector('.item-name')?.textContent?.trim() === name)!;
  const names = () => cards().map((c) => c.querySelector('.item-name')?.textContent?.trim());
  const chipLabels = (root: ParentNode) => [...root.querySelectorAll('.chip-label')].map((c) => c.textContent?.trim());
  const quantityInput = (root: ParentNode) => root.querySelector<HTMLInputElement>('app-claim-form nz-input-number input')!;
  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  // Toast do NzMessage (fica no overlay)
  const toast = () => document.querySelector('.ant-message')?.textContent ?? '';

  // O evento `input` do navegador sobe até os pais (o formulário do Claim escuta no nz-input-number)
  function type(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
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

      expect(page.querySelector<HTMLImageElement>('img.cover-image')?.src).toBe('https://img.test/capa.webp');
      expect(page.querySelector('.cover h1')?.textContent).toContain('Chá da Ana');
      expect(text(page.querySelector('.event-at'))).toBe('Sexta-feira, 20 de novembro às 19h');
      expect(page.textContent).toContain('Rua das Flores, 10');
      // Recado com a legenda tirada do título
      expect(text(page.querySelector('.message-legend'))).toBe('Recado da Ana');
      expect(text(page.querySelector('.message'))).toBe('Venham!');
      expect(modal()).toBeNull();
    });

    it('mostra "Olá, Maria · trocar"; "trocar" muda o nome salvo', async () => {
      await open(publicList([]));
      // Avatar com a inicial ao lado da saudação
      expect(text(page.querySelector('.guest-avatar'))).toBe('M');
      expect(text(page.querySelector('.greeting > span'))).toBe('Olá, Maria · trocar');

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
      expect(toast()).toContain('Nome salvo neste aparelho.');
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
              {
                guest_name: 'Maria',
                guest_name_key: 'maria',
                quantity: 1,
                claims: [{ id: 'c1', quantity: 1 }],
              },
              {
                guest_name: 'José',
                guest_name_key: 'jose',
                quantity: 1,
                claims: [{ id: 'c2', quantity: 1 }],
              },
            ],
          }),
        ]),
      );

      const copos = card('Copos');
      expect(copos.querySelector<HTMLImageElement>('nz-avatar.thumb img')?.src).toBe('https://img.test/copos.webp');
      expect(copos.querySelector<HTMLImageElement>('nz-avatar.thumb img')?.alt).toBe('Copos');
      expect(copos.textContent).toContain('De vidro');
      expect([...copos.querySelectorAll('.numbers span')].map((el) => text(el))).toEqual(['2 de 3 já escolhido(s)', 'falta 1']);
      const progress = copos.querySelector('nz-progress')!;
      expect(progress.getAttribute('aria-valuenow')).toBe('67');
      expect(progress.getAttribute('aria-label')).toBe('2 de 3 já escolhido(s)');
      expect(chipLabels(copos)).toEqual(['Maria (1)', 'José (1)']);
      // Chips com a inicial do Guest
      expect([...copos.querySelectorAll('.chip-avatar')].map((a) => text(a))).toEqual(['M', 'J']);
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
      // O "Vou levar" some no lugar do formulário
      expect(buttons(card('Pratos'), 'Vou levar')).toHaveLength(0);
      const form = card('Pratos').querySelector('form')!;
      const quantity = quantityInput(form);
      expect(quantity.value).toBe('1');
      expect(quantity.getAttribute('aria-valuemax')).toBe('2');
      expect(form.textContent).toContain('De 1 até 2');

      type(quantity, '3');
      await settle();
      expect(button(form, 'Confirmar').disabled).toBe(true);
      expect(text(form.querySelector('[role=alert]'))).toBe('Quantidade indisponível. Restam apenas 2 unidade(s).');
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
      type(quantityInput(card('Copos')), '2');
      await settle();
      button(card('Copos'), 'Confirmar').click();
      await settle();
      // Enquanto envia: Confirmar em loading, stepper e Cancelar desabilitados
      expect(card('Copos').querySelector('button[type=submit]')?.classList).toContain('ant-btn-loading');
      expect(button(card('Copos'), 'Cancelar').disabled).toBe(true);
      expect(quantityInput(card('Copos')).disabled).toBe(true);

      const claim = http.expectOne(`${LIST_URL}/items/i1/claims`);
      expect(claim.request.method).toBe('POST');
      expect(claim.request.body).toEqual({ guestName: 'Maria', quantity: 2 });
      claim.flush({ claimId: 'c9', cancelToken: 'segredo' }, { status: 201, statusText: 'Created' });
      await flushList(
        publicList([
          item({
            quantity_claimed: 2,
            quantity_remaining: 1,
            groups: [
              {
                guest_name: 'Maria',
                guest_name_key: 'maria',
                quantity: 2,
                claims: [{ id: 'c9', quantity: 2 }],
              },
            ],
          }),
        ]),
      );

      expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c9: 'segredo' });
      expect(card('Copos').querySelector('form')).toBeNull();
      expect(card('Copos').querySelector('.chip-label')?.textContent?.trim()).toBe('Maria (2)');
      expect(card('Copos').textContent).toContain('2 de 3 já escolhido(s)');
      // Chip novo do próprio aparelho: destacado e com a microanimação
      const chip = card('Copos').querySelector('.chip')!;
      expect(chip.classList).toContain('chip-own');
      expect(chip.classList).toContain('pl-pop');
      expect(toast()).toContain('Escolha registrada.');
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
              groups: [
                maria([
                  { id: 'c1', quantity: 1 },
                  { id: 'c2', quantity: 1 },
                  { id: 'c3', quantity: 1 },
                ]),
              ],
            }),
          ]),
        );

        const maria3 = chip(card('Copos'), 'Maria (3)');
        expect(buttons(maria3, 'Desfazer')).toHaveLength(0);
        button(maria3, '−1').click();
        await settle();
        // Enquanto reduz: o chip fica meio apagado e o botão desabilitado
        expect(chip(card('Copos'), 'Maria (3)').classList).toContain('chip-busy');
        expect(button(chip(card('Copos'), 'Maria (3)'), '−1').disabled).toBe(true);

        const reduce = http.expectOne('/api/public/claims/c2/reduce');
        expect(reduce.request.method).toBe('POST');
        expect(reduce.request.body).toEqual({ cancelToken: 't2' });
        reduce.flush(null, NO_CONTENT);
        await flushList(
          publicList([
            item({
              quantity_claimed: 2,
              quantity_remaining: 1,
              groups: [
                maria([
                  { id: 'c1', quantity: 1 },
                  { id: 'c3', quantity: 1 },
                ]),
              ],
            }),
          ]),
        );

        expect(chip(card('Copos'), 'Maria (2)')).toBeDefined();
        expect(chip(card('Copos'), 'Maria (2)').classList).not.toContain('chip-busy');
        expect(card('Copos').textContent).toContain('2 de 3 já escolhido(s)');
        expect(toast()).toContain('Escolha desfeita.');
        // O Claim c2 foi apagado: o token sai do aparelho
        expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c1: 't1' });
      });

      it('com 1 unidade do aparelho, o botão vira "Desfazer", mesmo que o chip tenha mais de outro aparelho', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c2: 't2' }));
        await open(
          publicList([
            item({
              quantity_claimed: 2,
              quantity_remaining: 1,
              groups: [
                maria([
                  { id: 'c1', quantity: 1 },
                  { id: 'c2', quantity: 1 },
                ]),
              ],
            }),
          ]),
        );

        const maria2 = chip(card('Copos'), 'Maria (2)');
        expect(buttons(maria2, '−1')).toHaveLength(0);
        button(maria2, 'Desfazer').click();

        const reduce = http.expectOne('/api/public/claims/c2/reduce');
        expect(reduce.request.body).toEqual({ cancelToken: 't2' });
        reduce.flush(null, NO_CONTENT);
        await flushList(
          publicList([
            item({
              quantity_claimed: 1,
              quantity_remaining: 2,
              groups: [maria([{ id: 'c1', quantity: 1 }])],
            }),
          ]),
        );

        // O que sobrou é do outro aparelho: sem botões e sem destaque
        const left = chip(card('Copos'), 'Maria (1)');
        expect(left.querySelectorAll('button')).toHaveLength(0);
        expect(left.classList).not.toContain('chip-own');
      });

      it('Claim de 2 unidades: "−1" tira 1 e mantém o token, porque o Claim continua existindo', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c1: 't1' }));
        await open(
          publicList([
            item({
              quantity_claimed: 2,
              quantity_remaining: 1,
              groups: [maria([{ id: 'c1', quantity: 2 }])],
            }),
          ]),
        );

        button(chip(card('Copos'), 'Maria (2)'), '−1').click();
        http.expectOne('/api/public/claims/c1/reduce').flush(null, NO_CONTENT);
        await flushList(
          publicList([
            item({
              quantity_claimed: 1,
              quantity_remaining: 2,
              groups: [maria([{ id: 'c1', quantity: 1 }])],
            }),
          ]),
        );

        expect(button(chip(card('Copos'), 'Maria (1)'), 'Desfazer')).toBeDefined();
        expect(JSON.parse(localStorage.getItem(CLAIMS_KEY)!)).toEqual({ c1: 't1' });
      });

      it('chips de outro aparelho não mostram "−1" nem "Desfazer"', async () => {
        await open(
          publicList([
            item({
              quantity_claimed: 3,
              quantity_remaining: 0,
              groups: [
                maria([{ id: 'c1', quantity: 2 }]),
                {
                  ...maria([{ id: 'c2', quantity: 1 }]),
                  guest_name: 'José',
                  guest_name_key: 'jose',
                },
              ],
            }),
          ]),
        );
        expect(card('Copos').querySelectorAll('.chip')).toHaveLength(2);
        expect(card('Copos').querySelectorAll('.chip button')).toHaveLength(0);
      });

      it('erro na Reduction aparece no card, que relê a List', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c1: 't1' }));
        await open(
          publicList([
            item({
              quantity_claimed: 1,
              quantity_remaining: 2,
              groups: [maria([{ id: 'c1', quantity: 1 }])],
            }),
          ]),
        );

        button(chip(card('Copos'), 'Maria (1)'), 'Desfazer').click();
        http
          .expectOne('/api/public/claims/c1/reduce')
          .flush({ error: 'Você não pode alterar esta escolha.' }, { status: 403, statusText: 'Forbidden' });
        await flushList(
          publicList([
            item({
              quantity_claimed: 1,
              quantity_remaining: 2,
              groups: [maria([{ id: 'c1', quantity: 1 }])],
            }),
          ]),
        );

        expect(text(card('Copos').querySelector('[role=alert]'))).toBe('Você não pode alterar esta escolha.');
        expect(toast()).not.toContain('Escolha desfeita.');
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
              groups: [
                {
                  guest_name: 'Maria',
                  guest_name_key: 'maria',
                  quantity: 2,
                  claims: [{ id: 'c1', quantity: 2 }],
                },
              ],
            }),
          ],
          { closed: true },
        );

      it('mostra a faixa de encerrada e esconde "Vou levar", "−1" e "Desfazer"', async () => {
        localStorage.setItem(CLAIMS_KEY, JSON.stringify({ c1: 't1' }));
        await open(closedList());

        expect(page.textContent).toContain('Esta lista foi encerrada pelo anfitrião.');
        expect(page.textContent).toContain('Você ainda pode ver quem vai levar o quê, mas as escolhas estão fechadas.');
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
      type(quantityInput(card('Copos')), '3');
      await settle();
      button(card('Copos'), 'Confirmar').click();

      http
        .expectOne(`${LIST_URL}/items/i1/claims`)
        .flush({ error: 'Quantidade indisponível. Restam apenas 1 unidade(s).' }, { status: 409, statusText: 'Conflict' });
      await flushList(publicList([item({ quantity_claimed: 2, quantity_remaining: 1 })]));

      const form = card('Copos').querySelector('form')!;
      expect(form.textContent).toContain('Quantidade indisponível. Restam apenas 1 unidade(s).');
      expect(card('Copos').textContent).toContain('2 de 3 já escolhido(s)');
      expect(quantityInput(form).getAttribute('aria-valuemax')).toBe('1');
      expect(form.textContent).toContain('Só falta 1 unidade');
      expect(localStorage.getItem(CLAIMS_KEY)).toBeNull();
      expect(toast()).not.toContain('Escolha registrada.');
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

    it('sem nome, a saudação vira "Informar meu nome", que abre o pedido', async () => {
      await open(publicList([item({})]));
      button(modal()!, 'Só quero olhar').click();
      await settle();

      expect(page.querySelector('.guest-avatar')).toBeNull();
      button(page, 'Informar meu nome').click();
      await settle();
      expect(modal()?.textContent).toContain('Como você se chama?');
    });
  });

  describe('estados da tela', () => {
    beforeEach(() => localStorage.setItem(NAME_KEY, 'Maria'));

    it('carregando: skeleton com a capa e 3 cards até a List chegar', async () => {
      await start();
      const skeleton = page.querySelector('app-guest-list-skeleton [aria-busy=true]')!;
      expect(skeleton.getAttribute('aria-label')).toBe('Carregando a lista');
      expect(skeleton.querySelectorAll('.card')).toHaveLength(3);
      expect(page.querySelector('h1')).toBeNull();

      await respond(publicList([item({})]));
      expect(page.querySelector('app-guest-list-skeleton')).toBeNull();
      expect(names()).toEqual(['Copos']);
    });

    it('erro de rede: "Não deu para carregar a lista"; "Tentar de novo" volta ao skeleton e carrega', async () => {
      await open({ error: 'Erro interno', status: 500 });
      expect(text(page.querySelector('.ant-result-title'))).toBe('Não deu para carregar a lista');
      expect(text(page.querySelector('.ant-result-subtitle'))).toBe('Verifique sua conexão e tente de novo.');
      expect(FakeEventSource.instances).toHaveLength(0);

      button(page, 'Tentar de novo').click();
      await settle();
      expect(page.querySelector('app-guest-list-skeleton')).not.toBeNull();
      await respond(publicList([item({})]));

      expect(names()).toEqual(['Copos']);
      expect(FakeEventSource.open()).toHaveLength(1);
    });

    it('vazio: "Esta lista ainda não tem itens."', async () => {
      await open(publicList([]));
      expect(text(page.querySelector('nz-empty'))).toBe('Esta lista ainda não tem itens.');
      expect(text(page.querySelector('.summary'))).toBe('0 de 0 itens já completos');
    });

    it('sem capa, mostra o placeholder com o título sobreposto', async () => {
      await open(publicList([]));
      expect(page.querySelector('img.cover-image')).toBeNull();
      expect(page.querySelector('.cover .cover-placeholder')).not.toBeNull();
      expect(text(page.querySelector('.cover h1'))).toBe('Chá da Ana');
    });

    it('Items Complete ficam depois de "Já completos"; o resumo conta os completos', async () => {
      await open(
        publicList([
          item({ id: 'i1', name: 'Copos' }),
          item({
            id: 'i2',
            name: 'Pratos',
            quantity_needed: 1,
            quantity_claimed: 1,
            quantity_remaining: 0,
          }),
        ]),
      );

      expect(names()).toEqual(['Copos', 'Pratos']);
      expect(text(page.querySelector('nz-divider'))).toBe('Já completos');
      // O divisor vem entre os abertos e os completos
      const order = [...page.querySelectorAll('app-guest-item-card, nz-divider')].map((el) => el.tagName.toLowerCase());
      expect(order).toEqual(['app-guest-item-card', 'nz-divider', 'app-guest-item-card']);
      expect(card('Pratos').querySelector('.item-done')).not.toBeNull();
      expect(card('Copos').querySelector('.item-done')).toBeNull();
      expect(text(page.querySelector('.summary'))).toBe('1 de 2 itens já completos');
      expect(page.querySelector('.greeting-card nz-progress')?.getAttribute('aria-valuenow')).toBe('50');
    });

    it('sem Items Complete, não há divisor', async () => {
      await open(publicList([item({})]));
      expect(page.querySelector('nz-divider')).toBeNull();
    });

    it('o stepper sobe e desce entre 1 e o Remaining', async () => {
      await open(publicList([item({ quantity_claimed: 1, quantity_remaining: 2 })]));
      button(card('Copos'), 'Vou levar').click();
      await settle();
      const form = card('Copos').querySelector('form')!;
      const less = form.querySelector<HTMLButtonElement>('[aria-label="Menos uma unidade"]')!;
      const more = form.querySelector<HTMLButtonElement>('[aria-label="Mais uma unidade"]')!;
      expect(less.disabled).toBe(true);

      more.click();
      await settle();
      expect(quantityInput(form).value).toBe('2');
      expect(more.disabled).toBe(true);
      expect(less.disabled).toBe(false);

      less.click();
      await settle();
      expect(quantityInput(form).value).toBe('1');
      expect(less.disabled).toBe(true);
    });

    it('erro no Claim com o Item já Complete: o formulário fecha e o erro vira toast', async () => {
      await open(publicList([item({})]));
      button(card('Copos'), 'Vou levar').click();
      await settle();
      button(card('Copos'), 'Confirmar').click();

      http
        .expectOne(`${LIST_URL}/items/i1/claims`)
        .flush({ error: 'Quantidade indisponível. Restam apenas 0 unidade(s).' }, { status: 409, statusText: 'Conflict' });
      await flushList(publicList([item({ quantity_claimed: 3, quantity_remaining: 0 })]));

      expect(card('Copos').querySelector('form')).toBeNull();
      expect(card('Copos').querySelector('.item-done')).not.toBeNull();
      expect(toast()).toContain('Quantidade indisponível. Restam apenas 0 unidade(s).');
    });
  });

  it('Share link inválido ou trocado mostra a mensagem de link inválido', async () => {
    localStorage.setItem(NAME_KEY, 'Maria');
    await open({ error: GONE, status: 404 });
    expect(text(page.querySelector('.ant-result-title'))).toBe('Lista não encontrada');
    expect(page.textContent).toContain(GONE);
    expect(page.querySelector('h1')).toBeNull();
    expect(buttons(page, 'Tentar de novo')).toHaveLength(0);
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
            groups: [
              {
                guest_name: 'José',
                guest_name_key: 'jose',
                quantity: 2,
                claims: [{ id: 'c9', quantity: 2 }],
              },
            ],
          }),
        ]),
      );

      expect(card('Copos').textContent).toContain('2 de 3 já escolhido(s)');
      expect(chipLabels(card('Copos'))).toEqual(['José (2)']);
    });

    it('uma edição do Host (título e Items) aparece sem recarregar', async () => {
      await open(publicList([item({})]));
      await push(
        publicList([item({ name: 'Copos de vidro' }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })], {
          title: 'Chá da Ana e do Beto',
        }),
      );

      expect(page.querySelector('h1')?.textContent).toContain('Chá da Ana e do Beto');
      expect(names()).toEqual(['Copos de vidro', 'Pratos']);
    });

    it('depois de uma queda, o estado completo enviado na reconexão substitui a tela', async () => {
      await open(publicList([item({ id: 'i1', name: 'Copos' }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]));
      stream().drop();
      await settle();
      // O navegador reconecta sozinho e o back-end manda a List inteira de novo
      await push(publicList([item({ id: 'i2', name: 'Pratos', sort_order: 2 })]));

      expect(names()).toEqual(['Pratos']);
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

    it('o indicador "ao vivo" acompanha o stream e some ao sair da tela', async () => {
      await open(publicList([item({})]));
      const live = TestBed.inject(LiveStatus);
      await push(publicList([item({})]));
      expect(live.state()).toBe('connected');

      stream().drop();
      expect(live.state()).toBe('reconnecting');

      harness.fixture.destroy();
      expect(live.state()).toBeNull();
    });

    it('mudança de outro aparelho realça o card (pl-flash) e o chip novo entra com pl-pop', async () => {
      await open(publicList([item({ id: 'i1', name: 'Copos' }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]));
      // O mesmo estado (eco) não realça nada
      await push(publicList([item({ id: 'i1', name: 'Copos' }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]));
      expect(page.querySelectorAll('.pl-flash')).toHaveLength(0);

      await push(
        publicList([
          item({
            id: 'i1',
            name: 'Copos',
            quantity_claimed: 1,
            quantity_remaining: 2,
            groups: [
              {
                guest_name: 'José',
                guest_name_key: 'jose',
                quantity: 1,
                claims: [{ id: 'c9', quantity: 1 }],
              },
            ],
          }),
          item({ id: 'i2', name: 'Pratos', sort_order: 2 }),
        ]),
      );

      expect(card('Copos').querySelector('.item-body')?.classList).toContain('pl-flash');
      expect(card('Pratos').querySelector('.item-body')?.classList).not.toContain('pl-flash');
      expect(card('Copos').querySelector('.chip')?.classList).toContain('pl-pop');
      // Sem toast para mudanças de outros
      expect(toast()).toBe('');
    });

    it('o eco do Claim deste aparelho pelo stream não realça o card', async () => {
      await open(publicList([item({})]));
      button(card('Copos'), 'Vou levar').click();
      await settle();
      button(card('Copos'), 'Confirmar').click();
      const claimed = publicList([
        item({
          quantity_claimed: 1,
          quantity_remaining: 2,
          groups: [
            {
              guest_name: 'Maria',
              guest_name_key: 'maria',
              quantity: 1,
              claims: [{ id: 'c9', quantity: 1 }],
            },
          ],
        }),
      ]);
      http.expectOne(`${LIST_URL}/items/i1/claims`).flush({ claimId: 'c9', cancelToken: 't9' }, { status: 201, statusText: 'Created' });
      await flushList(claimed);
      await push(claimed);

      expect(card('Copos').querySelector('.pl-flash')).toBeNull();
    });

    it('formulário aberto e o Item fica Complete por outra pessoa: fecha e o card vai para "Já completos"', async () => {
      await open(publicList([item({ id: 'i1', name: 'Copos' }), item({ id: 'i2', name: 'Pratos', sort_order: 2 })]));
      button(card('Copos'), 'Vou levar').click();
      await settle();

      await push(
        publicList([
          item({ id: 'i2', name: 'Pratos', sort_order: 2 }),
          item({
            id: 'i1',
            name: 'Copos',
            quantity_claimed: 3,
            quantity_remaining: 0,
            groups: [
              {
                guest_name: 'José',
                guest_name_key: 'jose',
                quantity: 3,
                claims: [{ id: 'c9', quantity: 3 }],
              },
            ],
          }),
        ]),
      );

      expect(page.querySelector('app-claim-form')).toBeNull();
      expect(names()).toEqual(['Pratos', 'Copos']);
      expect(card('Copos').querySelector('.item-done')).not.toBeNull();
      expect(card('Copos').querySelector('.item-body')?.classList).toContain('pl-flash');
    });

    it('o Remaining cai abaixo da quantidade escolhida: aviso no formulário e Confirmar desabilitado', async () => {
      await open(publicList([item({})]));
      button(card('Copos'), 'Vou levar').click();
      await settle();
      type(quantityInput(card('Copos')), '3');
      await settle();
      expect(button(card('Copos'), 'Confirmar').disabled).toBe(false);

      await push(publicList([item({ quantity_claimed: 2, quantity_remaining: 1 })]));

      const form = card('Copos').querySelector('form')!;
      expect(text(form.querySelector('[role=alert]'))).toBe('Quantidade indisponível. Restam apenas 1 unidade(s).');
      expect(button(form, 'Confirmar').disabled).toBe(true);
      expect(quantityInput(form).getAttribute('aria-valuemax')).toBe('1');
    });

    it('fecha o stream ao sair da tela', async () => {
      await open(publicList([item({})]));
      harness.fixture.destroy();
      expect(FakeEventSource.open()).toHaveLength(0);
    });
  });
});
