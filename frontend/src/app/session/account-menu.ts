import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { NzAvatarModule } from 'ng-zorro-antd/avatar';
import { NzDropdownModule } from 'ng-zorro-antd/dropdown';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzMenuModule } from 'ng-zorro-antd/menu';
import { NzMessageService } from 'ng-zorro-antd/message';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { apiErrorMessage } from '../api-error';
import { loadStylesheet } from '../lazy-styles';
import { Host, SessionService } from './session.service';

// Menu da conta do Host no cabeçalho: avatar com Dropdown (Minhas listas, Sair, Excluir minha conta).
// Fica num @defer da moldura, para o Dropdown e o Modal não pesarem no bundle inicial.
@Component({
  selector: 'app-account-menu',
  imports: [FormsModule, RouterLink, NzAvatarModule, NzDropdownModule, NzIconModule, NzInputModule, NzMenuModule, NzModalModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-menu.html',
  styleUrl: './account-menu.less',
})
export class AccountMenu {
  private readonly session = inject(SessionService);
  private readonly message = inject(NzMessageService);
  private readonly router = inject(Router);

  readonly host = input.required<Host>();

  constructor() {
    // CSS do Dropdown e do Menu, fora do bundle inicial; chega antes de alguém abrir o menu
    void loadStylesheet('account-menu-styles.css');
  }

  protected readonly initial = computed(() => {
    const host = this.host();
    return (host.name?.trim() || host.email).charAt(0).toUpperCase();
  });

  // "Excluir minha conta": o OK só libera com o e-mail da conta digitado
  protected readonly deleting = signal(false);
  protected readonly removingAccount = signal(false);
  protected readonly confirmEmail = signal('');
  protected readonly emailConfirmed = computed(
    () => this.confirmEmail().trim().toLowerCase() === this.host().email.toLowerCase(),
  );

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

  protected closeDeleteAccount() {
    if (!this.removingAccount()) this.deleting.set(false);
  }

  protected async deleteAccount() {
    if (!this.emailConfirmed() || this.removingAccount()) return;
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
