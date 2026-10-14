import { Routes } from '@angular/router';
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
    loadComponent: () => import('./pages/list-editor/list-editor-page').then((m) => m.ListEditorPage),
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
