import { TestBed } from '@angular/core/testing';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { environment } from '../../../environments/environment';
import { GLOBAL_ICONS } from '../../icons';
import { PrivacyPage } from './privacy-page';

describe('PrivacyPage', () => {
  async function render() {
    TestBed.configureTestingModule({ providers: [provideNzIcons(GLOBAL_ICONS)] });
    const fixture = TestBed.createComponent(PrivacyPage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('explica os dados guardados, quem vê o local e os nomes, e como excluir a conta', async () => {
    const text = (await render()).textContent ?? '';
    expect(text).toContain('conta Google');
    expect(text).toContain('inclusive o local');
    expect(text).toContain('nomes de quem escolheu cada item');
    expect(text).toContain('Excluir minha conta');
  });

  it('é um artigo em card, com os títulos das seções acompanhados de ícone', async () => {
    const page = await render();

    expect(page.querySelector('nz-card article h1')?.textContent).toBe('O que o Potluck guarda, quem vê e como apagar');
    const headings = [...page.querySelectorAll('article h2')];
    expect(headings.map((h) => h.textContent?.trim())).toEqual([
      'Que dados guardamos',
      'Quem vê o quê',
      'Como apagar seus dados',
      'Contato',
    ]);
    for (const heading of headings) expect(heading.querySelector('nz-icon svg')).not.toBeNull();
  });

  it('avisa num alerta que dá para trocar o link com "Gerar novo link"', async () => {
    const alert = (await render()).querySelector('nz-alert');
    expect(alert?.querySelector('.ant-alert-warning')).not.toBeNull();
    expect(alert?.textContent).toContain('Se o link vazar, quem criou a lista pode gerar um novo em “Gerar novo link”.');
    expect(alert?.textContent).toContain('O antigo para de funcionar na hora.');
  });

  it('com e-mail de contato configurado, mostra o link mailto', async () => {
    const link = (await render()).querySelector<HTMLAnchorElement>('.contact a');
    expect(link?.getAttribute('href')).toBe(`mailto:${environment.contactEmail}`);
    expect(link?.textContent).toBe('antonio-ramon-dev@outlook.com');
  });

  it('sem e-mail de contato configurado, orienta a falar com quem criou a lista', async () => {
    const configured = environment.contactEmail;
    environment.contactEmail = '';
    try {
      expect((await render()).textContent).toContain('fale com quem criou a lista');
    } finally {
      environment.contactEmail = configured;
    }
  });
});
