import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DatabaseOutline, DeleteOutline, EyeOutline, MailOutline, SafetyOutline } from '@ant-design/icons-angular/icons';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzIconModule, provideNzIconsPatch } from 'ng-zorro-antd/icon';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import { environment } from '../../../environments/environment';

// Página de privacidade: o que guardamos, quem vê o quê e como apagar. Artigo em card, largura de leitura.
@Component({
  selector: 'app-privacy-page',
  imports: [NzAlertModule, NzCardModule, NzIconModule, NzTypographyModule],
  providers: [provideNzIconsPatch([SafetyOutline, DatabaseOutline, EyeOutline, DeleteOutline, MailOutline])],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './privacy-page.html',
  styleUrl: './privacy-page.less',
})
export class PrivacyPage {
  protected readonly contactEmail = environment.contactEmail;
}
