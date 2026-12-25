import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  {
    path: 'home',
    title: 'title.home',
    data: { description: 'description.home' },
    loadComponent: () => import('./home/home-page.component').then(m => m.HomePageComponent),
  },
  {
    path: 'preferences',
    title: 'title.preferences',
    loadComponent: () => import('./preferences/preferences-page.component').then(m => m.PreferencesPageComponent),
  },
  {
    path: 'about',
    title: 'title.about',
    data: { description: 'description.about' },
    loadComponent: () => import('./about/about-page.component').then(m => m.AboutPageComponent),
  },
  {
    path: 'information',
    title: 'title.information',
    data: { description: 'description.information' },
    loadComponent: () => import('./information/information-page.component').then(m => m.InformationPageComponent),
  },
  {
    path: 'review',
    title: 'title.review',
    loadComponent: () => import('./review/review-page.component').then(m => m.ReviewPageComponent),
  },
  {
    // A trainer feature, kept to itself in src/kanji. The shape every trainer
    // should take - see "One app, two trainers" in the README.
    path: 'kanji',
    loadChildren: () => import('../kanji/kanji.routes').then(m => m.kanjiRoutes),
  },
  {
    path: 'summary',
    title: 'title.summary',
    loadComponent: () => import('./summary/summary-page.component').then(m => m.SummaryPageComponent),
  },
  {
    // An address that is no page. GitHub Pages answers it with 404.html, which
    // boots the app on whatever was typed; without this the router throws and
    // leaves the screen empty, and home is a better answer than nothing.
    path: '**',
    redirectTo: 'home',
  },
];
