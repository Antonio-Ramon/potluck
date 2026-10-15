import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzAvatarModule } from 'ng-zorro-antd/avatar';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import type { ClaimGroup, ItemStatus } from '../../api-types';
import { ClaimChip } from '../../claims/claim-chip';
import { GuestDeviceService } from '../../guest/guest-device.service';
import { ClaimForm } from './claim-form';

// Card de um Item na tela do Guest (variação 1a): miniatura, nome, descrição, progresso, chips e o
// "Vou levar" largo embaixo, que vira o formulário inline. Item Complete: card compacto e esmaecido.
// A página decide o estado (formulário aberto, Reduction em andamento, realces); o card só mostra.
@Component({
  selector: 'app-guest-item-card',
  imports: [
    NzAlertModule,
    NzAvatarModule,
    NzButtonModule,
    NzCardModule,
    NzIconModule,
    NzProgressModule,
    NzTagModule,
    NzTypographyModule,
    ClaimChip,
    ClaimForm,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guest-item-card.html',
  styleUrl: './guest-item-card.less',
})
export class GuestItemCard {
  private readonly device = inject(GuestDeviceService);

  readonly item = input.required<ItemStatus>();
  // List Closed: sem "Vou levar" e sem ações nos chips (regra 5)
  readonly closed = input(false);
  readonly formOpen = input(false);
  readonly claimBusy = input(false);
  readonly claimError = input<string | null>(null);
  // Uma Reduction em andamento na tela; `busyChip` = o chip dela, se for deste Item
  readonly reducing = input(false);
  readonly busyChip = input<string | null>(null);
  readonly reduceError = input<string | null>(null);
  // Mudou ao vivo (pl-flash) e chips novos ou aumentados (pl-pop), por guest_name_key
  readonly flash = input(false);
  readonly freshChips = input<ReadonlySet<string>>(new Set());

  readonly startClaim = output<void>();
  readonly confirmClaim = output<number>();
  readonly cancelClaim = output<void>();
  readonly reduce = output<ClaimGroup>();

  protected readonly complete = computed(() => this.item().quantity_remaining === 0);
  protected readonly label = computed(() => `${this.item().quantity_claimed} de ${this.item().quantity_needed} já escolhido(s)`);
  protected readonly remainingLabel = computed(() => {
    const remaining = this.item().quantity_remaining;
    return remaining === 1 ? 'falta 1' : `faltam ${remaining}`;
  });
  protected readonly percent = computed(() => Math.round((this.item().quantity_claimed / this.item().quantity_needed) * 100));
  protected readonly canClaim = computed(() => !this.complete() && !this.closed());

  // Unidades do chip que este aparelho pode reduzir; nenhuma numa List Closed
  protected reducible(group: ClaimGroup): number {
    return this.closed() ? 0 : this.device.ownedUnits(group);
  }

  protected own(group: ClaimGroup): boolean {
    return this.device.ownedUnits(group) > 0;
  }
}
