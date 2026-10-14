import { Component, computed, input, output } from '@angular/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzTagModule } from 'ng-zorro-antd/tag';
import type { ClaimGroup } from '../api-types';

// Chip "Maria (2)" de um Item, usado na tela do Guest e no editor do Host.
// `reducible` = quantas unidades do chip quem está vendo pode reduzir: as do próprio aparelho
// para o Guest (regra 21), todas para o Host (regra 24), 0 quando não pode (ex.: List Closed).
// Com 2 ou mais, o botão é "−1"; com 1, vira "Desfazer" (regra 20); com 0, não aparece.
@Component({
  selector: 'app-claim-chip',
  imports: [NzButtonModule, NzTagModule],
  template: `
    <nz-tag class="chip">
      <span class="chip-label">{{ group().guest_name }} ({{ group().quantity }})</span>
      @if (reducible() > 0) {
        <button
          nz-button
          nzType="link"
          nzSize="small"
          class="chip-action"
          [attr.aria-label]="actionLabel()"
          [disabled]="disabled()"
          (click)="reduce.emit()"
        >
          {{ reducible() > 1 ? '−1' : 'Desfazer' }}
        </button>
      }
    </nz-tag>
  `,
  styles: `
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-right: 0;
    }
    /* Botão-link dentro do chip, sem a altura de botão */
    .chip-action {
      height: auto;
      padding: 0 2px;
      font-size: inherit;
      line-height: inherit;
    }
  `,
})
export class ClaimChip {
  readonly group = input.required<ClaimGroup>();
  readonly reducible = input(0);
  // Uma Reduction em andamento: evita reduzir duas vezes com cliques seguidos
  readonly disabled = input(false);

  readonly reduce = output<void>();

  protected readonly actionLabel = computed(() =>
    this.reducible() > 1 ? `Tirar 1 unidade de ${this.group().guest_name}` : `Desfazer a escolha de ${this.group().guest_name}`,
  );
}
