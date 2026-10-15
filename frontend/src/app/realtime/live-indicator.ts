import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NzBadgeModule } from 'ng-zorro-antd/badge';
import { LiveState } from './live-status';

// Indicador "ao vivo": ponto verde pulsando enquanto o stream está aberto; cinza com "reconectando…" se cair.
// O nzStatus="processing" pulsaria em azul; aqui o verde = conectado, com o pulso próprio (pl-pulse).
@Component({
  selector: 'app-live-indicator',
  imports: [NzBadgeModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nz-badge
      class="live"
      [class.live-connected]="connected()"
      [nzStatus]="connected() ? 'success' : 'default'"
      [nzText]="connected() ? 'ao vivo' : 'reconectando…'"
      [attr.title]="connected() ? 'Esta tela se atualiza sozinha' : 'Tentando reconectar'"
    />
  `,
  styles: `
    @import '../../theme/tokens.less';

    :host {
      display: inline-flex;
      align-items: center;
    }

    .live {
      display: inline-flex;
      align-items: center;
      line-height: 1;

      ::ng-deep {
        .ant-badge-status-dot {
          width: 8px;
          height: 8px;
          top: 0;
        }

        .ant-badge-status-text {
          margin-left: 6px;
          font-size: 12px;
          color: @text-color-secondary;
        }
      }
    }

    .live-connected ::ng-deep .ant-badge-status-dot {
      animation: pl-pulse 2s ease-out infinite;
    }
  `,
})
export class LiveIndicator {
  readonly state = input.required<LiveState>();
  protected readonly connected = computed(() => this.state() === 'connected');
}
