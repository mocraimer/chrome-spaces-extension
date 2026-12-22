import { jest } from '@jest/globals';
import { IndexedDbStorageManager } from '@/background/services/storage/IndexedDbStorageManager';
import { getDb } from '@/shared/db/indexedDb';
import {
  RECOVERY_CHECK_DELAY,
  SESSION_RESTORE_RESYNC_DELAY,
  SETTINGS_KEY,
  STARTUP_DELAY,
} from '@/shared/constants';
import type { Space } from '@/shared/types/Space';
import { installFakeBrowser } from '../mocks/fakeBrowser';

// The first test compiles the whole background script, which can pass Jest's 5 s limit.
jest.setTimeout(30000);

// How long after a close, with windows still open, Chrome is known not to be quitting.
const CLOSE_BURST_GAP_MS = 1500;

/**
 * Auto-restore on browser start and on extension or browser updates. Each test
 * loads the real background script over an in-memory browser and only fires
 * browser events and messages at it.
 */
describe('auto-restore of spaces open at shutdown', () => {
  let browser: ReturnType<typeof installFakeBrowser>;
  let endBurst: (() => void) | undefined;

  const work = ['https://work.example/board', 'https://work.example/docs'];
  const mail = ['https://mail.example/inbox'];
  const notes = ['https://notes.example/today'];

  /** Chrome starts the service worker: the script loads with no memory of the last one. */
  function startWorker() {
    jest.isolateModules(() => {
      require('@/background/index');
    });
  }

  function send<T = unknown>(message: unknown): Promise<T> {
    return new Promise(resolve => void browser.events.message.fire(message, {}, resolve));
  }

  const state = () =>
    send<{ spaces: Record<string, Space>; closedSpaces: Record<string, Space> }>({
      action: 'getAllSpaces',
    });

  async function openNamed(urls: string[], name: string) {
    const windowId = browser.openWindow(urls);
    await send({ type: 'SYNC_STATE' });
    await send({ action: 'renameSpace', windowId, name });
    return windowId;
  }

  async function closeWindow(windowId: number) {
    browser.windows.delete(windowId);
    await browser.events.windowRemoved.fire(windowId);
  }

  /** The user carries on after closing a window, so the close was not Chrome quitting. */
  async function quietPeriod() {
    endBurst?.();
    endBurst = undefined;
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  function setAutoRestore(autoRestore: boolean) {
    browser.local[SETTINGS_KEY] = { general: { autoRestore } };
  }

  const reopened = () =>
    browser.created.mock.calls.map(([data]) => (data as chrome.windows.CreateData).url).sort();
  const names = (spaces: Record<string, Space>) =>
    Object.values(spaces)
      .map(s => s.name)
      .sort();

  beforeEach(async () => {
    const db = await getDb();
    await Promise.all(['spaces', 'closedSpaces', 'tabs', 'meta'].map(store => db.clear(store)));
    browser = installFakeBrowser();
    endBurst = undefined;
    // Skip the background's settle delays and hold back the burst timer until
    // a test says time passed; everything else keeps its real timing.
    const settleDelays = [STARTUP_DELAY, RECOVERY_CHECK_DELAY, SESSION_RESTORE_RESYNC_DELAY];
    const realSetTimeout = global.setTimeout;
    jest.spyOn(global, 'setTimeout').mockImplementation(((callback: () => void, ms = 0) => {
      if (ms === CLOSE_BURST_GAP_MS) {
        endBurst = callback;
        return undefined;
      }
      return realSetTimeout(callback, settleDelays.includes(ms) ? 0 : ms);
    }) as typeof setTimeout);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** Work, Mail and an unnamed window are open; the user closes Work, later Chrome quits. */
  async function closeWorkThenQuit() {
    startWorker();
    const workWindow = await openNamed(work, 'Work');
    const mailWindow = await openNamed(mail, 'Mail');
    const unnamedWindow = browser.openWindow(notes);
    await send({ type: 'SYNC_STATE' });
    await closeWindow(workWindow);
    await quietPeriod();
    await closeWindow(mailWindow);
    await closeWindow(unnamedWindow);
    browser.restartBrowser();
    startWorker();
  }

  it('reopens only the named space open at quit, not the one the user closed earlier', async () => {
    await closeWorkThenQuit();
    setAutoRestore(true);
    await browser.events.startup.fire();

    expect(reopened()).toEqual([mail]);
    const { spaces, closedSpaces } = await state();
    expect(names(spaces)).toEqual(['Mail']);
    expect(Object.values(closedSpaces)).toMatchObject([{ name: 'Work', urls: work }]);
  });

  it('reopens nothing on startup or an update with the setting off', async () => {
    await closeWorkThenQuit();
    browser.openWindow([]); // Chrome starts on a new tab
    await browser.events.startup.fire();
    await browser.events.installed.fire({ reason: 'update' });
    expect(reopened()).toEqual([]);

    // Turning the setting on later does not bring back spaces from that old session.
    setAutoRestore(true);
    browser.reloadExtension();
    startWorker();
    await browser.events.installed.fire({ reason: 'update' });
    expect(reopened()).toEqual([]);
    expect(names((await state()).closedSpaces)).toEqual(['Mail', 'Work']);
  });

  it('reopens spaces still recorded as open when no removal event arrived, once', async () => {
    startWorker();
    await openNamed(work, 'Work');
    await openNamed(mail, 'Mail');
    browser.restartBrowser();
    setAutoRestore(true);
    startWorker();
    // A Chrome update fires both events on the same start.
    await Promise.all([
      browser.events.startup.fire(),
      browser.events.installed.fire({ reason: 'chrome_update' }),
    ]);
    expect(reopened()).toEqual([mail, work]);
  });

  it('reopens every space when the worker is stopped partway through the final burst', async () => {
    startWorker();
    const workWindow = await openNamed(work, 'Work');
    await openNamed(mail, 'Mail');
    // Work's removal arrives, then Chrome stops the worker before Mail's does.
    await closeWindow(workWindow);
    browser.restartBrowser();
    setAutoRestore(true);
    startWorker();
    await browser.events.startup.fire();
    expect(reopened()).toEqual([mail, work]);
  });

  it('still reopens the spaces when the user closes a window while Chrome is starting', async () => {
    await closeWorkThenQuit();
    setAutoRestore(true);
    const startPage = await openNamed(notes, 'Start page');
    const starting = browser.events.startup.fire();
    await closeWindow(startPage);
    await starting;
    expect(reopened()).toEqual([mail]);
  });

  it('does not reopen an imported named space that was never open', async () => {
    startWorker();
    browser.openWindow(notes);
    const imported = {
      id: 'imported',
      permanentId: 'imported',
      name: 'Imported',
      named: true,
      urls: work,
      lastModified: 1,
      version: 1,
      createdAt: 1,
      lastUsed: 1,
      isActive: false,
    };
    expect(
      await send({
        action: 'importSpaces',
        data: {
          version: '1.0.0',
          timestamp: 1,
          metadata: { exportedBy: 'Chrome Spaces Extension' },
          spaces: { active: {}, closed: { imported } },
        },
      })
    ).toMatchObject({ success: true, imported: { closed: 1 } });

    browser.restartBrowser();
    setAutoRestore(true);
    browser.openWindow([]);
    startWorker();
    await browser.events.startup.fire();
    expect(reopened()).toEqual([]);
    expect(names((await state()).closedSpaces)).toEqual(['Imported']);
  });

  it('after reopening two spaces and the user closing one, an update reopens nothing', async () => {
    startWorker();
    await openNamed(work, 'Work');
    await openNamed(mail, 'Mail');
    browser.restartBrowser();
    setAutoRestore(true);
    startWorker();
    await browser.events.startup.fire();
    expect(reopened()).toEqual([mail, work]);

    const reopenedWork = Object.values((await state()).spaces).find(s => s.name === 'Work')!;
    await closeWindow(reopenedWork.windowId!);
    await quietPeriod();
    await browser.events.installed.fire({ reason: 'update' });
    browser.reloadExtension();
    startWorker();
    await browser.events.installed.fire({ reason: 'update' });

    expect(reopened()).toEqual([mail, work]);
    const { spaces, closedSpaces } = await state();
    expect(names(spaces)).toEqual(['Mail']);
    expect(names(closedSpaces)).toEqual(['Work']);
  });

  it('creates no second window for a space Chrome already restored', async () => {
    await closeWorkThenQuit();
    setAutoRestore(true);
    browser.openWindow(mail);
    await browser.events.startup.fire();
    expect(reopened()).toEqual([]);
    expect(browser.windows.size).toBe(1);
    expect(names((await state()).spaces)).toEqual(['Mail']);
  });

  it.each([true, false])(
    'gives a window Chrome restored and reported early back to its space (auto-restore %s)',
    async autoRestore => {
      await closeWorkThenQuit();
      setAutoRestore(autoRestore);
      const windowId = browser.openWindow(mail);
      await browser.events.windowCreated.fire(browser.windows.get(windowId));
      await browser.events.startup.fire();
      expect(browser.windows.size).toBe(1);
      const { spaces, closedSpaces } = await state();
      expect(names(spaces)).toEqual(['Mail']);
      expect(names(closedSpaces)).toEqual(['Work']);
    }
  );

  it("keeps a 1.0.1 profile's spaces through an update with no saved settings", async () => {
    // Version 1.0.1 writes spaces to IndexedDB through this same storage manager.
    const workWindow = browser.openWindow(work);
    const unnamedWindow = browser.openWindow(notes);
    const saved = (
      id: string,
      name: string,
      named: boolean,
      urls: string[],
      windowId?: number
    ): Space => ({
      id,
      permanentId: id,
      name,
      named,
      urls,
      windowId,
      isActive: windowId !== undefined,
      sourceWindowId: String(windowId),
      lastModified: 1,
      version: 3,
      createdAt: 1,
      lastUsed: 1,
      lastSync: 1,
    });
    const storage = new IndexedDbStorageManager();
    await storage.saveState(
      {
        work: saved('work', 'Work', true, work, workWindow),
        unnamed: saved('unnamed', `Untitled Space ${unnamedWindow}`, false, notes, unnamedWindow),
      },
      { trip: saved('trip', 'Trip planning', true, mail) }
    );

    startWorker();
    await browser.events.installed.fire({ reason: 'update' });

    const { spaces, closedSpaces } = await state();
    expect(spaces.work).toMatchObject({ name: 'Work', urls: work, isActive: true });
    expect(spaces.unnamed).toMatchObject({ name: `Untitled Space ${unnamedWindow}`, urls: notes });
    expect(closedSpaces.trip).toMatchObject({ name: 'Trip planning', urls: mail });
    expect(reopened()).toEqual([]);
  });
});
