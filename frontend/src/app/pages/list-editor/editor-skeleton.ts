import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';

// Larguras do nome de cada linha de Item, para não parecerem iguais
const ITEM_NAMES = ['50%', '35%', '45%'];

// Carregando o editor (documentação, seção 1.3): skeleton em duas colunas com a forma do layout final.
// Capa e dados, 3 linhas de Item; na lateral, os números e o QR Code.
@Component({
  selector: 'app-editor-skeleton',
  imports: [NzSkeletonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="skeleton" aria-busy="true" aria-label="Carregando a lista">
      <nz-skeleton-element nzType="input" class="back" [nzActive]="true" />
      <div class="columns">
        <div class="main">
          <div class="card cover-card">
            <nz-skeleton-element class="cover" nzType="image" [nzActive]="true" />
            <nz-skeleton class="pad" [nzActive]="true" [nzTitle]="{ width: '60%' }" [nzParagraph]="{ rows: 1, width: '40%' }" />
          </div>
          <div class="card pad items">
            <nz-skeleton-element nzType="input" class="items-title" [nzActive]="true" />
            @for (name of itemNames; track $index) {
              <div class="item">
                <nz-skeleton-element class="thumb" nzType="image" [nzActive]="true" />
                <nz-skeleton class="item-lines" [nzActive]="true" [nzTitle]="{ width: name }" [nzParagraph]="{ rows: 1, width: '100%' }" />
              </div>
            }
          </div>
        </div>
        <div class="aside">
          <div class="card pad stack">
            <nz-skeleton-element nzType="input" class="line" [nzActive]="true" />
            <div class="stats">
              @for (stat of [1, 2, 3]; track stat) {
                <nz-skeleton-element nzType="button" class="stat" [nzActive]="true" nzShape="square" />
              }
            </div>
          </div>
          <div class="card pad stack">
            <nz-skeleton-element nzType="input" class="line wide" [nzActive]="true" />
            <nz-skeleton-element nzType="button" class="bar" [nzActive]="true" />
            <nz-skeleton-element class="qr" nzType="image" [nzActive]="true" />
          </div>
        </div>
      </div>
    </div>
  `,
  styleUrl: './editor-skeleton.less',
})
export class EditorSkeleton {
  protected readonly itemNames = ITEM_NAMES;
}
