import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { filter, map } from 'rxjs';
import { LiveIndicator } from './realtime/live-indicator';
import { LiveStatus } from './realtime/live-status';
import { AccountMenu } from './session/account-menu';
import { SessionService } from './session/session.service';

// Moldura do app: cabeçalho sticky com a marca, o indicador "ao vivo" e o menu da conta; conteúdo; rodapé.
// HTML simples em vez do nz-layout, que traria menu, CDK e ícones para o bundle inicial.
// Menu da conta e indicador ficam em @defer: só carregam quando há Host logado ou tempo real na tela.
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, NzIconDirective, AccountMenu, LiveIndicator],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.less',
})
export class App {
  private readonly router = inject(Router);

  protected readonly host = inject(SessionService).host;
  protected readonly live = inject(LiveStatus).state;
  protected readonly year = new Date().getFullYear();

  // Caminho atual, sem query nem fragmento
  private readonly path = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url.split(/[?#]/)[0]),
    ),
    { initialValue: '' },
  );

  protected readonly onLanding = computed(() => this.path() === '/');
  protected readonly onPrivacy = computed(() => this.path() === '/privacidade');
}
