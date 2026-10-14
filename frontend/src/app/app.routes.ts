import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', title: 'Potluck', loadComponent: () => import('./pages/landing/landing-page').then((m) => m.LandingPage) },
  {
    path: 'privacidade',
    title: 'Privacidade · Potluck',
    loadComponent: () => import('./pages/privacy/privacy-page').then((m) => m.PrivacyPage),
  },
  { path: '**', redirectTo: '' },
];
