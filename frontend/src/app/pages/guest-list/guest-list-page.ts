import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, WritableSignal, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  CalendarOutline,
  DisconnectOutline,
  EnvironmentOutline,
  GiftOutline,
  InboxOutline,
  MessageOutline,
  MinusOutline,
  PlusOutline,
  SmileOutline,
  UserOutline,
} from '@ant-design/icons-angular/icons';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzAvatarModule } from 'ng-zorro-antd/avatar';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzDividerModule } from 'ng-zorro-antd/divider';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule, provideNzIconsPatch } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzMessageService } from 'ng-zorro-antd/message';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { NzResultModule } from 'ng-zorro-antd/result';
import { apiErrorMessage } from '../../api-error';
import type { ClaimGroup, ItemStatus, PublicList } from '../../api-types';
import { longEventDate } from '../../event-date';
import { GuestDeviceService, isValidGuestName } from '../../guest/guest-device.service';
import { PublicListService } from '../../guest/public-list.service';
import { ListStreamService } from '../../realtime/list-stream.service';
import { GuestItemCard } from './guest-item-card';
import { GuestListSkeleton } from './guest-list-skeleton';
import { changedItems, grownChips, hostMessageLegend, splitChipKey } from '../../realtime/list-changes';

// Fluxo 4.2, passo 7: o back-end responde 404 com esta mesma mensagem
export const LIST_GONE = 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.';

// Duração das microanimações (documentação, seção 4): realce ao vivo e chip novo
const FLASH_MS = 1600;
const POP_MS = 400;

// Por que o pedido de nome está aberto: ao abrir a List, antes de um Claim ou pelo "trocar"
type NameAsk = 'open' | 'claim' | 'change';

// Visão do Guest (/l/:shareCode): capa, dados da List, saudação, cards dos Items e pedido de nome.
// O tempo real chega pelo stream; o indicador "ao vivo" do cabeçalho vem do próprio stream (LiveStatus).
@Component({
  selector: 'app-guest-list-page',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    NzAlertModule,
    NzAvatarModule,
    NzButtonModule,
    NzCardModule,
    NzDividerModule,
    NzEmptyModule,
    NzIconModule,
    NzInputModule,
    NzModalModule,
    NzProgressModule,
    NzResultModule,
    GuestItemCard,
    GuestListSkeleton,
  ],
  providers: [
    provideNzIconsPatch([
      CalendarOutline,
      EnvironmentOutline,
      MessageOutline,
      UserOutline,
      PlusOutline,
      MinusOutline,
      SmileOutline,
      DisconnectOutline,
      InboxOutline,
      GiftOutline,
    ]),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guest-list-page.html',
  styleUrl: './guest-list-page.less',
})
export class GuestListPage {
  private readonly lists = inject(PublicListService);
  private readonly device = inject(GuestDeviceService);
  private readonly stream = inject(ListStreamService);
  private readonly message = inject(NzMessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly shareCode = inject(ActivatedRoute).snapshot.paramMap.get('shareCode')!;

  protected readonly list = signal<PublicList | null>(null);
  // `gone` = link inválido ou trocado (não adianta tentar de novo)
  protected readonly loadError = signal<{ gone: boolean } | null>(null);
  protected readonly goneMessage = LIST_GONE;

  // Abertos primeiro, depois os Complete (o back-end já manda nessa ordem, cada grupo na ordem do Host)
  protected readonly openItems = computed(() => this.list()?.items.filter((item) => item.quantity_remaining > 0) ?? []);
  protected readonly doneItems = computed(() => this.list()?.items.filter((item) => item.quantity_remaining === 0) ?? []);
  protected readonly summary = computed(() => {
    const total = this.list()?.items.length ?? 0;
    return `${this.doneItems().length} de ${total} itens já completos`;
  });
  protected readonly summaryPercent = computed(() => {
    const total = this.list()?.items.length ?? 0;
    return total ? Math.round((this.doneItems().length / total) * 100) : 0;
  });
  protected readonly eventDate = computed(() => {
    const eventAt = this.list()?.event_at;
    return eventAt ? longEventDate(eventAt) : null;
  });
  protected readonly messageLegend = computed(() => hostMessageLegend(this.list()?.title ?? ''));

  // Guest name salvo no aparelho
  protected readonly guestName = this.device.name;
  protected readonly guestInitial = computed(() => [...(this.guestName() ?? '').trim()][0]?.toUpperCase() ?? '');
  protected readonly askingName = signal(false);
  protected readonly nameAsk = signal<NameAsk>('open');
  protected readonly nameDraft = signal('');
  protected readonly nameValid = computed(() => isValidGuestName(this.nameDraft()));
  // Item cujo "Vou levar" esperava o nome
  private pendingItemId: string | null = null;

  // Formulário do "Vou levar": um aberto por vez
  protected readonly claimingId = signal<string | null>(null);
  protected readonly claimBusy = signal(false);
  protected readonly claimError = signal<string | null>(null);

  // "−1"/"Desfazer": uma Reduction por vez (o chip dela fica meio apagado); o erro aparece no card do Item
  protected readonly reducingChip = signal<{ itemId: string; key: string } | null>(null);
  protected readonly reduceError = signal<{ itemId: string; message: string } | null>(null);

  // Realces: Items que mudaram ao vivo (pl-flash) e chips novos ou aumentados (pl-pop, "itemId/chave")
  protected readonly flashing = signal<ReadonlySet<string>>(new Set());
  private readonly popping = signal<ReadonlySet<string>>(new Set());
  protected readonly freshByItem = computed(() => {
    const byItem = new Map<string, Set<string>>();
    for (const key of this.popping()) {
      const [itemId, chip] = splitChipKey(key);
      byItem.set(itemId, (byItem.get(itemId) ?? new Set()).add(chip));
    }
    return byItem;
  });
  protected readonly noChips: ReadonlySet<string> = new Set();
  private readonly flashTokens = new Map<string, number>();
  private readonly popTokens = new Map<string, number>();
  // Item de um Claim ou Reduction deste aparelho em andamento: a mudança dele não pisca
  private actingItemId: string | null = null;

  // Tempo real: aberto uma vez, depois da primeira leitura
  private streaming = false;

  constructor() {
    void this.load();
  }

  protected async load() {
    this.loadError.set(null);
    try {
      const list = await this.lists.load(this.shareCode);
      this.list.set(list);
      // Numa List Closed não há Claim a fazer: não pergunta o nome
      if (!this.guestName() && !list.closed) this.askName('open');
      this.watch();
    } catch (error) {
      this.loadError.set({ gone: isGone(error) });
    }
  }

  // Mudanças feitas por outros (Claims, edições do Host) chegam pelo stream, com o estado completo.
  // Share link trocado ou List apagada: a mensagem de link inválido.
  private watch() {
    if (this.streaming) return;
    this.streaming = true;
    this.stream
      .watch(this.shareCode)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        if (event.type === 'state') this.show(event.list, true);
        else this.loadError.set({ gone: true });
      });
  }

  // Relê a List depois de uma ação deste aparelho, para o saldo aparecer sem esperar o stream.
  // Uma falha passageira mantém a tela como está.
  private async refresh() {
    try {
      this.show(await this.lists.load(this.shareCode), false);
    } catch (error) {
      if (isGone(error)) this.loadError.set({ gone: true });
    }
  }

  // `live` = veio pelo stream. Um estado igual ao da tela (o eco de uma ação deste aparelho) não realça nada;
  // o Item da ação em andamento também não pisca, porque a mudança é deste aparelho.
  private show(list: PublicList, live: boolean) {
    const previous = this.list();
    this.list.set(list);
    if (previous) {
      this.pulse(this.popping, this.popTokens, grownChips(previous, list), POP_MS);
      if (live) {
        const changed = changedItems(previous, list).filter((id) => id !== this.actingItemId);
        this.pulse(this.flashing, this.flashTokens, changed, FLASH_MS);
      }
    }
    const claimingId = this.claimingId();
    if (!claimingId) return;
    // Encerrada enquanto o formulário estava aberto: a faixa explica, o formulário fecha
    if (list.closed) {
      this.closeClaim();
      return;
    }
    // Item que ficou Complete (outro Guest levou o resto) ou foi apagado: o formulário fecha e o card vai
    // para "Já completos". Um erro do Claim que estava no formulário vira toast.
    const claiming = list.items.find((item) => item.id === claimingId);
    if (!claiming || claiming.quantity_remaining === 0) {
      const error = this.claimError();
      if (error) this.message.error(error);
      this.closeClaim();
    }
  }

  // Liga a classe da microanimação nas chaves e desliga depois de `ms`, a não ser que tenham sido religadas
  private pulse(target: WritableSignal<ReadonlySet<string>>, tokens: Map<string, number>, keys: string[], ms: number) {
    if (!keys.length) return;
    target.update((current) => new Set([...current, ...keys]));
    for (const key of keys) {
      const token = (tokens.get(key) ?? 0) + 1;
      tokens.set(key, token);
      setTimeout(() => {
        if (tokens.get(key) !== token) return;
        tokens.delete(key);
        target.update((current) => new Set([...current].filter((k) => k !== key)));
      }, ms);
    }
  }

  // --- Guest name (regras 25 a 27)

  protected askName(reason: NameAsk) {
    this.nameAsk.set(reason);
    this.nameDraft.set(this.guestName() ?? '');
    this.askingName.set(true);
  }

  protected saveName() {
    if (!this.nameValid()) return;
    this.device.setName(this.nameDraft());
    this.askingName.set(false);
    this.message.success('Nome salvo neste aparelho.');
    const pending = this.pendingItemId;
    this.pendingItemId = null;
    if (pending) this.openClaim(pending);
  }

  // "Só quero olhar" ou "Cancelar": nenhum Claim sem nome (regra 26)
  protected skipName() {
    this.askingName.set(false);
    this.pendingItemId = null;
  }

  // --- Claim

  protected startClaim(item: ItemStatus) {
    if (this.guestName()) {
      this.openClaim(item.id);
    } else {
      this.pendingItemId = item.id;
      this.askName('claim');
    }
  }

  private openClaim(itemId: string) {
    this.claimError.set(null);
    this.claimingId.set(itemId);
  }

  protected closeClaim() {
    this.claimingId.set(null);
    this.claimError.set(null);
  }

  protected async confirmClaim(item: ItemStatus, quantity: number) {
    const guestName = this.guestName();
    if (!guestName || this.claimBusy()) return;
    this.actingItemId = item.id;
    this.claimBusy.set(true);
    this.claimError.set(null);
    try {
      await this.lists.claim(this.shareCode, item.id, guestName, quantity);
      this.claimingId.set(null);
      this.message.success('Escolha registrada.');
    } catch (error) {
      // Ex.: outro Guest levou o que restava (regra 14): a mensagem fica no formulário
      this.claimError.set(apiErrorMessage(error));
    }
    // Com sucesso ou erro, o card mostra o saldo real
    await this.refresh();
    this.claimBusy.set(false);
    this.actingItemId = null;
  }

  // --- Reduction e Cancellation (regras 20, 21 e 5)

  // Reduz o Claim mais recente deste aparelho no chip
  protected async reduce(item: ItemStatus, group: ClaimGroup) {
    const target = this.device.reduceTarget(group);
    if (!target || this.reducingChip()) return;
    this.actingItemId = item.id;
    this.reducingChip.set({ itemId: item.id, key: group.guest_name_key });
    this.reduceError.set(null);
    try {
      await this.lists.reduce(target);
      this.message.success('Escolha desfeita.');
    } catch (error) {
      // Ex.: a List foi encerrada nesse meio-tempo (409)
      this.reduceError.set({ itemId: item.id, message: apiErrorMessage(error) });
    }
    await this.refresh();
    this.reducingChip.set(null);
    this.actingItemId = null;
  }

  protected busyChip(item: ItemStatus): string | null {
    const chip = this.reducingChip();
    return chip?.itemId === item.id ? chip.key : null;
  }
}

function isGone(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 404;
}
