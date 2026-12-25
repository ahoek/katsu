/**
 * Gives the tests the browser's storage back.
 *
 * Node has grown a `localStorage` of its own, and since Node 25 it is there
 * without being asked for - but with no file to keep it in, which is every
 * test run, it is `undefined`. It still wins over the one jsdom brings,
 * because the test environment leaves alone any global Node already has. So
 * the services that remember a choice found nothing to remember it in, and
 * the storage library behind the settings found no storage at all.
 *
 * The page under test is jsdom's, so its storage is the one that belongs here.
 */
const page = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;

if (page) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get: () => page[name],
    });
  }
}
