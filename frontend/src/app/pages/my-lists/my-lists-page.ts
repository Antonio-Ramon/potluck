import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzMessageService } from 'ng-zorro-antd/message';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import { apiErrorMessage } from '../../api-error';
import { HostListService, HostListSummary } from '../../host/host-list.service';
import { SessionService } from '../../session/session.service';

// "Minhas listas": as Lists do Host, criar uma nova, sair e excluir a conta
@Component({
  selector: 'app-my-lists-page',
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    NzAlertModule,
    NzButtonModule,
    NzCardModule,
    NzEmptyModule,
    NzInputModule,
    NzModalModule,
    NzTagModule,
    NzTypographyModule,
  ],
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
  protected readonly loadError = signal<string | null>(null);

  protected readonly atLimit = computed(() => {
    const lists = this.lists();
    const host = this.host();
    return !!lists && !!host && lists.length >= host.maxLists;
  });
  protected readonly limitMessage = computed(
    () => `Você atingiu o limite de ${this.host()?.maxLists} listas. Apague uma antiga para criar outra.`,
  );

  // "Nova lista"
  protected readonly creating = signal(false);
  protected readonly saving = signal(false);
  protected newTitle = '';

  // "Excluir minha conta": o OK só libera com o e-mail da conta digitado
  protected readonly deleting = signal(false);
  protected readonly removingAccount = signal(false);
  protected readonly confirmEmail = signal('');
  protected readonly emailConfirmed = computed(
    () => this.confirmEmail().trim().toLowerCase() === this.host()?.email.toLowerCase(),
  );

  constructor() {
    void this.reload();
  }

  protected async reload() {
    this.loadError.set(null);
    try {
      this.lists.set(await this.hostLists.lists());
    } catch (error) {
      this.loadError.set(apiErrorMessage(error, 'Não foi possível carregar as suas listas.'));
    }
  }

  protected openCreate() {
    this.newTitle = '';
    this.creating.set(true);
  }

  protected async create() {
    const title = this.newTitle.trim();
    if (!title) return;
    this.saving.set(true);
    try {
      const list = await this.hostLists.createList(title);
      this.creating.set(false);
      this.message.success('Lista criada. Agora adicione os itens.');
      await this.router.navigateByUrl(`/minhas-listas/${list.id}`);
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected async logout() {
    try {
      await this.session.logout();
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    }
  }

  protected openDeleteAccount() {
    this.confirmEmail.set('');
    this.deleting.set(true);
  }

  protected async deleteAccount() {
    if (!this.emailConfirmed()) return;
    this.removingAccount.set(true);
    try {
      await this.session.deleteAccount(this.confirmEmail().trim());
      this.deleting.set(false);
      this.message.success('Sua conta e todas as suas listas foram excluídas.');
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.removingAccount.set(false);
    }
  }
}
