import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzAvatarModule } from 'ng-zorro-antd/avatar';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import type { ClaimGroup, ItemStatus } from '../../api-types';
import { ClaimChip } from '../../claims/claim-chip';

// Linha de um Item no editor (documentação, seção 1.3): miniatura, nome, "Completo ✓", descrição em uma linha,
// ações ↑/↓/Editar/Apagar, progresso e os chips com "−1"/"Desfazer" do Host (regra 24).
// A barra fica verde ao completar: o nz-progress muda para "success" sozinho em 100%.
@Component({
  selector: 'app-editor-item',
  imports: [
    NzAlertModule,
    NzAvatarModule,
    NzButtonModule,
    NzIconModule,
    NzPopconfirmModule,
    NzProgressModule,
    NzTagModule,
    NzTypographyModule,
    ClaimChip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="row" [attr.aria-label]="item().name">
      @if (item().image_url; as url) {
        <nz-avatar class="thumb" nzShape="square" [nzSize]="56" [nzSrc]="url" [nzAlt]="item().name" />
      } @else {
        <nz-avatar class="thumb thumb-empty" nzShape="square" [nzSize]="56" nzIcon="picture" aria-hidden="true" />
      }
      <div class="body">
        <div class="top">
          <div class="text">
            <div class="name-row">
              <h3 class="name">{{ item().name }}</h3>
              @if (complete()) {
                <nz-tag nzColor="success" class="complete-tag">Completo ✓</nz-tag>
              }
            </div>
            @if (item().description; as description) {
              <p class="description" nz-typography nzType="secondary" nzEllipsis [nzContent]="description"></p>
            }
          </div>
          <div class="actions">
            <button
              nz-button
              nzType="text"
              nzShape="circle"
              type="button"
              aria-label="Subir"
              [disabled]="first() || actionsDisabled()"
              (click)="moveUp.emit()"
            >
              <nz-icon nzType="arrow-up" aria-hidden="true" />
            </button>
            <button
              nz-button
              nzType="text"
              nzShape="circle"
              type="button"
              aria-label="Descer"
              [disabled]="last() || actionsDisabled()"
              (click)="moveDown.emit()"
            >
              <nz-icon nzType="arrow-down" aria-hidden="true" />
            </button>
            <button
              nz-button
              nzType="text"
              nzShape="circle"
              type="button"
              aria-label="Editar item"
              class="edit"
              [disabled]="actionsDisabled()"
              (click)="edit.emit()"
            >
              <nz-icon nzType="edit" aria-hidden="true" />
            </button>
            <button
              nz-button
              nzType="text"
              nzShape="circle"
              type="button"
              aria-label="Apagar item"
              class="delete"
              [disabled]="actionsDisabled()"
              nz-popconfirm
              [nzPopconfirmTitle]="deleteQuestion()"
              nzPopconfirmPlacement="bottomRight"
              nzPopconfirmOverlayClassName="pl-popconfirm"
              [nzOkButtonProps]="{ nzDanger: true }"
              nzOkText="Apagar"
              nzCancelText="Cancelar"
              [nzBeforeConfirm]="confirmDelete"
            >
              <nz-icon nzType="delete" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div class="progress-row">
          <nz-progress
            class="progress"
            nzSize="small"
            [nzPercent]="percent()"
            [nzShowInfo]="false"
            [nzStrokeWidth]="6"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            [attr.aria-valuenow]="percent()"
            [attr.aria-label]="progressLabel()"
          />
          <span class="progress-label">{{ progressLabel() }}</span>
        </div>
        @if (item().groups.length) {
          <div class="chips">
            @for (group of item().groups; track group.guest_name_key) {
              <app-claim-chip
                size="small"
                variant="host"
                [group]="group"
                [reducible]="group.quantity"
                [disabled]="reducing()"
                [busy]="busyChip() === group.guest_name_key"
                [fresh]="freshChips().has(group.guest_name_key)"
                (reduce)="reduce.emit(group)"
              />
            }
          </div>
        }
        @if (error(); as error) {
          <nz-alert class="row-error" nzType="error" nzShowIcon [nzMessage]="error" role="alert" />
        }
      </div>
    </article>
  `,
  styleUrl: './editor-item.less',
})
export class EditorItem {
  readonly item = input.required<ItemStatus>();
  readonly first = input(false);
  readonly last = input(false);
  // ↑/↓ em andamento em qualquer Item: a ordem é global, as ações de todos esperam
  readonly actionsDisabled = input(false);
  // Uma Reduction em andamento na tela: todos os botões de chip ficam desativados
  readonly reducing = input(false);
  // guest_name_key do chip sendo reduzido neste Item (fica meio apagado)
  readonly busyChip = input<string | null>(null);
  // guest_name_key dos chips novos ou aumentados agora (pl-pop)
  readonly freshChips = input<ReadonlySet<string>>(new Set());
  // Recusa de apagar, mover ou reduzir, vinda do back-end
  readonly error = input<string | null>(null);
  // Apaga o Item; o OK do Popconfirm fica em loading até a promessa terminar
  readonly deleteItem = input.required<(item: ItemStatus) => Promise<boolean>>();

  readonly moveUp = output<void>();
  readonly moveDown = output<void>();
  readonly edit = output<void>();
  readonly reduce = output<ClaimGroup>();

  protected readonly complete = computed(() => this.item().quantity_remaining === 0);
  protected readonly percent = computed(() => {
    const { quantity_claimed, quantity_needed } = this.item();
    return quantity_needed ? Math.round((quantity_claimed / quantity_needed) * 100) : 0;
  });
  protected readonly progressLabel = computed(
    () => `${this.item().quantity_claimed} de ${this.item().quantity_needed} escolhido(s)`,
  );
  protected readonly deleteQuestion = computed(
    () => `Apagar “${this.item().name}”? As escolhas dos convidados nesse item também somem.`,
  );

  protected readonly confirmDelete = (): Promise<boolean> => this.deleteItem()(this.item());
}
