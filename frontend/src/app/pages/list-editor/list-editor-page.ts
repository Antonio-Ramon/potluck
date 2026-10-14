import { Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzMessageService } from 'ng-zorro-antd/message';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import type { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../api-error';
import type { ClaimGroup, ItemStatus, PublicList } from '../../api-types';
import { ClaimChip } from '../../claims/claim-chip';
import { fromLocalInput, toLocalInput } from '../../host/datetime-local';
import { HostList, HostListService, ItemFields, hostOrder } from '../../host/host-list.service';
import { ListStreamService } from '../../realtime/list-stream.service';
import { ImageField } from './image-field';
import { ItemForm } from './item-form';

// Editor da List (/minhas-listas/:id): dados da List, Share link, Closed, apagar e os Items
@Component({
  selector: 'app-list-editor-page',
  imports: [
    FormsModule,
    RouterLink,
    NzAlertModule,
    NzButtonModule,
    NzCardModule,
    NzInputModule,
    NzModalModule,
    NzTagModule,
    NzTypographyModule,
    ClaimChip,
    ImageField,
    ItemForm,
  ],
  templateUrl: './list-editor-page.html',
  styleUrl: './list-editor-page.less',
})
export class ListEditorPage {
  private readonly hostLists = inject(HostListService);
  private readonly message = inject(NzMessageService);
  private readonly modal = inject(NzModalService);
  private readonly router = inject(Router);
  private readonly stream = inject(ListStreamService);
  private readonly listId = inject(ActivatedRoute).snapshot.paramMap.get('id')!;

  protected readonly list = signal<HostList | null>(null);
  // Na ordem do Host; null = carregando
  protected readonly items = signal<ItemStatus[] | null>(null);
  protected readonly loadError = signal<string | null>(null);

  // Dados da List
  protected title = '';
  protected eventAt = '';
  protected location = '';
  protected listMessage = '';
  protected readonly savingDetails = signal(false);

  // Items: um formulário de edição aberto por vez
  private readonly addForm = viewChild<ItemForm>('addForm');
  protected readonly adding = signal(false);
  protected readonly addError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly savingItem = signal(false);
  protected readonly editError = signal<string | null>(null);
  // Erro de apagar ou mover, mostrado no próprio Item
  protected readonly rowError = signal<{ itemId: string; message: string } | null>(null);
  protected readonly busyItemId = signal<string | null>(null);
  // "−1"/"Desfazer" do Host: uma Reduction por vez
  protected readonly reducing = signal(false);

  // Imagens: capa da List e imagem do Item em edição, uma operação por vez em cada uma
  protected readonly coverBusy = signal(false);
  protected readonly itemImageBusy = signal(false);

  // Apagar a List: o OK só libera com o título digitado
  protected readonly deletingList = signal(false);
  protected readonly confirmTitle = signal('');
  protected readonly removingList = signal(false);

  // Tempo real: stream aberto pelo Share link atual da List
  private watching: { shareCode: string; subscription: Subscription } | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.watching?.subscription.unsubscribe());
    void this.load();
  }

  protected async load() {
    this.loadError.set(null);
    try {
      const list = await this.hostLists.getList(this.listId);
      this.showList(list);
      await this.refreshItems();
      this.watch(list.shareCode);
    } catch (error) {
      this.loadError.set(apiErrorMessage(error, 'Não foi possível carregar a lista.'));
    }
  }

  // `previous` = a List mostrada antes de uma mudança que chegou pelo stream: um campo que o Host
  // está editando (rascunho diferente do valor anterior) não é sobrescrito.
  private showList(list: HostList, previous?: HostList) {
    this.list.set(list);
    const keep = (draft: string, before: string) => previous !== undefined && draft !== before;
    if (!keep(this.title, previous?.title ?? '')) this.title = list.title;
    if (!keep(this.eventAt, toLocalInput(previous?.eventAt ?? null))) this.eventAt = toLocalInput(list.eventAt);
    if (!keep(this.location, previous?.location ?? '')) this.location = list.location ?? '';
    if (!keep(this.listMessage, previous?.message ?? '')) this.listMessage = list.message ?? '';
  }

  // --- Tempo real

  // Mudanças feitas fora desta tela (Claims dos Guests, outra aba, Table Editor) chegam pelo stream,
  // que é o mesmo dos Guests, pelo Share link. Com um código novo, troca de stream.
  private watch(shareCode: string) {
    if (this.watching?.shareCode === shareCode) return;
    this.watching?.subscription.unsubscribe();
    const subscription = this.stream.watch(shareCode).subscribe((event) => {
      if (event.type === 'state') this.applyState(event.list);
      else void this.followShareCode();
    });
    this.watching = { shareCode, subscription };
  }

  private applyState(state: PublicList) {
    const current = this.list();
    if (!current) return;
    this.items.set(hostOrder(state.items));
    const list: HostList = {
      ...current,
      title: state.title,
      eventAt: state.event_at,
      location: state.location,
      message: state.message,
      coverUrl: state.cover_url,
      closed: state.closed,
    };
    this.showList(list, current);
  }

  // O stream avisou que o Share link não vale mais: link trocado em outra aba ou List apagada.
  // Relê a List pela rota do Host para seguir o código novo.
  private async followShareCode() {
    this.watching = null;
    try {
      const list = await this.hostLists.getList(this.listId);
      this.list.set(list);
      this.watch(list.shareCode);
    } catch (error) {
      this.loadError.set(apiErrorMessage(error, 'Não foi possível carregar a lista.'));
    }
  }

  private async refreshItems() {
    const list = this.list();
    if (list) this.items.set(await this.hostLists.items(list.shareCode));
  }

  // --- Dados da List

  protected async saveDetails() {
    if (!this.title.trim()) return;
    this.savingDetails.set(true);
    try {
      const list = await this.hostLists.updateList(this.listId, {
        title: this.title.trim(),
        eventAt: fromLocalInput(this.eventAt),
        location: this.location.trim() || null,
        message: this.listMessage.trim() || null,
      });
      this.showList(list);
      this.message.success('Lista salva.');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.savingDetails.set(false);
    }
  }

  // --- Capa

  // A resposta traz a List inteira, mas só a capa muda: os campos em edição ficam como estão
  protected async setCover(file: File) {
    this.coverBusy.set(true);
    try {
      const updated = await this.hostLists.setCover(this.listId, file);
      this.list.update((list) => list && { ...list, coverUrl: updated.coverUrl });
    } catch (error) {
      this.message.error(apiErrorMessage(error, 'Não foi possível enviar a imagem.'));
    } finally {
      this.coverBusy.set(false);
    }
  }

  protected async removeCover() {
    this.coverBusy.set(true);
    try {
      await this.hostLists.removeCover(this.listId);
      this.list.update((list) => list && { ...list, coverUrl: null });
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.coverBusy.set(false);
    }
  }

  // --- Share link

  protected async copyLink() {
    try {
      await navigator.clipboard.writeText(this.list()!.shareUrl);
      this.message.success('Link copiado.');
    } catch {
      this.message.error('Não foi possível copiar. Selecione o link e copie à mão.');
    }
  }

  protected confirmNewLink() {
    this.modal.confirm({
      nzTitle: 'Gerar um novo link?',
      nzContent: 'O link atual para de funcionar na hora. Quem só tem o link antigo vai precisar do novo.',
      nzOkText: 'Gerar novo link',
      nzCancelText: 'Cancelar',
      nzOnOk: () => this.newLink(),
    });
  }

  private async newLink() {
    try {
      const list = await this.hostLists.newShareLink(this.listId);
      this.list.set(list);
      this.watch(list.shareCode);
      this.message.success('Novo link gerado. Envie-o aos convidados.');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    }
  }

  // --- Closed

  protected toggleClosed() {
    if (this.list()!.closed) {
      void this.setClosed(false);
      return;
    }
    this.modal.confirm({
      nzTitle: 'Encerrar a lista?',
      nzContent: 'Os convidados continuam vendo a lista, mas não podem mais escolher itens nem desfazer escolhas. Você pode reabrir depois.',
      nzOkText: 'Encerrar lista',
      nzCancelText: 'Cancelar',
      nzOnOk: () => this.setClosed(true),
    });
  }

  private async setClosed(closed: boolean) {
    try {
      this.list.set(await this.hostLists.setClosed(this.listId, closed));
      this.message.success(closed ? 'Lista encerrada.' : 'Lista reaberta.');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    }
  }

  // --- Apagar a List

  protected openDeleteList() {
    this.confirmTitle.set('');
    this.deletingList.set(true);
  }

  protected titleConfirmed(): boolean {
    return this.confirmTitle().trim() === this.list()?.title;
  }

  protected async deleteList() {
    if (!this.titleConfirmed()) return;
    this.removingList.set(true);
    try {
      await this.hostLists.deleteList(this.listId, this.confirmTitle().trim());
      this.deletingList.set(false);
      this.message.success('Lista apagada.');
      await this.router.navigateByUrl('/minhas-listas');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.removingList.set(false);
    }
  }

  // --- Items

  protected async addItem(fields: ItemFields) {
    this.adding.set(true);
    this.addError.set(null);
    try {
      await this.hostLists.createItem(this.listId, fields);
      this.addForm()?.reset();
      await this.refreshItems();
    } catch (error) {
      this.addError.set(apiErrorMessage(error));
    } finally {
      this.adding.set(false);
    }
  }

  protected startEdit(item: ItemStatus) {
    this.editError.set(null);
    this.rowError.set(null);
    this.editingId.set(item.id);
  }

  protected itemFields(item: ItemStatus): ItemFields {
    return { name: item.name, needed: item.quantity_needed, description: item.description };
  }

  protected async saveItem(item: ItemStatus, fields: ItemFields) {
    this.savingItem.set(true);
    this.editError.set(null);
    try {
      await this.hostLists.updateItem(item.id, fields);
      this.editingId.set(null);
      await this.refreshItems();
    } catch (error) {
      // Ex.: Needed abaixo do Claimed (proteção dos Claims): a mensagem fica no formulário
      this.editError.set(apiErrorMessage(error));
    } finally {
      this.savingItem.set(false);
    }
  }

  // Imagem do Item: vale na hora, sem esperar o "Salvar" do formulário
  protected async setItemImage(item: ItemStatus, file: File) {
    await this.changeItemImage(() => this.hostLists.setItemImage(item.id, file), 'Não foi possível enviar a imagem.');
  }

  protected async removeItemImage(item: ItemStatus) {
    await this.changeItemImage(() => this.hostLists.removeItemImage(item.id));
  }

  private async changeItemImage(change: () => Promise<unknown>, fallback?: string) {
    this.itemImageBusy.set(true);
    try {
      await change();
      await this.refreshItems();
    } catch (error) {
      this.message.error(apiErrorMessage(error, fallback));
    } finally {
      this.itemImageBusy.set(false);
    }
  }

  protected confirmDeleteItem(item: ItemStatus) {
    this.modal.confirm({
      nzTitle: `Apagar “${item.name}”?`,
      nzOkText: 'Apagar',
      nzOkDanger: true,
      nzCancelText: 'Cancelar',
      nzOnOk: () => this.deleteItem(item),
    });
  }

  private async deleteItem(item: ItemStatus) {
    this.rowError.set(null);
    try {
      await this.hostLists.deleteItem(item.id);
      await this.refreshItems();
    } catch (error) {
      // Ex.: Item com Claims (proteção dos Claims)
      this.rowError.set({ itemId: item.id, message: apiErrorMessage(error) });
    }
  }

  // Reduction feita pelo Host (regra 24): qualquer chip, sem token, mesmo com a List Closed.
  // Reduz o Claim mais recente do chip (os Claims vêm do mais antigo para o mais novo).
  protected async reduceClaim(item: ItemStatus, group: ClaimGroup) {
    const target = group.claims.at(-1);
    if (!target || this.reducing()) return;
    this.rowError.set(null);
    this.reducing.set(true);
    try {
      await this.hostLists.reduceClaim(target.id);
    } catch (error) {
      // Ex.: o Guest desfez a escolha nesse meio-tempo (404)
      this.rowError.set({ itemId: item.id, message: apiErrorMessage(error) });
    }
    try {
      await this.refreshItems();
    } catch {
      // Falha passageira ao reler: a tela fica como está
    } finally {
      this.reducing.set(false);
    }
  }

  protected async move(item: ItemStatus, direction: -1 | 1) {
    this.rowError.set(null);
    this.busyItemId.set(item.id);
    try {
      await this.hostLists.moveItem(item.id, direction);
      await this.refreshItems();
    } catch (error) {
      this.rowError.set({ itemId: item.id, message: apiErrorMessage(error) });
    } finally {
      this.busyItemId.set(null);
    }
  }
}
