import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  WritableSignal,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  ArrowDownOutline,
  ArrowLeftOutline,
  ArrowUpOutline,
  CalendarOutline,
  CheckOutline,
  CloseOutline,
  CopyOutline,
  DeleteOutline,
  EditOutline,
  EnvironmentOutline,
  EyeOutline,
  InboxOutline,
  LockOutline,
  MessageOutline,
  MinusOutline,
  PictureOutline,
  PlusOutline,
  ShareAltOutline,
  TeamOutline,
  UnlockOutline,
  UpOutline,
} from '@ant-design/icons-angular/icons';
import { NzAffixModule } from 'ng-zorro-antd/affix';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzCollapseModule } from 'ng-zorro-antd/collapse';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzGridModule } from 'ng-zorro-antd/grid';
import { NzIconModule, provideNzIconsPatch } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzListModule } from 'ng-zorro-antd/list';
import { NzMessageService } from 'ng-zorro-antd/message';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzResultModule } from 'ng-zorro-antd/result';
import type { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../api-error';
import type { ClaimGroup, ItemStatus, PublicList } from '../../api-types';
import { HostList, HostListService, ItemFields, hostOrder } from '../../host/host-list.service';
import { ImageCropService } from '../../images/image-crop';
import { shareLink } from '../../share-link';

const COVER_ASPECT_RATIO = 16 / 9;
const ITEM_IMAGE_ASPECT_RATIO = 1;
import { WIDE_SCREEN, mediaQuery } from '../../media-query';
import { changedItems, grownChips, splitChipKey } from '../../realtime/list-changes';
import { ListStreamService } from '../../realtime/list-stream.service';
import { EditorItem } from './editor-item';
import { EditorSidebar } from './editor-sidebar';
import { EditorSkeleton } from './editor-skeleton';
import { ItemForm } from './item-form';
import { ListHeader } from './list-header';

// Limite de Items por List (briefing, seção 6: MAX_ITEMS_PER_LIST)
export const MAX_ITEMS = 100;

// Duração das microanimações (documentação, seção 4): realce ao vivo e chip novo
const FLASH_MS = 1600;
const POP_MS = 400;

// Drawer do Item: adicionar ou editar um Item. `session` muda a cada abertura, para o formulário começar do zero
type ItemDrawer = ({ mode: 'add' } | { mode: 'edit'; itemId: string }) & { session: number };

// Editor da List (/minhas-listas/:id): cabeçalho com capa e dados, Items, zona de perigo e a lateral com
// resumo e compartilhamento (Share link, QR Code, Closed). O tempo real chega pelo stream do Share link,
// que também acende o indicador "ao vivo" do cabeçalho (LiveStatus).
@Component({
  selector: 'app-list-editor-page',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    NzAffixModule,
    NzButtonModule,
    NzCardModule,
    NzCollapseModule,
    NzDatePickerModule,
    NzDrawerModule,
    NzEmptyModule,
    NzFormModule,
    NzGridModule,
    NzIconModule,
    NzInputModule,
    NzListModule,
    NzModalModule,
    NzResultModule,
    EditorItem,
    EditorSidebar,
    EditorSkeleton,
    ItemForm,
    ListHeader,
  ],
  providers: [
    ImageCropService,
    provideNzIconsPatch([
      ArrowLeftOutline,
      CalendarOutline,
      EnvironmentOutline,
      MessageOutline,
      EditOutline,
      PictureOutline,
      DeleteOutline,
      PlusOutline,
      MinusOutline,
      ArrowUpOutline,
      ArrowDownOutline,
      LockOutline,
      UnlockOutline,
      ShareAltOutline,
      CopyOutline,
      CheckOutline,
      EyeOutline,
      TeamOutline,
      CloseOutline,
      UpOutline,
      InboxOutline,
    ]),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './list-editor-page.html',
  styleUrl: './list-editor-page.less',
})
export class ListEditorPage {
  private readonly hostLists = inject(HostListService);
  private readonly cropper = inject(ImageCropService);
  private readonly message = inject(NzMessageService);
  private readonly router = inject(Router);
  private readonly stream = inject(ListStreamService);
  private readonly listId = inject(ActivatedRoute).snapshot.paramMap.get('id')!;

  // ≥ lg: duas colunas, lateral fixa (Affix) e drawers à direita; abaixo, uma coluna e formulários em tela cheia
  protected readonly wide = mediaQuery(WIDE_SCREEN);
  protected readonly maxItems = MAX_ITEMS;

  protected readonly list = signal<HostList | null>(null);
  // Na ordem do Host; null = carregando
  protected readonly items = signal<ItemStatus[] | null>(null);
  // `not-found` = List apagada, de outro Host ou endereço errado (não adianta tentar de novo)
  protected readonly loadError = signal<'not-found' | 'error' | null>(null);

  // --- Dados da List (drawer "Editar dados")
  protected readonly detailsOpen = signal(false);
  protected readonly title = signal('');
  protected readonly eventAt = signal<Date | null>(null);
  protected readonly location = signal('');
  protected readonly listMessage = signal('');
  protected readonly savingDetails = signal(false);

  // --- Items: um drawer de adicionar/editar por vez
  private readonly itemForm = viewChild(ItemForm);
  protected readonly itemDrawerOpen = signal(false);
  // O último aberto: continua na tela enquanto o drawer fecha
  protected readonly itemDrawer = signal<ItemDrawer>({ mode: 'add', session: 0 });
  protected readonly itemTitle = computed(() => (this.itemDrawer().mode === 'edit' ? 'Editar item' : 'Adicionar item'));
  protected readonly itemFormValid = computed(() => this.itemForm()?.valid() ?? false);
  protected readonly savingItem = signal(false);
  // Erro do back-end no formulário (ex.: proteção dos Claims), sem fechar o drawer
  protected readonly itemError = signal<string | null>(null);
  // Item em edição (some se for apagado em outro lugar)
  protected readonly editingItem = computed(() => {
    const drawer = this.itemDrawer();
    if (drawer.mode !== 'edit') return null;
    return this.items()?.find((item) => item.id === drawer.itemId) ?? null;
  });
  // Imagem escolhida para um Item novo: sobe depois que o Item é criado
  protected readonly pendingImage = signal<File | null>(null);
  protected readonly pendingImageUrl = signal<string | null>(null);
  // Imagem do Item em edição: vale na hora, fora do "Salvar"
  protected readonly itemImageBusy = signal(false);

  // Erro de apagar, mover ou reduzir, mostrado no próprio Item
  protected readonly rowError = signal<{ itemId: string; message: string } | null>(null);
  // ↑/↓: a ordem é global, então as ações de todos os Items esperam a resposta
  protected readonly moving = signal(false);
  // "−1"/"Desfazer" do Host: uma Reduction por vez (o chip dela fica meio apagado)
  protected readonly reducingChip = signal<{ itemId: string; key: string } | null>(null);

  // --- Lateral no celular: recolhida por padrão; o resumo aparece no cabeçalho dela
  protected readonly asideOpen = signal(false);
  protected readonly completeCount = computed(() => this.items()?.filter((item) => item.quantity_remaining === 0).length ?? 0);

  // --- Capa, Closed e apagar a List
  protected readonly coverBusy = signal(false);
  protected readonly toggling = signal(false);
  protected readonly deletingList = signal(false);
  protected readonly confirmTitle = signal('');
  protected readonly removingList = signal(false);
  protected readonly titleConfirmed = computed(() => this.confirmTitle().trim() === this.list()?.title);

  // --- Tempo real: realces de mudanças feitas por outros (pl-flash no Item, pl-pop no chip)
  protected readonly flashing = signal<ReadonlySet<string>>(new Set());
  private readonly popping = signal<ReadonlySet<string>>(new Set());
  protected readonly freshByItem = computed(() => {
    const byItem = new Map<string, Set<string>>();
    for (const key of this.popping()) {
      const [itemId, chip] = splitChipKey(key);
      byItem.set(itemId, (byItem.get(itemId) ?? new Set()).add(chip));
    }
    return byItem;
  });
  protected readonly noChips: ReadonlySet<string> = new Set();
  private readonly flashTokens = new Map<string, number>();
  private readonly popTokens = new Map<string, number>();
  // Item de uma ação deste aparelho em andamento (ou `new` ao adicionar): a mudança dele não pisca
  private actingItemId: string | null = null;
  private watching: { shareCode: string; subscription: Subscription } | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.watching?.subscription.unsubscribe();
      this.setPendingImage(null);
    });
    // Item em edição apagado em outro lugar: o drawer fecha
    effect(() => {
      if (this.itemDrawerOpen() && this.itemDrawer().mode === 'edit' && this.items() && !this.editingItem()) {
        this.itemDrawerOpen.set(false);
      }
    });
    void this.load();
  }

  protected async load() {
    this.loadError.set(null);
    this.list.set(null);
    this.items.set(null);
    try {
      const list = await this.hostLists.getList(this.listId);
      this.showList(list);
      await this.refreshItems();
      this.watch(list.shareCode);
    } catch (error) {
      this.loadError.set(isNotFound(error) ? 'not-found' : 'error');
    }
  }

  // `previous` = a List mostrada antes de uma mudança que chegou pelo stream: um campo que o Host
  // está editando no drawer (rascunho diferente do valor anterior) não é sobrescrito.
  private showList(list: HostList, previous?: HostList) {
    this.list.set(list);
    const keep = <T>(draft: T, before: T, same: (a: T, b: T) => boolean = Object.is) =>
      previous !== undefined && !same(draft, before);
    if (!keep(this.title(), previous?.title ?? '')) this.title.set(list.title);
    if (!keep(this.eventAt(), toDate(previous?.eventAt ?? null), sameDate)) this.eventAt.set(toDate(list.eventAt));
    if (!keep(this.location(), previous?.location ?? '')) this.location.set(list.location ?? '');
    if (!keep(this.listMessage(), previous?.message ?? '')) this.listMessage.set(list.message ?? '');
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
    this.showItems(hostOrder(state.items), true);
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
      this.loadError.set(isNotFound(error) ? 'not-found' : 'error');
    }
  }

  private async refreshItems() {
    const list = this.list();
    if (list) this.showItems(await this.hostLists.items(list.shareCode), false);
  }

  // `live` = veio pelo stream. Um estado igual ao da tela (o eco de uma ação deste aparelho) não realça
  // nada; o Item da ação em andamento também não pisca. Chips novos ou maiores entram com pl-pop.
  private showItems(items: ItemStatus[], live: boolean) {
    const previous = this.items();
    this.items.set(items);
    if (!previous) return;
    const before = { items: previous };
    const after = { items };
    if (live) {
      const known = new Set(previous.map((item) => item.id));
      const changed = changedItems(before, after).filter(
        (id) => id !== this.actingItemId && !(this.actingItemId === 'new' && !known.has(id)),
      );
      this.pulse(this.flashing, this.flashTokens, changed, FLASH_MS);
    }
    const grown = grownChips(before, after).filter((key) => splitChipKey(key)[0] !== this.actingItemId);
    this.pulse(this.popping, this.popTokens, grown, POP_MS);
  }

  // Liga a classe da microanimação nas chaves e desliga depois de `ms`, a não ser que tenham sido religadas
  private pulse(target: WritableSignal<ReadonlySet<string>>, tokens: Map<string, number>, keys: string[], ms: number) {
    if (!keys.length) return;
    target.update((current) => new Set([...current, ...keys]));
    for (const key of keys) {
      const token = (tokens.get(key) ?? 0) + 1;
      tokens.set(key, token);
      setTimeout(() => {
        if (tokens.get(key) !== token) return;
        tokens.delete(key);
        target.update((current) => new Set([...current].filter((k) => k !== key)));
      }, ms);
    }
  }

  // Relê os Items depois de uma ação deste aparelho; uma falha passageira mantém a tela como está
  private async refreshQuietly() {
    try {
      await this.refreshItems();
    } catch {
      // A próxima mudança (ou o stream) traz o estado certo
    }
  }

  // --- Dados da List

  // Abre o drawer com os valores atuais da List
  protected openDetails() {
    const list = this.list();
    if (!list) return;
    this.title.set(list.title);
    this.eventAt.set(toDate(list.eventAt));
    this.location.set(list.location ?? '');
    this.listMessage.set(list.message ?? '');
    this.detailsOpen.set(true);
  }

  protected closeDetails() {
    if (!this.savingDetails()) this.detailsOpen.set(false);
  }

  protected async saveDetails() {
    const title = this.title().trim();
    if (!title || this.savingDetails()) return;
    this.savingDetails.set(true);
    try {
      const list = await this.hostLists.updateList(this.listId, {
        title,
        eventAt: this.eventAt()?.toISOString() ?? null,
        location: this.location().trim() || null,
        message: this.listMessage().trim() || null,
      });
      this.showList(list);
      this.detailsOpen.set(false);
      this.message.success('Lista salva.');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.savingDetails.set(false);
    }
  }

  // --- Capa

  // A resposta traz a List inteira, mas só a capa muda: os campos em edição ficam como estão
  protected async setCover(picked: File) {
    const file = await this.cropper.crop(picked, { title: 'Recortar capa', aspectRatio: COVER_ASPECT_RATIO });
    if (!file) return;
    this.coverBusy.set(true);
    try {
      const updated = await this.hostLists.setCover(this.listId, file);
      this.list.update((list) => list && { ...list, coverUrl: updated.coverUrl });
      this.message.success('Capa enviada.');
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
      this.message.success('Capa removida.');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.coverBusy.set(false);
    }
  }

  // --- Share link

  protected async copyLink() {
    try {
      await navigator.clipboard.writeText(shareLink(this.list()!.shareCode));
      this.message.success('Link copiado.');
    } catch {
      this.message.error('Não foi possível copiar. Selecione o link e copie à mão.');
    }
  }

  protected linkCopied() {
    this.message.success('Link copiado.');
  }

  // OK do Popconfirm "Gerar novo link": fica em loading até responder; com erro, o Popconfirm continua aberto
  protected readonly newLink = async (): Promise<boolean> => {
    try {
      const list = await this.hostLists.newShareLink(this.listId);
      this.list.set(list);
      this.watch(list.shareCode);
      this.message.success('Novo link gerado. O antigo parou de funcionar.');
      return true;
    } catch (error) {
      this.message.error(apiErrorMessage(error));
      return false;
    }
  };

  // --- Closed: switch do rodapé da lateral e botão da aba Resumo, sem confirmação (dá para reabrir)

  protected async toggleClosed() {
    const list = this.list();
    if (!list || this.toggling()) return;
    const closed = !list.closed;
    this.toggling.set(true);
    try {
      this.list.set(await this.hostLists.setClosed(this.listId, closed));
      this.message.success(closed ? 'Lista encerrada.' : 'Lista reaberta.');
    } catch (error) {
      this.message.error(apiErrorMessage(error));
    } finally {
      this.toggling.set(false);
    }
  }

  // --- Apagar a List

  protected openDeleteList() {
    this.confirmTitle.set('');
    this.deletingList.set(true);
  }

  protected closeDeleteList() {
    if (!this.removingList()) this.deletingList.set(false);
  }

  protected async deleteList() {
    if (!this.titleConfirmed() || this.removingList()) return;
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

  // --- Items: adicionar e editar

  protected openAdd() {
    this.itemError.set(null);
    this.setPendingImage(null);
    this.openItemDrawer({ mode: 'add' });
  }

  protected openEdit(item: ItemStatus) {
    this.itemError.set(null);
    this.rowError.set(null);
    this.openItemDrawer({ mode: 'edit', itemId: item.id });
  }

  private openItemDrawer(drawer: { mode: 'add' } | { mode: 'edit'; itemId: string }) {
    this.itemDrawer.set({ ...drawer, session: this.itemDrawer().session + 1 });
    this.itemDrawerOpen.set(true);
  }

  protected closeItemDrawer() {
    if (this.savingItem()) return;
    this.itemDrawerOpen.set(false);
    this.setPendingImage(null);
  }

  // Botão principal do rodapé do drawer
  protected submitItem() {
    this.itemForm()?.submit();
  }

  protected itemFields(item: ItemStatus): ItemFields {
    return { name: item.name, needed: item.quantity_needed, description: item.description };
  }

  protected async saveItem(fields: ItemFields) {
    const drawer = this.itemDrawer();
    if (!this.itemDrawerOpen() || this.savingItem()) return;
    this.savingItem.set(true);
    this.itemError.set(null);
    this.actingItemId = drawer.mode === 'edit' ? drawer.itemId : 'new';
    try {
      if (drawer.mode === 'edit') {
        await this.hostLists.updateItem(drawer.itemId, fields);
      } else {
        const created = await this.hostLists.createItem(this.listId, fields);
        const image = this.pendingImage();
        if (image) await this.uploadNewItemImage(created.id, image);
      }
      await this.refreshQuietly();
      this.itemDrawerOpen.set(false);
      this.setPendingImage(null);
      this.message.success(drawer.mode === 'edit' ? 'Item salvo.' : 'Item adicionado.');
    } catch (error) {
      // Ex.: Needed abaixo do Claimed (proteção dos Claims) ou o limite de Items: a mensagem fica no formulário
      this.itemError.set(apiErrorMessage(error));
    } finally {
      this.savingItem.set(false);
      this.actingItemId = null;
    }
  }

  // O Item já existe: uma falha na imagem não desfaz o Item, só avisa
  private async uploadNewItemImage(itemId: string, file: File) {
    try {
      await this.hostLists.setItemImage(itemId, file);
    } catch (error) {
      this.message.error(apiErrorMessage(error, 'Não foi possível enviar a imagem.'));
    }
  }

  // Imagem: no Item novo fica guardada até "Adicionar"; no Item em edição, vale na hora
  protected async pickItemImage(picked: File) {
    const file = await this.cropper.crop(picked, { title: 'Recortar imagem do item', aspectRatio: ITEM_IMAGE_ASPECT_RATIO });
    if (!file) return;
    const item = this.editingItem();
    if (!item) {
      this.setPendingImage(file);
      return;
    }
    await this.changeItemImage(item, () => this.hostLists.setItemImage(item.id, file), 'Imagem enviada.', 'Não foi possível enviar a imagem.');
  }

  protected async removeItemImage() {
    const item = this.editingItem();
    if (!item) {
      this.setPendingImage(null);
      return;
    }
    await this.changeItemImage(item, () => this.hostLists.removeItemImage(item.id), 'Imagem removida.');
  }

  private async changeItemImage(item: ItemStatus, change: () => Promise<unknown>, done: string, fallback?: string) {
    this.itemImageBusy.set(true);
    this.actingItemId = item.id;
    try {
      await change();
      await this.refreshQuietly();
      this.message.success(done);
    } catch (error) {
      this.message.error(apiErrorMessage(error, fallback));
    } finally {
      this.itemImageBusy.set(false);
      this.actingItemId = null;
    }
  }

  private setPendingImage(file: File | null) {
    const url = this.pendingImageUrl();
    if (url) URL.revokeObjectURL(url);
    this.pendingImage.set(file);
    this.pendingImageUrl.set(file ? previewUrl(file) : null);
  }

  // --- Items: apagar, mover e reduzir

  // OK do Popconfirm: fica em loading até responder. Uma recusa (Item com Claims) aparece no próprio Item.
  protected readonly deleteItem = async (item: ItemStatus): Promise<boolean> => {
    this.rowError.set(null);
    this.actingItemId = item.id;
    try {
      await this.hostLists.deleteItem(item.id);
      await this.refreshQuietly();
      this.message.success('Item apagado.');
    } catch (error) {
      this.rowError.set({ itemId: item.id, message: apiErrorMessage(error) });
    } finally {
      this.actingItemId = null;
    }
    return true;
  };

  protected async move(item: ItemStatus, direction: -1 | 1) {
    if (this.moving()) return;
    this.rowError.set(null);
    this.moving.set(true);
    this.actingItemId = item.id;
    try {
      await this.hostLists.moveItem(item.id, direction);
      await this.refreshItems();
    } catch (error) {
      this.rowError.set({ itemId: item.id, message: apiErrorMessage(error) });
    } finally {
      this.moving.set(false);
      this.actingItemId = null;
    }
  }

  // Reduction feita pelo Host (regra 24): qualquer chip, sem token, mesmo com a List Closed.
  // Reduz o Claim mais recente do chip (os Claims vêm do mais antigo para o mais novo).
  protected async reduceClaim(item: ItemStatus, group: ClaimGroup) {
    const target = group.claims.at(-1);
    if (!target || this.reducingChip()) return;
    this.rowError.set(null);
    this.reducingChip.set({ itemId: item.id, key: group.guest_name_key });
    this.actingItemId = item.id;
    try {
      await this.hostLists.reduceClaim(target.id);
      this.message.success('Escolha desfeita.');
    } catch (error) {
      // Ex.: o Guest desfez a escolha nesse meio-tempo (404)
      this.rowError.set({ itemId: item.id, message: apiErrorMessage(error) });
    }
    await this.refreshQuietly();
    this.reducingChip.set(null);
    this.actingItemId = null;
  }

  protected busyChip(item: ItemStatus): string | null {
    const chip = this.reducingChip();
    return chip?.itemId === item.id ? chip.key : null;
  }

}

function isNotFound(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 404;
}

// Prévia local da imagem escolhida; sem suporte (ex.: jsdom), fica sem prévia
function previewUrl(file: File): string | null {
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

function toDate(iso: string | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sameDate(a: Date | null, b: Date | null): boolean {
  return (a?.getTime() ?? null) === (b?.getTime() ?? null);
}
