import { Component } from '@angular/core';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import { environment } from '../../../environments/environment';

// Página de privacidade: o que guardamos, quem vê o quê e como apagar
@Component({
  selector: 'app-privacy-page',
  imports: [NzTypographyModule],
  templateUrl: './privacy-page.html',
})
export class PrivacyPage {
  protected readonly contactEmail = environment.contactEmail;
}
