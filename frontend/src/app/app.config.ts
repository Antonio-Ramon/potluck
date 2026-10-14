import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withFetch } from '@angular/common/http';
import localePt from '@angular/common/locales/pt';
import { ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideNzI18n, pt_BR } from 'ng-zorro-antd/i18n';
import { routes } from './app.routes';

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
  ],
};
