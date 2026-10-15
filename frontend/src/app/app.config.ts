import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withFetch } from '@angular/common/http';
import localePt from '@angular/common/locales/pt';
import { ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideNzConfig } from 'ng-zorro-antd/core/config';
import { provideNzI18n, pt_BR } from 'ng-zorro-antd/i18n';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { routes } from './app.routes';
import { GLOBAL_ICONS } from './icons';

// Datas e números no formato brasileiro (pipes do Angular)
registerLocaleData(localePt);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withFetch()),
    { provide: LOCALE_ID, useValue: 'pt-BR' },
    // Textos internos do NG-ZORRO (paginação, upload, confirmações) em português
    provideNzI18n(pt_BR),
    // Toasts (NzMessage) somem em 2,2 s e ficam 12 px abaixo do cabeçalho de 56 px, como no protótipo
    // (60 px do topo + os 8 px de padding do aviso)
    provideNzConfig({ message: { nzDuration: 2200, nzTop: 60 } }),
    // Ícones estáticos, sem baixar nada em tempo de execução: os da moldura aqui, os de cada tela no componente dela
    provideNzIcons(GLOBAL_ICONS),
  ],
};
