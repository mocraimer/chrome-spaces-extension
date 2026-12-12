import { chromium, expect, test, Page } from '@playwright/test';
import path from 'path';
import type { Space } from '../src/shared/types/Space';

const extension = path.resolve(process.env.SPACES_EXTENSION_DIR || 'build');
const urls = ['first', 'second', 'third'].map(name => `https://spaces.test/${name}`);

async function launch() {
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.SPACES_BROWSER,
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--headless=new',
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  try {
    await context.route('https://spaces.test/**', route =>
      route.fulfill({ body: 'Workspace tab' })
    );
    const isSpaces = (worker: { url(): string }) => worker.url().endsWith('/background.js');
    const worker =
      context.serviceWorkers().find(isSpaces) ||
      (await context.waitForEvent('serviceworker', { predicate: isSpaces, timeout: 10000 }));
    const popup = context.pages()[0];
    await popup.goto(new URL('popup.html', worker.url()).href);
    await expect(popup.getByTestId('spaces-list')).toBeVisible();
    console.log(await worker.evaluate(() => navigator.userAgent));
    return { context, popup };
  } catch (error) {
    await context.close();
    throw error;
  }
}

function state(
  popup: Page
): Promise<{ spaces: Record<string, Space>; closedSpaces: Record<string, Space> }> {
  return popup.evaluate(() => chrome.runtime.sendMessage({ action: 'getAllSpaces' }));
}

async function sync(popup: Page) {
  expect(await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'SYNC_STATE' }))).toEqual({
    success: true,
  });
}

async function createNamed(popup: Page, name: string, tabs?: string[]) {
  const windowId = await popup.evaluate(
    async url => (await chrome.windows.create(url ? { url } : {})).id!,
    tabs
  );
  await expect
    .poll(
      async () =>
        (
          await popup.evaluate(id => chrome.tabs.query({ windowId: id }), windowId)
        ).map(t => t.status),
      { timeout: 15000 }
    )
    .toEqual((tabs || ['']).map(() => 'complete'));
  await sync(popup);
  const space = Object.values((await state(popup)).spaces).find(s => s.windowId === windowId)!;
  expect(
    await popup.evaluate(
      ({ windowId, name }) => chrome.runtime.sendMessage({ action: 'renameSpace', windowId, name }),
      { windowId, name }
    )
  ).toBe(true);
  await expect.poll(async () => (await state(popup)).spaces[space.id]?.name).toBe(name);
  return { windowId, id: space.id };
}

async function close(popup: Page, windowId: number, id: string) {
  await popup.evaluate(id => chrome.windows.remove(id), windowId);
  await expect.poll(async () => (await state(popup)).closedSpaces[id]?.id).toBe(id);
}

function tabsIn(popup: Page, windowId: number) {
  return popup.evaluate(
    async id => (await chrome.tabs.query({ windowId: id })).map(t => t.url || t.pendingUrl),
    windowId
  );
}

test('named spaces keep only remaining tabs across close, popup restore and rename', async () => {
  const { context, popup } = await launch();
  try {
    const { windowId, id } = await createNamed(popup, 'Work', urls);
    await popup.evaluate(async id => {
      const tabs = await chrome.tabs.query({ windowId: id });
      await chrome.tabs.remove(tabs[1].id!);
    }, windowId);
    const remaining = [urls[0], urls[2]];
    await expect.poll(async () => (await state(popup)).spaces[id]?.urls).toEqual(remaining);
    await close(popup, windowId, id);
    expect(
      await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'RELOAD_STATE' }))
    ).toEqual({ success: true });
    expect((await state(popup)).closedSpaces[id].urls).toEqual(remaining);
    await popup.reload();
    const row = popup.getByTestId(`space-item-${id}`);
    await expect(row).toContainText('Closed');
    await row.click();
    await expect.poll(async () => (await state(popup)).spaces[id]?.isActive).toBe(true);
    await sync(popup);
    const restored = (await state(popup)).spaces[id].windowId!;
    await expect.poll(() => tabsIn(popup, restored)).toEqual(remaining);
    await popup.getByTestId(`edit-btn-${id}`).click();
    const input = popup.getByTestId(`edit-input-${id}`);
    await expect(input).toBeFocused();
    await input.click();
    await input.fill('Design');
    await input.press('Enter');
    await expect.poll(async () => (await state(popup)).spaces[id]?.name).toBe('Design');
    await sync(popup);
    await popup.reload();
    await expect(row).toContainText('Design');
    await close(popup, restored, id);
    expect((await state(popup)).closedSpaces[id]).toMatchObject({
      name: 'Design',
      urls: remaining,
    });
  } finally {
    await context.close();
  }
});

test('closing immediately after tab removal keeps only the remaining tabs', async () => {
  const { context, popup } = await launch();
  try {
    const { windowId, id } = await createNamed(popup, 'Quick close', urls);
    expect(
      await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'RELOAD_STATE' }))
    ).toEqual({ success: true });
    await popup.evaluate(async windowId => {
      const tabs = await chrome.tabs.query({ windowId });
      await chrome.tabs.remove(tabs[1].id!);
      await chrome.windows.remove(windowId);
    }, windowId);
    await expect.poll(async () => (await state(popup)).closedSpaces[id]?.id).toBe(id);
    expect((await state(popup)).closedSpaces[id].urls).toEqual([urls[0], urls[2]]);
    const result = await popup.evaluate(
      spaceId => chrome.runtime.sendMessage({ action: 'restoreSpace', spaceId }),
      id
    );
    expect(result).toMatchObject({ success: true });
    await expect.poll(() => tabsIn(popup, result.windowId)).toEqual([urls[0], urls[2]]);
  } finally {
    await context.close();
  }
});

test('overlapping and repeated restores open only one window', async () => {
  const { context, popup } = await launch();
  try {
    const { windowId, id } = await createNamed(popup, 'Project', urls.slice(0, 1));
    await close(popup, windowId, id);
    const responses = await popup.evaluate(async spaceId => {
      const restore = () => chrome.runtime.sendMessage({ action: 'restoreSpace', spaceId });
      return [...(await Promise.all([restore(), restore()])), await restore()];
    }, id);
    expect(responses[0]).toMatchObject({ success: true });
    const restored = responses[0].windowId;
    for (const response of responses)
      expect(response).toEqual({ success: true, windowId: restored });
    expect(await popup.evaluate(async () => (await chrome.windows.getAll()).length)).toBe(2);
    expect((await state(popup)).spaces[id].windowId).toBe(restored);
    // Headless Chromium can mark two windows focused. Minimizing the target
    // gives us an observable before/after on headless and desktop browsers.
    const target = () => popup.evaluate(id => chrome.windows.get(id), restored);
    await popup.evaluate(id => chrome.windows.update(id, { state: 'minimized' }), restored);
    await expect.poll(target).toMatchObject({ state: 'minimized', focused: false });
    expect(
      await popup.evaluate(
        windowId => chrome.runtime.sendMessage({ action: 'switchToSpace', windowId }),
        restored
      )
    ).toMatchObject({ success: true });
    await expect.poll(target).toMatchObject({ state: 'normal', focused: true });
    await expect
      .poll(() => popup.evaluate(async () => (await chrome.windows.getLastFocused()).id))
      .toBe(restored);
  } finally {
    await context.close();
  }
});

test('a named internal-only window keeps its identity across a worker restart', async () => {
  const { context, popup } = await launch();
  try {
    const { windowId, id } = await createNamed(popup, 'Reading');
    const cdp = await context.newCDPSession(popup);
    const script = new URL('background.js', popup.url()).href;
    let versionId: string | undefined;
    let stopped = false;
    cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      const worker = versions.find(v => v.scriptURL === script);
      if (worker?.runningStatus === 'running') versionId = worker.versionId;
      if (worker?.versionId === versionId && worker?.runningStatus === 'stopped') stopped = true;
    });
    await cdp.send('ServiceWorker.enable');
    await expect.poll(() => versionId).toBeDefined();
    await cdp.send('ServiceWorker.stopWorker', { versionId: versionId! });
    await expect.poll(() => stopped).toBe(true);
    await sync(popup);
    const { spaces, closedSpaces } = await state(popup);
    expect(spaces[id]).toMatchObject({ windowId, name: 'Reading', urls: [] });
    expect(closedSpaces[id]).toBeUndefined();
    expect(await popup.evaluate(async () => (await chrome.windows.getAll()).length)).toBe(2);
  } finally {
    await context.close();
  }
});

test('native new tabs, tab moves and shortcut settings work in this browser', async () => {
  const { context, popup } = await launch();
  try {
    const { windowId, id } = await createNamed(popup, 'Empty');
    const [nativePage] = await tabsIn(popup, windowId);
    expect(nativePage).toMatch(/^(chrome|edge):\/\//);
    await close(popup, windowId, id);
    expect((await state(popup)).closedSpaces[id].urls).toEqual([]);
    const result = await popup.evaluate(
      spaceId => chrome.runtime.sendMessage({ action: 'restoreSpace', spaceId }),
      id
    );
    expect(result).toMatchObject({ success: true });
    await expect.poll(() => tabsIn(popup, result.windowId)).toEqual([nativePage]);
    await sync(popup);
    expect((await state(popup)).spaces[id]).toMatchObject({ name: 'Empty', urls: [] });
    await popup.reload();
    await popup.getByTestId('move-tab-dropdown-trigger').click();
    // popup.html runs as a tab in Playwright. Keep the user's web tab active
    // while selecting the option, as it would be in the toolbar popup.
    const options = await context.newPage();
    const tab = await popup.evaluate(url => chrome.tabs.create({ url, active: true }), urls[0]);
    await popup
      .getByTestId('move-tab-new-space-option')
      .evaluate((button: HTMLElement) => button.click());
    await expect.poll(() => popup.isClosed()).toBe(true);
    await options.goto(new URL('options.html', popup.url()).href);
    const moved = await options.evaluate(id => chrome.tabs.get(id), tab.id!);
    expect(moved.windowId).not.toBe(tab.windowId);
    await expect.poll(() => tabsIn(options, moved.windowId)).toEqual([urls[0]]);
    await options.getByRole('button', { name: 'Customize Shortcuts' }).click();
    await expect
      .poll(() => context.pages().map(p => p.url()))
      .toContain(`${new URL(nativePage!).protocol}//extensions/shortcuts`);
  } finally {
    await context.close();
  }
});
