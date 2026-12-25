import { Injectable } from '@angular/core';

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
  }
}

const GTM_ID = 'GTM-5L96Z7Z';

/**
 * A page's address as analytics may have it: the path, and nothing after it.
 *
 * The query and the fragment are where an address carries what belongs to one
 * visitor rather than to the page - the sync screen is handed its code in the
 * fragment - and none of that is a page name.
 */
export function pageNameOf(url: string): string {
  return url.split(/[?#]/)[0];
}

/**
 * Minimal Google Tag Manager wrapper
 *
 * The GTM script is injected lazily on the first tracked event - and not while
 * the address bar still holds a fragment. The script reads the address for
 * itself, so it is kept out until the page that was handed the fragment has
 * taken it off again; what is tracked meanwhile waits in the data layer, which
 * is what the data layer is for.
 */
@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private initialized = false;

  trackView(pageUrl: string, screenName: string) {
    this.pushTag({
      event: 'page',
      pageName: pageNameOf(pageUrl),
      screenName,
    });
  }

  trackEvent(category: string, action: string, label?: string, value?: number) {
    this.pushTag({
      event: 'event',
      data: {
        eventCategory: category,
        eventLabel: label,
        eventAction: action,
        eventValue: value,
      },
    });
  }

  private pushTag(tag: Record<string, unknown>) {
    this.init();
    window.dataLayer = window.dataLayer ?? [];
    window.dataLayer.push(tag);
  }

  private init() {
    if (this.initialized || location.hash.length > 1) {
      return;
    }
    this.initialized = true;

    window.dataLayer = window.dataLayer ?? [];
    window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
    document.head.appendChild(script);
  }
}
