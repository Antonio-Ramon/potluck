import { TestBed } from '@angular/core/testing';
import type { ClaimGroup } from '../api-types';
import { ClaimChip } from './claim-chip';

const maria = (quantity: number): ClaimGroup => ({
  guest_name: 'maria',
  guest_name_key: 'maria',
  quantity,
  claims: [{ id: 'c1', quantity }],
});

describe('ClaimChip', () => {
  async function render(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(ClaimChip);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    return {
      fixture,
      chip: (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.chip')!,
    };
  }

  it('mostra a inicial em maiúscula e "Nome (qtd)", sem ação quando não pode reduzir', async () => {
    const { chip } = await render({ group: maria(2) });
    expect(chip.querySelector('.chip-avatar')?.textContent?.trim()).toBe('M');
    expect(chip.querySelector('.chip-label')?.textContent?.trim()).toBe('maria (2)');
    expect(chip.querySelector('button')).toBeNull();
    expect(chip.classList).toContain('chip-default');
    // Sem a ação, o nome fica com o respiro à direita
    expect(chip.classList).not.toContain('chip-actionable');
  });

  it('"−1" com 2+ unidades, "Desfazer" com 1, com aria-label e o evento reduce', async () => {
    const { fixture, chip } = await render({ group: maria(2), reducible: 2 });
    let reduced = 0;
    fixture.componentInstance.reduce.subscribe(() => reduced++);
    const action = chip.querySelector('button')!;
    expect(chip.classList).toContain('chip-actionable');
    // Sem espaços em volta do texto, para o botão ter a largura do protótipo
    expect(action.textContent).toBe('−1');
    expect(action.getAttribute('aria-label')).toBe('Tirar 1 unidade de maria');
    action.click();
    expect(reduced).toBe(1);

    fixture.componentRef.setInput('reducible', 1);
    await fixture.whenStable();
    expect(action.textContent?.trim()).toBe('Desfazer');
    expect(action.getAttribute('aria-label')).toBe('Desfazer a escolha de maria');
  });

  it('tamanho, variante do Host e estados (próprio, ocupado, novo, desabilitado)', async () => {
    const { chip } = await render({
      group: maria(1),
      reducible: 1,
      size: 'small',
      variant: 'host',
      own: true,
      busy: true,
      fresh: true,
      disabled: true,
    });
    expect([...chip.classList]).toEqual(expect.arrayContaining(['chip-small', 'chip-host', 'chip-own', 'chip-busy', 'pl-pop']));
    const action = chip.querySelector('button')!;
    expect(action.disabled).toBe(true);
    // Ação com borda no editor; primária na tela do Guest
    expect(action.classList).not.toContain('ant-btn-primary');
  });
});
