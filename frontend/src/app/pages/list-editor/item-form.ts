import { Component, OnInit, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzInputModule } from 'ng-zorro-antd/input';
import { ItemFields } from '../../host/host-list.service';

// Formulário do Item (nome, Needed e descrição), para adicionar e para editar.
// Os erros do back-end, como a proteção dos Claims, aparecem aqui mesmo (`error`).
@Component({
  selector: 'app-item-form',
  imports: [FormsModule, NzAlertModule, NzButtonModule, NzInputModule],
  templateUrl: './item-form.html',
  styleUrl: './item-form.less',
})
export class ItemForm implements OnInit {
  // Valores iniciais na edição; ausente = Item novo
  readonly initial = input<ItemFields | null>(null);
  readonly submitLabel = input('Salvar');
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  // Mostra "Cancelar" (na edição)
  readonly cancelable = input(false);

  readonly save = output<ItemFields>();
  readonly cancelled = output<void>();

  protected name = '';
  protected needed: number | null = 1;
  protected description = '';

  ngOnInit() {
    const initial = this.initial();
    if (initial) {
      this.name = initial.name;
      this.needed = initial.needed;
      this.description = initial.description ?? '';
    }
  }

  protected valid(): boolean {
    const needed = this.needed;
    return this.name.trim().length > 0 && Number.isInteger(needed) && needed! >= 1 && needed! <= 999;
  }

  protected submit() {
    if (!this.valid()) return;
    this.save.emit({ name: this.name.trim(), needed: this.needed!, description: this.description.trim() || null });
  }

  // Limpa o formulário de Item novo depois de salvar
  reset() {
    this.name = '';
    this.needed = 1;
    this.description = '';
  }
}
