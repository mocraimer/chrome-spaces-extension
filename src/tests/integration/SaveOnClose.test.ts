import { jest } from '@jest/globals';
import { getDb } from '@/shared/db/indexedDb';
import { OPEN_AT_SHUTDOWN_KEY, SETTINGS_KEY } from '@/shared/constants';
import type { Space } from '@/shared/types/Space';
import { installFakeBrowser } from '../mocks/fakeBrowser';

// The first test compiles the whole background script, which can pass Jest's 5 s limit.
jest.setTimeout(30000);

/** Runs the real background script and closes windows in it. */
describe('save spaces on window close', () => {
  let browser: ReturnType<typeof installFakeBrowser>;

  const send = <T = unknown>(message: unknown): Promise<T> =>
    new Promise(resolve => void browser.events.message.fire(message, {}, resolve));
  const closedSpaces = async () =>
    Object.values(
      (await send<{ closedSpaces: Record<string, Space> }>({ action: 'getAllSpaces' })).closedSpaces
    );
  const page = (n: number) => `https://spaces.example/${n}`;

  /** Chrome's removal event, or a sync that notices the missing window first. */
  const closeWith = {
    event: (id: number) => browser.events.windowRemoved.fire(id),
    sync: () => send({ type: 'SYNC_STATE' }),
  };
  async function open(urls: string[]) {
    const id = browser.openWindow(urls);
    await browser.events.windowCreated.fire(browser.windows.get(id));
    return id;
  }
  async function openAndClose(urls: string[], how: keyof typeof closeWith) {
    const id = await open(urls);
    browser.windows.delete(id);
    await closeWith[how](id);
  }

  beforeEach(async () => {
    const db = await getDb();
    await Promise.all(['spaces', 'closedSpaces', 'tabs', 'meta'].map(store => db.clear(store)));
    browser = installFakeBrowser();
    browser.local[SETTINGS_KEY] = { general: { saveOnClose: true } };
    browser.openWindow([]); // Keeps the browser open throughout.
    jest.isolateModules(() => {
      require('@/background/index');
    });
    let now = 1_700_000_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe.each(['event', 'sync'] as const)('when the close is noticed by %s', how => {
    it('keeps the 10 most recent unnamed windows and every named one', async () => {
      const named = await open([page(100)]);
      await send({ action: 'renameSpace', windowId: named, name: 'Keep me' });
      browser.windows.delete(named);
      await closeWith[how](named);
      expect(browser.local[OPEN_AT_SHUTDOWN_KEY]).toEqual([(await closedSpaces())[0].id]);

      for (let n = 1; n <= 11; n++) await openAndClose([page(n)], how);
      const kept = await closedSpaces();
      expect(kept.filter(s => s.named).map(s => s.name)).toEqual(['Keep me']);
      expect(
        kept
          .filter(s => !s.named)
          .map(s => s.urls[0])
          .sort()
      ).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(page).sort());
    });

    it('does not keep an unnamed window that has no web pages', async () => {
      await openAndClose([page(1)], how);
      for (let n = 0; n < 10; n++) await openAndClose([], how);
      expect((await closedSpaces()).map(s => s.urls)).toEqual([[page(1)]]);
    });

    it('drops unnamed windows when the setting is off', async () => {
      browser.local[SETTINGS_KEY] = { general: { saveOnClose: false } };
      await openAndClose([page(1)], how);
      expect(await closedSpaces()).toEqual([]);
    });
  });
});
