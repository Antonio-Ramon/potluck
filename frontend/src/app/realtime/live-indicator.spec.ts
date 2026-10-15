import { TestBed } from '@angular/core/testing';
import { LiveIndicator } from './live-indicator';
import { LiveState } from './live-status';

describe('LiveIndicator', () => {
  async function render(state: LiveState) {
    const fixture = TestBed.createComponent(LiveIndicator);
    fixture.componentRef.setInput('state', state);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('conectado: ponto verde pulsando e "ao vivo"', async () => {
    const page = await render('connected');
    expect(page.querySelector('.ant-badge-status-text')?.textContent?.trim()).toBe('ao vivo');
    expect(page.querySelector('.ant-badge-status-success')).not.toBeNull();
    expect(page.querySelector('.live-connected')).not.toBeNull();
  });

  it('caiu: ponto cinza, "reconectando…" e sem pulso', async () => {
    const page = await render('reconnecting');
    expect(page.querySelector('.ant-badge-status-text')?.textContent?.trim()).toBe('reconectando…');
    expect(page.querySelector('.ant-badge-status-default')).not.toBeNull();
    expect(page.querySelector('.live-connected')).toBeNull();
  });
});
