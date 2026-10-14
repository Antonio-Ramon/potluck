import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [App], providers: [provideRouter([])] }).compileComponents();
  });

  it('mostra a marca levando à página inicial e o link de privacidade no rodapé', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    const brand = page.querySelector<HTMLAnchorElement>('.brand');
    expect(brand?.textContent?.trim()).toBe('Potluck');
    expect(brand?.getAttribute('href')).toBe('/');
    expect(page.querySelector('.app-footer a')?.getAttribute('href')).toBe('/privacidade');
  });
});
