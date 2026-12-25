import { TestBed } from '@angular/core/testing';

import { KanjiSrsService } from './kanji-srs.service';

/**
 * The schedule is the one thing here a learner cannot get back, so what is
 * held is the order of things around the first read: nothing written before
 * it may cost what was stored, and nothing done before it may be undone by it.
 */
describe('KanjiSrsService', () => {
  const fresh = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(KanjiSrsService);
  };

  /** Open the app again, and see what it finds. */
  const reopened = async () => {
    const srs = fresh();
    await srs.load();
    return srs.cards().map(card => card.kanji).sort();
  };

  beforeEach(() => localStorage.clear());

  it('keeps a schedule from one visit to the next', async () => {
    const srs = fresh();
    await srs.load();
    srs.learn('水');

    await vi.waitFor(async () => expect(await reopened()).toEqual(['水']));
  });

  it('loses nothing to a review that gets in before the schedule is read', async () => {
    const first = fresh();
    await first.load();
    first.learn('水');
    await vi.waitFor(async () => expect(await reopened()).toEqual(['水']));

    // No load() first: the write must not go ahead of the read.
    const second = fresh();
    second.learn('火');
    await second.load();

    expect(second.cards().map(card => card.kanji).sort()).toEqual(['水', '火'].sort());
    await vi.waitFor(async () => expect(await reopened()).toEqual(['水', '火'].sort()));
  });

  it('starts empty from a stored value that is not a schedule', async () => {
    const srs = fresh();
    await srs.load();
    srs.learn('水');
    await vi.waitFor(async () => expect(await reopened()).toEqual(['水']));

    for (const key of Object.keys(localStorage)) {
      if (key.includes('kanji-srs')) {
        localStorage.setItem(key, JSON.stringify({ version: 1, cards: null }));
      }
    }
    expect(await reopened()).toEqual([]);
  });
});
