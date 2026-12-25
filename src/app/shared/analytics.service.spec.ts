import { TestBed } from '@angular/core/testing';

import { AnalyticsService, pageNameOf } from './analytics.service';

describe('what analytics is told about a page', () => {
  afterEach(() => {
    history.replaceState(null, '', '/');
    delete window.dataLayer;
    document.head.querySelectorAll('script[src*="googletagmanager"]').forEach(script => script.remove());
  });

  it('is the path and nothing after it', () => {
    expect(pageNameOf('/kanji/sync/#code=CGGYP-ATKPZ-4M2F9-9Y4AX')).toBe('/kanji/sync/');
    expect(pageNameOf('/kanji/sync/?from=qr#code=CGGYP')).toBe('/kanji/sync/');
    expect(pageNameOf('/about/')).toBe('/about/');
  });

  it('never carries a fragment into the data layer', () => {
    const analytics = TestBed.inject(AnalyticsService);
    analytics.trackView('/kanji/sync/#code=CGGYP-ATKPZ-4M2F9-9Y4AX', 'Sync');

    expect(JSON.stringify(window.dataLayer)).not.toContain('CGGYP');
  });

  it('keeps the tag manager out while the address holds a fragment', () => {
    const loaded = () => document.head.querySelector('script[src*="googletagmanager"]') !== null;
    const analytics = TestBed.inject(AnalyticsService);

    history.replaceState(null, '', '/kanji/sync/#code=CGGYP-ATKPZ-4M2F9-9Y4AX');
    analytics.trackView('/kanji/sync/', 'Sync');
    expect(loaded()).toBe(false);
    // What was tracked meanwhile is waiting, not lost.
    expect(window.dataLayer).toHaveLength(1);

    history.replaceState(null, '', '/kanji/sync/');
    analytics.trackView('/kanji/', 'Kanji');
    expect(loaded()).toBe(true);
  });
});
