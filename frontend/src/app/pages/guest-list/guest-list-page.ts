import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import { apiErrorMessage } from '../../api-error';
import type { ItemStatus, PublicList } from '../../api-types';
import { GuestDeviceService, isValidGuestName } from '../../guest/guest-device.service';
import { PublicListService } from '../../guest/public-list.service';
import { ClaimForm } from './claim-form';

// Fluxo 4.2, passo 7: o back-end responde 404 com esta mesma mensagem
const LIST_GONE = 'Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou.';

// Por que o pedido de nome está aberto: ao abrir a List, antes de um Claim ou pelo "trocar"
type NameAsk = 'open' | 'claim' | 'change';

// Visão do Guest (/l/:shareCode): cabeçalho da List, pedido de nome e Claims nos cards
@Component({
  selector: 'app-guest-list-page',
  imports: [
    DatePipe,
    FormsModule,
    NzAlertModule,
    NzButtonModule,
    NzCardModule,
    NzEmptyModule,
    NzInputModule,
    NzModalModule,
    NzProgressModule,
    NzTagModule,
    NzTypographyModule,
    ClaimForm,
  ],
  templateUrl: './guest-list-page.html',
  styleUrl: './guest-list-page.less',
})
export class GuestListPage {
  private readonly lists = inject(PublicListService);
  private readonly device = inject(GuestDeviceService);
  private readonly shareCode = inject(ActivatedRoute).snapshot.paramMap.get('shareCode')!;

  protected readonly list = signal<PublicList | null>(null);
  // `gone` = link inválido ou trocado (não adianta tentar de novo)
  protected readonly loadError = signal<{ message: string; gone: boolean } | null>(null);

  // Guest name salvo no aparelho
  protected readonly guestName = this.device.name;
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

  constructor() {
    void this.load();
  }

  protected async load() {
    this.loadError.set(null);
    try {
      this.list.set(await this.lists.load(this.shareCode));
      if (!this.guestName()) this.askName('open');
    } catch (error) {
      this.showLoadError(error);
    }
  }

  // Relê a List (saldo atualizado). Uma falha passageira mantém a tela como está.
  private async refresh() {
    try {
      this.list.set(await this.lists.load(this.shareCode));
    } catch (error) {
      if (isGone(error)) this.showLoadError(error);
    }
  }

  private showLoadError(error: unknown) {
    const gone = isGone(error);
    this.loadError.set({ message: gone ? LIST_GONE : apiErrorMessage(error, 'Não foi possível carregar a lista.'), gone });
  }

  protected percent(item: ItemStatus): number {
    return Math.round((item.quantity_claimed / item.quantity_needed) * 100);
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
    if (!guestName) return;
    this.claimBusy.set(true);
    this.claimError.set(null);
    try {
      await this.lists.claim(this.shareCode, item.id, guestName, quantity);
      this.claimingId.set(null);
    } catch (error) {
      // Ex.: outro Guest levou o que restava (regra 14): a mensagem fica no formulário
      this.claimError.set(apiErrorMessage(error));
    }
    // Com sucesso ou erro, o card mostra o saldo real
    await this.refresh();
    this.claimBusy.set(false);
  }
}

function isGone(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 404;
}
