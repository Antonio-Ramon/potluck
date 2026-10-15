import { ChangeDetectionStrategy, Component } from '@angular/core';
import {
  CheckCircleOutline,
  EditOutline,
  GiftOutline,
  GoogleOutline,
  PictureOutline,
  PlusOutline,
  ShareAltOutline,
} from '@ant-design/icons-angular/icons';
import { NzAvatarModule } from 'ng-zorro-antd/avatar';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzGridModule } from 'ng-zorro-antd/grid';
import { NzIconModule, provideNzIconsPatch } from 'ng-zorro-antd/icon';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import { LiveIndicator } from '../../realtime/live-indicator';

// Passos do "Como funciona"
interface Step {
  icon: string;
  title: string;
  text: string;
}

// Página inicial de quem chega sem Share link: hero lado a lado com a prévia do produto (variação 3a)
// e "Como funciona" em 3 cards
@Component({
  selector: 'app-landing-page',
  imports: [
    NzAvatarModule,
    NzButtonModule,
    NzCardModule,
    NzGridModule,
    NzIconModule,
    NzProgressModule,
    NzTagModule,
    NzTypographyModule,
    LiveIndicator,
  ],
  providers: [
    provideNzIconsPatch([
      GoogleOutline,
      GiftOutline,
      PictureOutline,
      PlusOutline,
      EditOutline,
      ShareAltOutline,
      CheckCircleOutline,
    ]),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.less',
})
export class LandingPage {
  protected readonly steps: Step[] = [
    {
      icon: 'edit',
      title: 'Monte a lista',
      text: 'Título, data, local e os itens que a casa nova precisa, com quantidade e foto.',
    },
    {
      icon: 'share-alt',
      title: 'Mande o link',
      text: 'Pelo WhatsApp ou por QR Code. Quem abrir vê tudo na hora, sem criar conta.',
    },
    {
      icon: 'check-circle',
      title: 'Cada um marca o que vai levar',
      text: '“Vou levar 2 copos.” Todos veem quem leva o quê, e a lista se atualiza sozinha.',
    },
  ];
}
