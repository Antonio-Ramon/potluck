import { ChangeDetectionStrategy, Component, OnInit, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzInputNumberModule } from 'ng-zorro-antd/input-number';
import { NzUploadFile, NzUploadModule } from 'ng-zorro-antd/upload';
import { ItemFields } from '../../host/host-list.service';

export const MIN_NEEDED = 1;
export const MAX_NEEDED = 999;

// Formulário do Item (nome, Needed, descrição e imagem), no drawer de adicionar e de editar.
// Os botões ficam no rodapé do drawer, que chama submit(). Os erros do back-end, como a proteção dos
// Claims, aparecem aqui mesmo (`error`), sob a quantidade. A imagem só é escolhida aqui: quem usa decide
// quando enviar (na hora, na edição; depois de criar, no Item novo).
@Component({
  selector: 'app-item-form',
  imports: [
    FormsModule,
    NzAlertModule,
    NzButtonModule,
    NzFormModule,
    NzIconModule,
    NzInputModule,
    NzInputNumberModule,
    NzUploadModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-form.html',
  styleUrl: './item-form.less',
})
export class ItemForm implements OnInit {
  // Valores iniciais na edição; ausente = Item novo
  readonly initial = input<ItemFields | null>(null);
  // Salvando: campos desativados e upload bloqueado
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  // Imagem atual (do Item, ou a prévia da escolhida para o Item novo)
  readonly imageUrl = input<string | null>(null);
  readonly imageBusy = input(false);

  readonly save = output<ItemFields>();
  // A quantidade mudou: quem usa limpa o erro de proteção, como no protótipo
  readonly neededChange = output<void>();
  readonly imagePicked = output<File>();
  readonly imageRemoved = output<void>();

  protected readonly name = signal('');
  protected readonly needed = signal<number | null>(1);
  protected readonly description = signal('');
  protected readonly minNeeded = MIN_NEEDED;
  protected readonly maxNeeded = MAX_NEEDED;

  readonly valid = computed(() => {
    const needed = this.needed();
    return (
      this.name().trim().length > 0 &&
      Number.isInteger(needed) &&
      needed! >= MIN_NEEDED &&
      needed! <= MAX_NEEDED
    );
  });

  ngOnInit() {
    const initial = this.initial();
    if (initial) {
      this.name.set(initial.name);
      this.needed.set(initial.needed);
      this.description.set(initial.description ?? '');
    }
  }

  submit() {
    if (!this.valid() || this.busy()) return;
    this.save.emit({
      name: this.name().trim(),
      needed: this.needed()!,
      description: this.description().trim() || null,
    });
  }

  protected setNeeded(value: number | null) {
    this.needed.set(value);
    this.neededChange.emit();
  }

  // Botões − e + de 40 px, presos entre 1 e 999
  protected step(delta: number) {
    const next = Math.min(MAX_NEEDED, Math.max(MIN_NEEDED, (this.needed() ?? 0) + delta));
    this.setNeeded(next);
  }

  // O nz-upload só entrega o arquivo: false impede o envio dele
  protected readonly choose = (file: NzUploadFile): boolean => {
    this.imagePicked.emit(file as unknown as File);
    return false;
  };
}
