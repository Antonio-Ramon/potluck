import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NzAvatarModule } from 'ng-zorro-antd/avatar';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzTagModule } from 'ng-zorro-antd/tag';
import type { ClaimGroup } from '../api-types';

// Tamanhos do chip (documentação, seções 1.3 e 1.4):
// `large` 36 px (card aberto do Guest), `default` 32 px (Item Complete do Guest), `small` 30 px (editor do Host)
export type ClaimChipSize = 'large' | 'default' | 'small';

// `guest`: inicial em fundo branco e ação primária; `host`: inicial em primário claro e ação com borda
export type ClaimChipVariant = 'guest' | 'host';

const AVATAR_SIZE: Record<ClaimChipSize, number> = { large: 26, default: 24, small: 22 };

// Chip "Maria (2)" de um Item, usado na tela do Guest e no editor do Host: nz-tag arredondada com a inicial
// (nz-avatar) e o botão "−1"/"Desfazer".
// `reducible` = quantas unidades do chip quem está vendo pode reduzir: as do próprio aparelho
// para o Guest (regra 21), todas para o Host (regra 24), 0 quando não pode (ex.: List Closed).
// Com 2 ou mais, o botão é "−1"; com 1, vira "Desfazer" (regra 20); com 0, não aparece.
@Component({
  selector: 'app-claim-chip',
  imports: [NzAvatarModule, NzButtonModule, NzTagModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nz-tag
      class="chip"
      [class.chip-large]="size() === 'large'"
      [class.chip-default]="size() === 'default'"
      [class.chip-small]="size() === 'small'"
      [class.chip-host]="variant() === 'host'"
      [class.chip-own]="own()"
      [class.chip-busy]="busy()"
      [class.pl-pop]="fresh()"
      [class.chip-actionable]="reducible() > 0"
    >
      <nz-avatar class="chip-avatar" [nzSize]="avatarSize()" [nzText]="initial()" aria-hidden="true" />
      <span class="chip-label">{{ group().guest_name }} ({{ group().quantity }})</span>
      @if (reducible() > 0) {
        <button
          nz-button
          [nzType]="variant() === 'guest' ? 'primary' : 'default'"
          nzShape="round"
          nzSize="small"
          type="button"
          class="chip-action"
          [attr.aria-label]="actionLabel()"
          [disabled]="disabled()"
          (click)="reduce.emit()"
        >{{ reducible() > 1 ? '−1' : 'Desfazer' }}</button>
      }
    </nz-tag>
  `,
  styleUrl: './claim-chip.less',
})
export class ClaimChip {
  readonly group = input.required<ClaimGroup>();
  readonly reducible = input(0);
  // Uma Reduction em andamento na tela: evita reduzir duas vezes com cliques seguidos
  readonly disabled = input(false);
  // A Reduction em andamento é deste chip: ele fica meio apagado
  readonly busy = input(false);
  // Chip do próprio aparelho (Guest): destacado em primário claro
  readonly own = input(false);
  // Chip novo ou aumentado agora: entra com a microanimação pl-pop
  readonly fresh = input(false);
  readonly size = input<ClaimChipSize>('default');
  readonly variant = input<ClaimChipVariant>('guest');

  readonly reduce = output<void>();

  protected readonly avatarSize = computed(() => AVATAR_SIZE[this.size()]);
  protected readonly initial = computed(() => [...this.group().guest_name.trim()][0]?.toUpperCase() ?? '');
  protected readonly actionLabel = computed(() =>
    this.reducible() > 1 ? `Tirar 1 unidade de ${this.group().guest_name}` : `Desfazer a escolha de ${this.group().guest_name}`,
  );
}
