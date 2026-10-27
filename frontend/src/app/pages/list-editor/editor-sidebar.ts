import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzGridModule } from 'ng-zorro-antd/grid';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { NzQRCodeModule } from 'ng-zorro-antd/qr-code';
import { NzSegmentedModule } from 'ng-zorro-antd/segmented';
import { NzStatisticModule } from 'ng-zorro-antd/statistic';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import type { ItemStatus } from '../../api-types';
import type { HostList } from '../../host/host-list.service';
import { shareLink } from '../../share-link';

const SUMMARY = 'Resumo';
const SHARE = 'Compartilhar';

// Lateral do editor (variação 2b): um card com o Segmented "Resumo | Compartilhar" (padrão: Compartilhar)
// e o rodapé fixo com "Gerar novo link" e o switch de Closed (documentação, seção 1.3).
@Component({
  selector: 'app-editor-sidebar',
  imports: [
    FormsModule,
    NzButtonModule,
    NzCardModule,
    NzGridModule,
    NzIconModule,
    NzPopconfirmModule,
    NzProgressModule,
    NzQRCodeModule,
    NzSegmentedModule,
    NzStatisticModule,
    NzSwitchModule,
    NzTypographyModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './editor-sidebar.html',
  styleUrl: './editor-sidebar.less',
})
export class EditorSidebar {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly list = input.required<HostList>();
  readonly items = input.required<ItemStatus[]>();
  // Encerrar/Reabrir em andamento: o switch gira e o botão fica desativado
  readonly toggling = input(false);
  // Gera o novo Share link; o OK do Popconfirm fica em loading até a promessa terminar
  readonly newLink = input.required<() => Promise<boolean>>();

  // "Copiar": copia pela página (com o toast); o link copiável avisa só que copiou
  readonly copy = output<void>();
  readonly copied = output<void>();
  readonly toggleClosed = output<void>();

  protected readonly tabs = [SUMMARY, SHARE];
  protected readonly tab = signal<string>(SHARE);
  protected readonly summaryTab = SUMMARY;

  protected readonly total = computed(() => this.items().length);
  protected readonly complete = computed(() => this.items().filter((item) => item.quantity_remaining === 0).length);
  protected readonly units = computed(() => this.items().reduce((sum, item) => sum + item.quantity_claimed, 0));
  protected readonly needed = computed(() => this.items().reduce((sum, item) => sum + item.quantity_needed, 0));
  // Guests distintos pelo Guest name normalizado
  protected readonly guests = computed(
    () => new Set(this.items().flatMap((item) => item.groups.map((group) => group.guest_name_key))).size,
  );
  protected readonly percent = computed(() => (this.total() ? Math.round((this.complete() / this.total()) * 100) : 0));
  protected readonly shareUrl = computed(() => shareLink(this.list().shareCode));
  // O link sem o "https://", como no protótipo
  protected readonly shortUrl = computed(() => this.shareUrl().replace(/^https?:\/\//, ''));
  protected readonly toggleLabel = computed(() => (this.list().closed ? 'Reabrir lista' : 'Encerrar lista'));

  constructor() {
    // O nz-switch não expõe papel nem rótulo: o botão dele vira um switch acessível ("Encerrar lista"/"Reabrir lista")
    afterRenderEffect(() => {
      const button = this.host.nativeElement.querySelector<HTMLButtonElement>('.state-switch button');
      if (!button) return;
      button.setAttribute('role', 'switch');
      button.setAttribute('aria-checked', String(!this.list().closed));
      button.setAttribute('aria-label', this.toggleLabel());
    });
  }

  protected toggle() {
    if (!this.toggling()) this.toggleClosed.emit();
  }
}
