import { TestBed } from '@angular/core/testing';
import { LandingPage } from './landing-page';

describe('LandingPage', () => {
  it('mostra a frase e o botão "Criar minha lista" levando ao login', async () => {
    const fixture = TestBed.createComponent(LandingPage);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.textContent).toContain('Monte a lista do seu chá de casa nova e compartilhe com os convidados');
    const button = page.querySelector<HTMLAnchorElement>('a[nz-button]');
    expect(button?.textContent?.trim()).toBe('Criar minha lista');
    expect(button?.getAttribute('href')).toBe('/auth/google');
  });
});
