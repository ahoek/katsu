import { TestBed } from '@angular/core/testing';

import { KanjiSrsService } from '../kanji-srs.service';
import { KanjiSyncService } from './kanji-sync.service';
import { decodeSchedule, encodeSchedule } from './schedule-code';

/**
 * The sync a review session waits for on its way in. It has to be short: this
 * is the one place a network round trip stands between a learner and the pad,
 * and it used to be an unthrottled request with an eight-second deadline.
 */
describe('the sync before a session', () => {
  let sync: KanjiSyncService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    sync = TestBed.inject(KanjiSyncService);
  });

  it('costs nothing when there is no device to sync with', async () => {
    const started = Date.now();
    await sync.syncBeforeSession();

    expect(Date.now() - started).toBeLessThan(100);
  });

  it('gives up on a sync that does not answer, rather than holding the session', async () => {
    // A paired device whose request never resolves: the screen must carry on.
    (sync as unknown as { code: () => string }).code = () => 'PAIRED';
    (sync as unknown as { available: boolean }).available = true;
    (sync as unknown as { syncNow: () => Promise<never> }).syncNow = () => new Promise(() => undefined);

    const started = Date.now();
    await sync.syncBeforeSession();
    const waited = Date.now() - started;

    expect(waited).toBeGreaterThanOrEqual(500);
    expect(waited).toBeLessThan(2000);
  });
});

/**
 * A sync against a stand-in for the service: one string per code, as the
 * Worker keeps it. Every screen syncs on the way in, so what a sync costs when
 * there is nothing to say matters more than what it costs when there is.
 */
describe('a sync with the service', () => {
  const CODE = 'CGGYP-ATKPZ-4M2F9-9Y4AX';

  let sync: KanjiSyncService;
  let srs: KanjiSrsService;
  let kept: string | undefined;
  let writes: number;

  beforeEach(() => {
    localStorage.clear();
    kept = undefined;
    writes = 0;
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        writes += 1;
        kept = init.body as string;
        return new Response('Saved');
      }
      return kept === undefined ? new Response('No schedule yet', { status: 404 }) : new Response(kept);
    });
    TestBed.configureTestingModule({});
    sync = TestBed.inject(KanjiSyncService);
    srs = TestBed.inject(KanjiSrsService);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('writes only when this device has something the other side lacks', async () => {
    srs.learn('水');
    await sync.useCode(CODE);
    expect(writes).toBe(1);

    await sync.syncNow();
    await sync.syncNow();
    expect(writes).toBe(1);

    srs.learn('火');
    await sync.syncNow();
    expect(writes).toBe(2);
  });

  it('still reads what an earlier version wrote, and is read by it', async () => {
    // The wire format is untouched: a schedule packed by the codec alone is
    // what the service holds either way.
    const other = [{ kanji: '木', stage: 3, due: 0, reviews: 4, lapses: 0, learnedAt: 0, updatedAt: 0 }];
    kept = await encodeSchedule(other);

    const outcome = await sync.useCode(CODE);

    expect(outcome.added).toEqual(['木']);
    expect((await decodeSchedule(kept as string)).map(card => card.kanji)).toEqual(['木']);
  });

  it('says what went wrong in a way that can be translated', async () => {
    await expect(sync.useCode('nonsense')).rejects.toMatchObject({ fault: 'not-a-code' });

    kept = 'not a schedule at all';
    await expect(sync.useCode(CODE)).rejects.toMatchObject({ fault: 'not-a-schedule' });
  });
});
