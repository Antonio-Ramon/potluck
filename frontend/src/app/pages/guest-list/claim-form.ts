import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MinusOutline, PlusOutline } from '@ant-design/icons-angular/icons';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule, provideNzIconsPatch } from 'ng-zorro-antd/icon';
import { NzInputNumberModule } from 'ng-zorro-antd/input-number';

// Mesma mensagem do back-end quando o Remaining não basta (regra 14)
export function unavailableMessage(remaining: number): string {
  return `Quantidade indisponível. Restam apenas ${remaining} unidade(s).`;
}

// Formulário inline do "Vou levar": stepper de 1 até o Remaining.
// O nome vem do aparelho; os erros do back-end aparecem aqui mesmo (`error`), num alerta que recebe o foco.
// Se o Remaining cair abaixo da quantidade escolhida (outro Guest levou parte), o aviso aparece aqui também.
@Component({
  selector: 'app-claim-form',
  imports: [FormsModule, NzAlertModule, NzButtonModule, NzIconModule, NzInputNumberModule],
  providers: [provideNzIconsPatch([MinusOutline, PlusOutline])],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './claim-form.html',
  styleUrl: './claim-form.less',
})
export class ClaimForm {
  readonly remaining = input.required<number>();
  readonly busy = input(false);
  readonly error = input<string | null>(null);

  readonly confirmed = output<number>();
  readonly cancelled = output<void>();

  // O que está no campo. O nz-input-number só repassa ao ngModel valores dentro de nzMin/nzMax,
  // então o texto digitado vem do evento `input` para a validação valer também fora da faixa.
  protected readonly draft = signal('1');
  protected readonly quantity = computed(() => {
    const text = this.draft().trim();
    return /^\d+$/.test(text) ? Number(text) : null;
  });
  protected readonly valid = computed(() => {
    const quantity = this.quantity();
    return quantity !== null && quantity >= 1 && quantity <= this.remaining();
  });
  protected readonly hint = computed(() => (this.remaining() === 1 ? 'Só falta 1 unidade' : `De 1 até ${this.remaining()}`));
  // Erro do back-end ou quantidade acima do Remaining atual
  protected readonly message = computed(() => {
    const error = this.error();
    if (error) return error;
    const quantity = this.quantity();
    return quantity !== null && quantity > this.remaining() ? unavailableMessage(this.remaining()) : null;
  });

  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');

  constructor() {
    // Erro do back-end: foco no alerta, para o leitor de tela anunciar (documentação, seção 4)
    afterRenderEffect(() => {
      if (this.error()) this.alert()?.nativeElement.focus();
    });
  }

  protected setQuantity(value: number | null) {
    if (value !== null) this.draft.set(String(value));
  }

  protected typed(event: Event) {
    this.draft.set((event.target as HTMLInputElement).value);
  }

  protected step(delta: number) {
    const current = this.quantity() ?? 1;
    this.draft.set(String(Math.min(this.remaining(), Math.max(1, current + delta))));
  }

  protected submit() {
    if (this.valid() && !this.busy()) this.confirmed.emit(this.quantity()!);
  }
}
