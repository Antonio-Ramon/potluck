import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzImageModule } from 'ng-zorro-antd/image';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { shortEventDate } from '../../event-date';
import { HostListSummary } from '../../host/host-list.service';

// Card de uma List em "Minhas listas": capa 16:9 (ou o presente), tag "Encerrada", data,
// "X de Y itens completos" com a barra e o número de convidados. O card inteiro leva ao editor.
// Os ícones (calendar, team, lock, gift) vêm registrados pela página.
@Component({
  selector: 'app-list-card',
  imports: [RouterLink, NzCardModule, NzIconModule, NzImageModule, NzProgressModule, NzTagModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './list-card.html',
  styleUrl: './list-card.less',
})
export class ListCard {
  readonly list = input.required<HostListSummary>();

  protected readonly date = computed(() => {
    const eventAt = this.list().eventAt;
    return eventAt ? shortEventDate(eventAt) : 'Sem data definida';
  });
  protected readonly progressLabel = computed(
    () => `${this.list().completeItemCount} de ${this.list().itemCount} itens completos`,
  );
  // Sem Items, a barra fica vazia (e não verde)
  protected readonly percent = computed(() => {
    const { itemCount, completeItemCount } = this.list();
    return itemCount ? Math.round((completeItemCount / itemCount) * 100) : 0;
  });
  protected readonly guestsLabel = computed(() => {
    const count = this.list().guestCount;
    return count === 1 ? '1 convidado' : `${count} convidados`;
  });
}
