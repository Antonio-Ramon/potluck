import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzUploadFile, NzUploadModule } from 'ng-zorro-antd/upload';
import { longEventDate } from '../../event-date';
import type { HostList } from '../../host/host-list.service';

// Cabeçalho do editor (documentação, seção 1.3): nz-card com a capa 21:9 e os botões flutuantes
// "Trocar capa"/remover, o título com a tag "Encerrada", data, local, recado e "Editar dados".
// Só escolhe o arquivo: reduzir e enviar fica com a página.
@Component({
  selector: 'app-list-header',
  imports: [NzButtonModule, NzCardModule, NzIconModule, NzTagModule, NzUploadModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nz-card class="header-card" [nzBordered]="false" [nzCover]="cover">
      <div class="heading">
        <div class="facts">
          <div class="title-row">
            <h1 class="title">{{ list().title }}</h1>
            @if (list().closed) {
              <nz-tag class="closed-tag"><nz-icon nzType="lock" aria-hidden="true" />Encerrada</nz-tag>
            }
          </div>
          @if (eventDate(); as date) {
            <div class="fact"><nz-icon nzType="calendar" aria-hidden="true" /><span>{{ date }}</span></div>
          }
          @if (list().location; as location) {
            <div class="fact"><nz-icon nzType="environment" aria-hidden="true" /><span>{{ location }}</span></div>
          }
        </div>
        <button nz-button type="button" (click)="editDetails.emit()">
          <nz-icon nzType="edit" aria-hidden="true" />Editar dados
        </button>
      </div>
      @if (list().message; as message) {
        <div class="host-message">
          <nz-icon nzType="message" aria-hidden="true" />
          <p>{{ message }}</p>
        </div>
      }
    </nz-card>

    <ng-template #cover>
      <div class="cover" [class.cover-busy]="coverBusy()">
        @if (list().coverUrl; as url) {
          <img class="cover-image" [src]="url" alt="Capa da lista" />
        } @else {
          <div class="cover-placeholder"><nz-icon nzType="picture" aria-hidden="true" /></div>
        }
        <div class="cover-actions">
          <nz-upload
            nzAccept="image/*"
            [nzShowUploadList]="false"
            [nzDisabled]="coverBusy()"
            [nzBeforeUpload]="choose"
          >
            <button nz-button type="button" class="cover-button" [nzLoading]="coverBusy()">
              @if (!coverBusy()) {
                <nz-icon nzType="picture" aria-hidden="true" />
              }
              {{ list().coverUrl ? 'Trocar capa' : 'Enviar capa' }}
            </button>
          </nz-upload>
          @if (list().coverUrl) {
            <button
              nz-button
              nzDanger
              type="button"
              class="cover-button cover-remove"
              aria-label="Remover capa"
              [disabled]="coverBusy()"
              (click)="removeCover.emit()"
            >
              <nz-icon nzType="delete" aria-hidden="true" />
            </button>
          }
        </div>
      </div>
    </ng-template>
  `,
  styleUrl: './list-header.less',
})
export class ListHeader {
  readonly list = input.required<HostList>();
  // Envio ou remoção da capa em andamento: o botão gira e a imagem fica meio apagada
  readonly coverBusy = input(false);

  readonly pickCover = output<File>();
  readonly removeCover = output<void>();
  readonly editDetails = output<void>();

  protected readonly eventDate = computed(() => {
    const eventAt = this.list().eventAt;
    return eventAt ? longEventDate(eventAt) : null;
  });

  // O nz-upload só entrega o arquivo: false impede o envio dele, a página reduz e envia
  protected readonly choose = (file: NzUploadFile): boolean => {
    this.pickCover.emit(file as unknown as File);
    return false;
  };
}
