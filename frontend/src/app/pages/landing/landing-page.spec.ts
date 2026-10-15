import { TestBed } from '@angular/core/testing';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { GLOBAL_ICONS } from '../../icons';
import { LandingPage } from './landing-page';

describe('LandingPage', () => {
  async function render() {
    TestBed.configureTestingModule({ providers: [provideNzIcons(GLOBAL_ICONS)] });
    const fixture = TestBed.createComponent(LandingPage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('mostra o título, a frase e o botão "Criar minha lista" levando ao login', async () => {
    const page = await render();

    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Chá de casa nova sem confusão');
    expect(page.textContent).toContain('Monte a lista do seu chá de casa nova e compartilhe com os convidados');
    const button = page.querySelector<HTMLAnchorElement>('a[nz-button]');
    expect(button?.textContent?.trim()).toBe('Criar minha lista');
    expect(button?.getAttribute('href')).toBe('/auth/google');
    expect(page.textContent).toContain('Entre com a sua conta Google. Os convidados não precisam de cadastro.');
  });

  it('mostra a prévia de um item como o convidado vê, "ao vivo"', async () => {
    const page = await render();
    const preview = page.querySelector('[aria-label="Prévia de um item da lista"]')!;

    expect(preview.textContent).toContain('Jogo de copos');
    expect(preview.textContent).toContain('2 de 3 já escolhido(s)');
    expect(preview.textContent).toContain('falta 1');
    expect([...preview.querySelectorAll('.chip')].map((chip) => chip.textContent?.trim())).toEqual([
      'MMaria (2)',
      'JJoão (1)',
    ]);
    expect(preview.textContent).toContain('ao vivo');
    // A prévia é estática: o "Vou levar" não recebe foco
    expect(preview.querySelector('button')?.getAttribute('tabindex')).toBe('-1');
  });

  it('"Como funciona" tem os 3 passos em ordem, cada um com o seu ícone', async () => {
    const page = await render();
    const steps = [...page.querySelectorAll('.steps > li')];

    expect(steps.map((step) => step.querySelector('h3')?.textContent?.trim())).toEqual([
      'Monte a lista',
      'Mande o link',
      'Cada um marca o que vai levar',
    ]);
    expect(steps.map((step) => step.querySelector('nz-avatar')?.textContent?.trim())).toEqual(['1', '2', '3']);
    for (const step of steps) expect(step.querySelector('nz-icon svg')).not.toBeNull();
  });
});
