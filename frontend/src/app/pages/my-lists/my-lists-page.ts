import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  CalendarOutline,
  GiftOutline,
  LockOutline,
  PlusOutline,
  TeamOutline,
} from '@ant-design/icons-angular/icons';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzGridModule } from 'ng-zorro-antd/grid';
import { NzIconModule, provideNzIconsPatch } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzMessageService } from 'ng-zorro-antd/message';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzResultModule } from 'ng-zorro-antd/result';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import { apiErrorMessage } from '../../api-error';
import { HostListService, HostListSummary } from '../../host/host-list.service';
import { SessionService } from '../../session/session.service';
import { ListCard } from './list-card';

// Larguras das linhas de cada card do skeleton (título, data), para não parecerem iguais
const SKELETON_CARDS = [
  { title: '70%', date: '50%' },
  { title: '55%', date: '40%' },
  { title: '65%', date: '45%' },
];

// "Minhas listas": as Lists do Host em cards e criar uma nova. Sair e excluir a conta ficam no menu da conta (cabeçalho).
@Component({
  selector: 'app-my-lists-page',
  imports: [
    FormsModule,
    NzAlertModule,
    NzButtonModule,
    NzEmptyModule,
    NzFormModule,
    NzGridModule,
    NzIconModule,
    NzInputModule,
    NzModalModule,
    NzResultModule,
    NzSkeletonModule,
    NzTooltipModule,
    NzTypographyModule,
    ListCard,
  ],
  providers: [provideNzIconsPatch([PlusOutline, CalendarOutline, TeamOutline, LockOutline, GiftOutline])],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-lists-page.html',
  styleUrl: './my-lists-page.less',
})
export class MyListsPage {
  private readonly session = inject(SessionService);
  private readonly hostLists = inject(HostListService);
  private readonly message = inject(NzMessageService);
  private readonly router = inject(Router);

  protected readonly host = this.session.host;
  // null = carregando
  protected readonly lists = signal<HostListSummary[] | null>(null);
  protected readonly loadError = signal(false);
  protected readonly skeletonCards = SKELETON_CARDS;

  // "Olá, Ana": só o primeiro nome
  protected readonly firstName = computed(() => this.host()?.name?.trim().split(/\s+/)[0] || null);
  protected readonly maxLists = computed(() => this.host()?.maxLists ?? 0);

  protected readonly atLimit = computed(() => {
    const lists = this.lists();
    return !!lists && !!this.host() && lists.length >= this.maxLists();
  });
  protected readonly limitMessage = computed(
    () => `Você atingiu o limite de ${this.maxLists()} listas. Apague uma antiga para criar outra.`,
  );

  // "Nova lista"
  protected readonly creating = signal(false);
  protected readonly saving = signal(false);
  protected readonly newTitle = signal('');
  protected readonly titleFilled = computed(() => this.newTitle().trim().length > 0);

  constructor() {
    void this.reload();
  }

  protected async reload() {
    this.loadError.set(false);
    try {
      this.lists.set(await this.hostLists.lists());
    } catch {
      this.loadError.set(true);
    }
  }

  protected openCreate() {
    this.newTitle.set('');
    this.creating.set(true);
  }

  // Enquanto cria, o modal não fecha
  protected closeCreate() {
    if (!this.saving()) this.creating.set(false);
  }

  protected async create() {
    const title = this.newTitle().trim();
    if (!title || this.saving()) return;
    this.saving.set(true);
    try {
      const list = await this.hostLists.createList(title);
      this.creating.set(false);
      this.message.success('Lista criada.');
      await this.router.navigateByUrl(`/minhas-listas/${list.id}`);
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }
}
