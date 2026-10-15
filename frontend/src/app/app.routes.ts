import { Routes } from '@angular/router';
import { provideNzNativeDateAdapter } from 'ng-zorro-antd/core/time';
import { loadStylesheet } from './lazy-styles';
import { hostGuard, landingGuard } from './session/guards';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Potluck',
    canActivate: [landingGuard],
    loadComponent: () => import('./pages/landing/landing-page').then((m) => m.LandingPage),
  },
  {
    path: 'minhas-listas',
    title: 'Minhas listas · Potluck',
    canActivate: [hostGuard],
    loadComponent: () => import('./pages/my-lists/my-lists-page').then((m) => m.MyListsPage),
  },
  {
    path: 'minhas-listas/:id',
    title: 'Editar lista · Potluck',
    canActivate: [hostGuard],
    // Datas do DatePicker com Date e Intl nativos, em português, semana começando no domingo
    providers: [provideNzNativeDateAdapter({ locale: 'pt-BR', firstDayOfWeek: 0 })],
    // O CSS dos componentes que só o editor usa (drawer, date-picker, upload...) vem junto, fora do bundle inicial
    loadComponent: () =>
      Promise.all([
        import('./pages/list-editor/list-editor-page').then((m) => m.ListEditorPage),
        loadStylesheet('editor-styles.css'),
      ]).then(([page]) => page),
  },
  {
    path: 'l/:shareCode',
    title: 'Lista · Potluck',
    loadComponent: () => import('./pages/guest-list/guest-list-page').then((m) => m.GuestListPage),
  },
  {
    path: 'privacidade',
    title: 'Privacidade · Potluck',
    loadComponent: () => import('./pages/privacy/privacy-page').then((m) => m.PrivacyPage),
  },
  { path: '**', redirectTo: '' },
];
