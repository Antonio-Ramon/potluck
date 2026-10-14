import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzInputModule } from 'ng-zorro-antd/input';

// Formulário inline do "Vou levar": quantidade de 1 até o Remaining.
// O nome vem do aparelho; os erros do back-end aparecem aqui mesmo (`error`).
@Component({
  selector: 'app-claim-form',
  imports: [FormsModule, NzAlertModule, NzButtonModule, NzInputModule],
  template: `
    <form class="claim-form" (ngSubmit)="submit()">
      <label>
        Quantas unidades você vai levar?
        <input
          nz-input
          name="quantity"
          type="number"
          min="1"
          step="1"
          [max]="remaining()"
          [(ngModel)]="quantity"
        />
      </label>
      @if (error(); as error) {
        <nz-alert nzType="error" nzShowIcon [nzMessage]="error" />
      }
      <div class="actions">
        <button nz-button type="button" (click)="cancelled.emit()">Cancelar</button>
        <button nz-button nzType="primary" type="submit" [disabled]="!valid()" [nzLoading]="busy()">Confirmar</button>
      </div>
    </form>
  `,
  styles: `
    .claim-form {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    input {
      max-width: 120px;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  `,
})
export class ClaimForm {
  readonly remaining = input.required<number>();
  readonly busy = input(false);
  readonly error = input<string | null>(null);

  readonly confirmed = output<number>();
  readonly cancelled = output<void>();

  protected quantity: number | null = 1;

  protected valid(): boolean {
    const quantity = this.quantity;
    return Number.isInteger(quantity) && quantity! >= 1 && quantity! <= this.remaining();
  }

  protected submit() {
    if (this.valid() && !this.busy()) this.confirmed.emit(this.quantity!);
  }
}
