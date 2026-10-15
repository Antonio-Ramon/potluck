import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';

// Larguras das linhas de cada card (nome, descrição), para não parecerem iguais; a barra ocupa tudo
const CARDS = [
  { name: '60%', description: '90%' },
  { name: '45%', description: '80%' },
  { name: '55%', description: '70%' },
];

// Carregando a tela do Guest: capa, 3 linhas de texto e 3 cards com miniatura, com a forma do layout final
@Component({
  selector: 'app-guest-list-skeleton',
  imports: [NzSkeletonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="skeleton" aria-busy="true" aria-label="Carregando a lista">
      <nz-skeleton-element class="cover" nzType="image" [nzActive]="true" />
      <div class="body">
        <nz-skeleton class="lines" [nzActive]="true" [nzTitle]="{ width: '70%' }" [nzParagraph]="{ rows: 2, width: ['50%', '60%'] }" />
        @for (card of cards; track $index) {
          <div class="card">
            <nz-skeleton-element class="thumb" nzType="image" [nzActive]="true" />
            <nz-skeleton
              class="card-lines"
              [nzActive]="true"
              [nzTitle]="{ width: card.name }"
              [nzParagraph]="{ rows: 2, width: [card.description, '100%'] }"
            />
          </div>
        }
      </div>
    </div>
  `,
  styleUrl: './guest-list-skeleton.less',
})
export class GuestListSkeleton {
  protected readonly cards = CARDS;
}
