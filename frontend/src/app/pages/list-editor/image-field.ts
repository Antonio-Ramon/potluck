import { Component, input, output } from '@angular/core';
import { NzButtonModule } from 'ng-zorro-antd/button';

// Imagem com "Enviar", "Trocar" e "Remover", para a capa da List e a imagem do Item.
// Só escolhe o arquivo: reduzir e enviar fica com quem usa o campo.
@Component({
  selector: 'app-image-field',
  imports: [NzButtonModule],
  template: `
    @if (url(); as url) {
      <img class="preview" [src]="url" [alt]="alt()" />
    }
    <!-- Seletor nativo, escondido: o botão abre a câmera ou a galeria no celular -->
    <input #file type="file" accept="image/*" hidden (change)="choose(file)" />
    <div class="actions">
      <button nz-button type="button" [nzLoading]="busy()" (click)="file.click()">
        {{ url() ? 'Trocar imagem' : 'Enviar imagem' }}
      </button>
      @if (url()) {
        <button nz-button type="button" nzDanger [disabled]="busy()" (click)="removed.emit()">Remover imagem</button>
      }
    </div>
  `,
  styles: `
    @import 'ng-zorro-antd/style/themes/default.less';

    :host {
      display: block;
    }

    .preview {
      display: block;
      width: 100%;
      max-height: 220px;
      margin-bottom: 8px;
      object-fit: cover;
      border-radius: @border-radius-base;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
  `,
})
export class ImageField {
  readonly url = input<string | null>(null);
  // Texto alternativo da imagem
  readonly alt = input('');
  readonly busy = input(false);

  readonly picked = output<File>();
  readonly removed = output<void>();

  protected choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    // Limpa a escolha para o mesmo arquivo poder ser escolhido de novo
    input.value = '';
    if (file) this.picked.emit(file);
  }
}
