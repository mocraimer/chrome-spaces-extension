import { jest } from '@jest/globals';

type StorageArea = Record<string, unknown>;

function storageArea(data: StorageArea) {
  return {
    get: jest.fn(async (keys?: string | string[] | null) => {
      if (keys === undefined || keys === null) return { ...data };
      const wanted = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(wanted.filter(key => key in data).map(key => [key, data[key]]));
    }),
    set: jest.fn(async (items: StorageArea) => {
      Object.assign(data, JSON.parse(JSON.stringify(items)));
    }),
    remove: jest.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key];
    }),
  };
}

/** A chrome.events.Event that tests can fire; `fire` waits for every listener. */
function fakeEvent() {
  const listeners: Array<(...args: any[]) => unknown> = [];
  return {
    addListener: (listener: (...args: any[]) => unknown) => void listeners.push(listener),
    removeListener: () => undefined,
    fire: (...args: unknown[]) => Promise.all(listeners.map(listener => listener(...args))),
    clear: () => void listeners.splice(0),
  };
}

/**
 * An in-memory stand-in for the windows, tabs, storage and display APIs the
 * background uses, so the real WindowManager, TabManager and StateManager run
 * against it. Browser events reach the background only when a test fires them.
 */
export function installFakeBrowser() {
  let nextWindowId = 1;
  let nextTabId = 1;
  const windows = new Map<number, chrome.windows.Window>();
  const events = {
    startup: fakeEvent(),
    installed: fakeEvent(),
    message: fakeEvent(),
    suspend: fakeEvent(),
    windowCreated: fakeEvent(),
    windowRemoved: fakeEvent(),
    windowFocused: fakeEvent(),
    tabCreated: fakeEvent(),
    tabUpdated: fakeEvent(),
    tabRemoved: fakeEvent(),
    command: fakeEvent(),
  };
  const local: StorageArea = {};
  const session: StorageArea = {};

  const makeWindow = (urls: string[], extra: Partial<chrome.windows.Window> = {}) => {
    const id = nextWindowId++;
    const tabs = (urls.length ? urls : ['chrome://newtab/']).map(
      (url, index) => ({ id: nextTabId++, windowId: id, index, url } as chrome.tabs.Tab)
    );
    const window = {
      id,
      type: 'normal',
      state: 'normal',
      focused: true,
      left: 0,
      top: 0,
      width: 1000,
      height: 800,
      tabs,
      ...extra,
    } as chrome.windows.Window;
    windows.set(id, window);
    return window;
  };
  const copy = (window: chrome.windows.Window) => JSON.parse(JSON.stringify(window));

  const created = jest.fn((data?: chrome.windows.CreateData) => {
    const urls = data?.url === undefined ? [] : Array.isArray(data.url) ? data.url : [data.url];
    return copy(makeWindow(urls));
  });

  Object.assign(global.chrome, {
    windows: {
      WINDOW_ID_NONE: -1,
      onCreated: events.windowCreated,
      onRemoved: events.windowRemoved,
      onFocusChanged: events.windowFocused,
      getAll: jest.fn(async () => [...windows.values()].map(copy)),
      get: jest.fn(async (id: number) => {
        const window = windows.get(id);
        if (!window) throw new Error(`No window with id: ${id}.`);
        return copy(window);
      }),
      getCurrent: jest.fn(async () => copy([...windows.values()][0])),
      create: jest.fn(async (data?: chrome.windows.CreateData) => created(data)),
      update: jest.fn(async (id: number, info: chrome.windows.UpdateInfo) => {
        Object.assign(windows.get(id)!, info);
        return copy(windows.get(id)!);
      }),
      remove: jest.fn(async (id: number) => {
        windows.delete(id);
      }),
    },
    tabs: {
      onCreated: events.tabCreated,
      onUpdated: events.tabUpdated,
      onRemoved: events.tabRemoved,
      query: jest.fn(async ({ windowId }: { windowId?: number }) =>
        windowId === undefined
          ? [...windows.values()].flatMap(w => w.tabs ?? [])
          : copy(windows.get(windowId) ?? ({ tabs: [] } as unknown as chrome.windows.Window))
              .tabs ?? []
      ),
    },
    commands: { onCommand: events.command },
    storage: { local: storageArea(local), session: storageArea(session) },
    runtime: {
      ...global.chrome.runtime,
      onStartup: events.startup,
      onInstalled: events.installed,
      onMessage: events.message,
      onSuspend: events.suspend,
      // Broadcasts with no open extension page resolve to nothing.
      sendMessage: jest.fn(async () => undefined),
    },
  });

  return {
    windows,
    events,
    local,
    session,
    /** Windows the extension asked Chrome to create. */
    created,
    /** A window the user (or Chrome's own session restore) opened. */
    openWindow: (urls: string[], extra?: Partial<chrome.windows.Window>) =>
      makeWindow(urls, extra).id!,
    /** Chrome quits or restarts: the worker, windows and session storage are gone. */
    restartBrowser() {
      Object.values(events).forEach(event => event.clear());
      windows.clear();
      for (const key of Object.keys(session)) delete session[key];
    },
    /** An extension update or reload: session storage is cleared, windows stay open. */
    reloadExtension() {
      Object.values(events).forEach(event => event.clear());
      for (const key of Object.keys(session)) delete session[key];
    },
  };
}
