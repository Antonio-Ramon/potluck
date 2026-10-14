import { TestBed } from '@angular/core/testing';
import { PrivacyPage } from './privacy-page';

describe('PrivacyPage', () => {
  async function render() {
    const fixture = TestBed.createComponent(PrivacyPage);
    await fixture.whenStable();
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('explica os dados guardados, quem vê o local e os nomes, e como excluir a conta', async () => {
    const text = await render();
    expect(text).toContain('conta Google');
    expect(text).toContain('inclusive o local');
    expect(text).toContain('nomes de quem escolheu cada item');
    expect(text).toContain('Excluir minha conta');
  });

  it('sem e-mail de contato configurado, orienta a falar com quem criou a lista', async () => {
    expect(await render()).toContain('fale com quem criou a lista');
  });
});
