import { Component } from '@angular/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzTypographyModule } from 'ng-zorro-antd/typography';

// Página inicial de quem chega sem Share link
@Component({
  selector: 'app-landing-page',
  imports: [NzButtonModule, NzTypographyModule],
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.less',
})
export class LandingPage {}
