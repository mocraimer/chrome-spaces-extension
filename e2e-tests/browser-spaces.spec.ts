import { BrowserContext, chromium, expect, test, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import type { Space } from '../src/shared/types/Space';

const extension = path.resolve(process.env.SPACES_EXTENSION_DIR || 'build');
const urls = ['first', 'second', 'third'].map(name => `https://spaces.test/${name}`);

async function launch(extraArgs: string[] = []) {
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.SPACES_BROWSER,
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--headless=new',
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      ...extraArgs,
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

async function stopWorker(context: BrowserContext, popup: Page) {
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
    await stopWorker(context, popup);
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

type ContrastFailure = { text: string; ratio: number; color: string; background: string };

// Measures every visible text element under `root` against the background
// actually painted behind it, compositing transparent layers up the tree.
function lowContrastText(page: Page, root = 'body', minimum = 4.5): Promise<ContrastFailure[]> {
  return page.evaluate(
    ({ root, minimum }) => {
      type RGBA = [number, number, number, number];
      const parse = (value: string): RGBA => {
        const parts = (value.match(/rgba?\(([^)]+)\)/)?.[1] ?? '0 0 0 0')
          .split(/[\s,/]+/)
          .filter(Boolean)
          .map(Number);
        return [parts[0], parts[1], parts[2], parts[3] ?? 1];
      };
      const over = (top: RGBA, bottom: RGBA): RGBA => [
        top[0] * top[3] + bottom[0] * (1 - top[3]),
        top[1] * top[3] + bottom[1] * (1 - top[3]),
        top[2] * top[3] + bottom[2] * (1 - top[3]),
        1,
      ];
      const luminance = ([r, g, b]: RGBA) => {
        const lin = (c: number) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      };
      const background = (el: Element): RGBA => {
        const layers: RGBA[] = [];
        for (let node: Element | null = el; node; node = node.parentElement) {
          const layer = parse(getComputedStyle(node).backgroundColor);
          if (layer[3] > 0) layers.push(layer);
          if (layer[3] >= 1) break;
        }
        return layers
          .reverse()
          .reduce<RGBA>((below, layer) => over(layer, below), [255, 255, 255, 1]);
      };
      const opacity = (el: Element) => {
        let value = 1;
        for (let node: Element | null = el; node; node = node.parentElement)
          value *= Number(getComputedStyle(node).opacity);
        return value;
      };
      const covered = (el: Element) => {
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2
        );
        return !!hit && !el.contains(hit) && !hit.contains(el);
      };
      const emoji = /\p{Emoji_Presentation}|\uFE0F/u;
      const failures: ContrastFailure[] = [];
      for (const el of Array.from(document.querySelector(root)!.querySelectorAll('*'))) {
        const own = Array.from(el.childNodes)
          .filter(node => node.nodeType === Node.TEXT_NODE)
          .map(node => node.textContent!.trim())
          .join(' ')
          .trim();
        const input = el instanceof HTMLInputElement ? el : null;
        const text = input ? input.value || input.placeholder : own;
        if (!text || emoji.test(text)) continue;
        if (
          !(el as HTMLElement).checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })
        )
          continue;
        if (covered(el)) continue;
        const bg = background(el);
        const fg = parse(
          getComputedStyle(el, input && !input.value ? '::placeholder' : null).color
        );
        const ink = over([fg[0], fg[1], fg[2], fg[3] * opacity(el)], bg);
        const [light, dark] = [luminance(ink), luminance(bg)].sort((a, b) => b - a);
        const ratio = (light + 0.05) / (dark + 0.05);
        if (ratio < minimum)
          failures.push({
            text: text.slice(0, 40),
            ratio: Math.round(ratio * 100) / 100,
            color: `rgb(${ink.slice(0, 3).map(Math.round).join(',')})`,
            background: `rgb(${bg.slice(0, 3).map(Math.round).join(',')})`,
          });
      }
      return failures;
    },
    { root, minimum }
  );
}

async function openPopup(popup: Page, scheme: 'light' | 'dark') {
  await popup.emulateMedia({ colorScheme: scheme });
  await popup.reload();
  await expect(popup.getByTestId('spaces-list')).toBeVisible();
}

// Contrast of a CSS color with the popup or page background, both as painted.
function contrastWithPage(page: Page, selector: string, property: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el, property) => {
      const channels = (value: string) => value.match(/[\d.]+/g)!.map(Number);
      const luminance = (value: string) => {
        const [r, g, b] = channels(value).map(c => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const color = getComputedStyle(el).getPropertyValue(property);
      if (channels(color)[3] === 0) return 1; // transparent: no fill at all
      const [light, dark] = [color, getComputedStyle(document.body).backgroundColor]
        .map(luminance)
        .sort((a, b) => b - a);
      return (light + 0.05) / (dark + 0.05);
    }, property);
}

async function openSettings(
  context: BrowserContext,
  popup: Page,
  scheme: 'light' | 'dark' = 'light'
) {
  const settings = await context.newPage();
  await settings.emulateMedia({ colorScheme: scheme });
  await settings.goto(new URL('options.html', popup.url()).href);
  await expect(settings.getByTestId('setting-autoRestore')).toBeEnabled();
  return settings;
}

const settled = (page: Page) => page.waitForTimeout(250); // color transitions last 0.15-0.2s

for (const scheme of ['light', 'dark'] as const) {
  test(`popup text is readable in every state (${scheme})`, async () => {
    const { context, popup } = await launch();
    try {
      await createNamed(popup, 'Research', urls);
      const closed = await createNamed(popup, 'Trip planning', urls.slice(0, 2));
      await close(popup, closed.windowId, closed.id);
      const failures: Record<string, ContrastFailure[]> = {};
      const check = async (state: string, root?: string) => {
        await settled(popup);
        const found = await lowContrastText(popup, root);
        if (found.length) failures[state] = found;
      };

      await openPopup(popup, scheme);
      await check('on open, current row selected');
      await expect(popup.locator('.space-item.selected.current')).toHaveCount(1);
      expect(
        await contrastWithPage(popup, '.space-item.selected.current', 'background-color')
      ).toBeGreaterThanOrEqual(3);
      await popup.getByTestId('search-input').press('ArrowDown');
      await expect(popup.locator('.space-item.selected:not(.current)')).toHaveCount(1);
      await settled(popup);
      expect(
        await contrastWithPage(popup, '.space-item.selected', 'background-color')
      ).toBeGreaterThanOrEqual(3);
      // The current window's row keeps its own border when it is not selected.
      expect(
        await contrastWithPage(popup, '.space-item.current', 'border-top-color')
      ).toBeGreaterThanOrEqual(3);
      expect(await contrastWithPage(popup, '.space-item.closed', 'border-top-color')).toBe(1);
      await check('non-current row selected by arrow key');
      await openPopup(popup, scheme);
      await popup.getByTestId(`space-item-${closed.id}`).hover();
      await check('mouse over a row');
      await popup.getByTestId('search-input').press('F2');
      await expect(popup.locator('.edit-input')).toBeFocused();
      await check('rename input on current row');
      await popup.locator('.edit-input').fill('');
      await popup.keyboard.press('Enter');
      await expect(popup.getByRole('alert')).toHaveText('Name cannot be empty');
      await check('rename error');
      await openPopup(popup, scheme);
      await popup.getByTestId('move-tab-dropdown-trigger').click();
      await expect(popup.getByTestId('move-tab-dropdown')).toBeVisible();
      await check('move-tab menu open from current row');
      expect(
        await contrastWithPage(popup, '.move-tab-dropdown-option.selected', 'background-color')
      ).toBeGreaterThanOrEqual(3);
      await popup.keyboard.press('ArrowDown');
      await check('move-tab menu, a space selected by arrow key');
      await openPopup(popup, scheme);
      await popup.getByTestId(`delete-btn-${closed.id}`).click();
      await expect(popup.getByTestId('confirm-dialog')).toBeVisible();
      await check('delete confirmation dialog', '[data-testid="confirm-dialog"]');
      await openPopup(popup, scheme);
      await popup.getByTestId('search-input').fill('Research');
      await check('search with results');
      await popup.getByTestId('search-input').fill('zzzz-no-match');
      await expect(popup.getByTestId('no-results')).toBeVisible();
      await check('search with no results');
      await openPopup(popup, scheme);
      // No popup action can be made to fail on demand here, so render the
      // banner's own markup and CSS with the live theme tokens.
      await popup.locator('.popup-container').evaluate(container => {
        const banner = document.createElement('div');
        banner.className = 'error-notification';
        banner.append('Failed to move tab to space');
        const dismiss = document.createElement('button');
        dismiss.textContent = '×';
        banner.append(dismiss);
        container.append(banner);
      });
      await check('error notification banner');
      await openPopup(popup, scheme);
      await popup.getByTestId('arrange-windows-btn').click();
      await expect(popup.getByTestId('arrange-status')).toBeVisible();
      await check('Arrange windows button and its message');
      expect(failures).toEqual({});
    } finally {
      await context.close();
    }
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`Settings text and buttons are readable (${scheme})`, async () => {
    const { context, popup } = await launch();
    try {
      const settings = await openSettings(context, popup, scheme);
      const failures: Record<string, ContrastFailure[]> = {};
      const check = async (state: string) => {
        await settled(settings);
        const found = await lowContrastText(settings);
        if (found.length) failures[state] = found;
      };
      await check('on open');
      await settings.keyboard.press('Tab');
      await expect(settings.locator('input[type=checkbox]:focus-visible')).toHaveCSS(
        'outline-style',
        'solid'
      );
      await expect(settings.getByText('Configuration options will be available here')).toHaveCount(
        0
      );
      for (const name of ['Import Spaces', 'Export Spaces', 'Customize Shortcuts'])
        expect(
          await contrastWithPage(settings, `button:has-text("${name}")`, 'background-color')
        ).toBeGreaterThanOrEqual(3);
      await settings.getByRole('button', { name: 'Export Spaces' }).click();
      await expect(settings.getByRole('status')).toContainText('exported');
      await check('after an export');
      await settings.getByTestId('import-input').setInputFiles({
        name: 'broken.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{not json'),
      });
      await expect(settings.getByRole('alert')).toBeVisible();
      await check('after an import error');
      expect(failures).toEqual({});
    } finally {
      await context.close();
    }
  });
}

test('settings are saved across page reloads, popup reopens and a worker restart', async () => {
  const { context, popup } = await launch();
  try {
    const settings = await openSettings(context, popup);
    const shown = async () => ({
      autoRestore: await settings.getByTestId('setting-autoRestore').isChecked(),
      saveOnClose: await settings.getByTestId('setting-saveOnClose').isChecked(),
      confirmDeletion: await settings.getByTestId('setting-confirmDeletion').isChecked(),
    });
    expect(await shown()).toEqual({
      autoRestore: false,
      saveOnClose: false,
      confirmDeletion: true,
    });
    // Opening Settings writes no copy of the spaces.
    expect(await settings.evaluate(() => chrome.storage.local.get('chrome_spaces'))).toEqual({});

    const flipped = { autoRestore: true, saveOnClose: true, confirmDeletion: false };
    for (const key of Object.keys(flipped)) await settings.getByTestId(`setting-${key}`).click();
    const reload = async () => {
      await settings.reload();
      await expect(settings.getByTestId('setting-autoRestore')).toBeEnabled();
    };
    await reload();
    expect(await shown()).toEqual(flipped);
    await popup.reload();
    await stopWorker(context, popup);
    await sync(popup);
    await reload();
    expect(await shown()).toEqual(flipped);

    // The restarted background acts on them: an unnamed window is kept on close.
    const windowId = await popup.evaluate(
      async url => (await chrome.windows.create({ url })).id!,
      urls[0]
    );
    await expect.poll(() => tabsIn(popup, windowId)).toEqual([urls[0]]);
    await sync(popup);
    await popup.evaluate(id => chrome.windows.remove(id), windowId);
    await expect
      .poll(async () => Object.values((await state(popup)).closedSpaces).map(s => s.urls))
      .toEqual([[urls[0]]]);
  } finally {
    await context.close();
  }
});

test('deleting a closed space asks first only while the setting is on', async () => {
  const { context, popup } = await launch();
  try {
    const first = await createNamed(popup, 'Trip planning', urls.slice(0, 2));
    const second = await createNamed(popup, 'Old sprint', urls.slice(0, 1));
    await close(popup, first.windowId, first.id);
    await close(popup, second.windowId, second.id);
    await openPopup(popup, 'light');

    const dialog = popup.getByTestId('confirm-dialog');
    await popup.getByTestId(`delete-btn-${first.id}`).click();
    await expect(dialog).toBeVisible();
    await popup.getByTestId('cancel-button').click();
    await expect(dialog).toBeHidden();
    expect((await state(popup)).closedSpaces[first.id]).toBeDefined();
    await popup.getByTestId(`delete-btn-${first.id}`).click();
    await popup.getByTestId('confirm-button').click();
    await expect(popup.getByTestId(`space-item-${first.id}`)).toHaveCount(0);
    expect((await state(popup)).closedSpaces[first.id]).toBeUndefined();

    const settings = await openSettings(context, popup);
    await settings.getByTestId('setting-confirmDeletion').click();
    await openPopup(popup, 'light');
    await popup.getByTestId(`delete-btn-${second.id}`).click();
    await expect(popup.getByTestId(`space-item-${second.id}`)).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    expect((await state(popup)).closedSpaces[second.id]).toBeUndefined();
  } finally {
    await context.close();
  }
});

test('save on close keeps unnamed windows, at most 10, and never drops a named space', async () => {
  const { context, popup } = await launch();
  try {
    const openUnnamed = async (page: string) => {
      const url = `https://spaces.test/${page}`;
      const id = await popup.evaluate(
        async u => (await chrome.windows.create({ url: u })).id!,
        url
      );
      await expect.poll(() => tabsIn(popup, id)).toEqual([url]);
      await sync(popup);
      return id;
    };
    const closeUnnamed = async (page: string) => {
      const id = await openUnnamed(page);
      await popup.evaluate(windowId => chrome.windows.remove(windowId), id);
      await expect
        .poll(async () => Object.values((await state(popup)).spaces).some(s => s.windowId === id))
        .toBe(false);
    };
    const closedPages = async () =>
      Object.values((await state(popup)).closedSpaces)
        .filter(space => !space.named)
        .map(space => space.urls.map(url => url.split('/').pop()).join());

    // Off: only the named window is kept.
    const named = await createNamed(popup, 'Keep me', urls.slice(0, 1));
    await close(popup, named.windowId, named.id);
    await closeUnnamed('dropped');
    expect(Object.keys((await state(popup)).closedSpaces)).toEqual([named.id]);

    const settings = await openSettings(context, popup);
    await settings.getByTestId('setting-saveOnClose').click();
    for (let i = 1; i <= 11; i++) await closeUnnamed(`page-${i}`);
    expect((await closedPages()).sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => `page-${i + 2}`).sort()
    );
    expect((await state(popup)).closedSpaces[named.id]).toMatchObject({ name: 'Keep me' });

    // The kept window shows its default name and comes back with its tab.
    const entry = Object.values((await state(popup)).closedSpaces).find(s =>
      s.urls[0]?.endsWith('/page-11')
    )!;
    await openPopup(popup, 'light');
    const row = popup.getByTestId(`space-item-${entry.id}`);
    await expect(row).toContainText('Untitled Space');
    await row.click();
    await expect.poll(async () => (await state(popup)).spaces[entry.id]?.isActive).toBe(true);
    const restored = (await state(popup)).spaces[entry.id].windowId!;
    await expect.poll(() => tabsIn(popup, restored)).toEqual(['https://spaces.test/page-11']);
  } finally {
    await context.close();
  }
});

test('export holds the real spaces and importing it brings a deleted one back', async () => {
  const { context, popup } = await launch();
  try {
    const work = await createNamed(popup, 'Work', urls);
    const trip = await createNamed(popup, 'Trip planning', urls.slice(0, 2));
    const sprint = await createNamed(popup, 'Old sprint', urls.slice(2));
    await close(popup, trip.windowId, trip.id);
    await close(popup, sprint.windowId, sprint.id);
    const settings = await openSettings(context, popup);
    const summary = async () => {
      const { spaces, closedSpaces } = await state(popup);
      const pick = (all: Record<string, Space>) =>
        Object.fromEntries(Object.values(all).map(s => [s.id, { name: s.name, urls: s.urls }]));
      return { active: pick(spaces), closed: pick(closedSpaces) };
    };
    const before = await summary();

    await settings.getByRole('button', { name: 'Export Spaces' }).click();
    await expect(settings.getByRole('status')).toHaveText('Spaces exported successfully');
    await expect
      .poll(() => settings.evaluate(async () => (await chrome.downloads.search({}))[0]?.state))
      .toBe('complete');
    const [item] = await settings.evaluate(() => chrome.downloads.search({}));
    const text = fs.readFileSync(item.filename, 'utf8');
    const file = JSON.parse(text);
    for (const kind of ['active', 'closed'] as const)
      expect(
        Object.fromEntries(
          Object.entries<Space>(file.spaces[kind]).map(([id, s]) => [
            id,
            { name: s.name, urls: s.urls },
          ])
        )
      ).toEqual(before[kind]);
    expect(before.active[work.id]).toEqual({ name: 'Work', urls });

    await popup.evaluate(
      spaceId => chrome.runtime.sendMessage({ action: 'removeClosedSpace', spaceId }),
      trip.id
    );
    expect((await summary()).closed[trip.id]).toBeUndefined();
    const upload = (name: string, content: string) =>
      settings
        .getByTestId('import-input')
        .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });
    await openPopup(popup, 'light');
    await upload('spaces.json', text);
    await expect(settings.getByRole('status')).toContainText('Imported 1 space');
    // The popup that is already open refreshes by itself.
    await expect(popup.getByTestId(`space-item-${trip.id}`)).toContainText('Trip planning');
    expect(await summary()).toEqual(before);

    await upload('broken.json', '{"spaces": 1}');
    await expect(settings.getByRole('alert')).toContainText('Import failed');
    expect(await summary()).toEqual(before);

    await settings.evaluate(() => {
      chrome.downloads.download = (() => Promise.reject(new Error('Disk is full'))) as never;
    });
    await settings.getByRole('button', { name: 'Export Spaces' }).click();
    await expect(settings.getByRole('alert')).toHaveText('Export failed: Disk is full');
  } finally {
    await context.close();
  }
});

test('Arrange windows tiles the open windows from the keyboard', async () => {
  const { context, popup } = await launch(['--screen-info={1920x1080 workAreaBottom=40}']);
  try {
    const own = (await popup.evaluate(() => chrome.windows.getCurrent())).id!;
    const open = () => popup.evaluate(async () => (await chrome.windows.create({})).id!);
    const others = [await open(), await open(), await open()];
    const area = await popup.evaluate(
      async () => (await chrome.system.display.getInfo()).find(d => d.isPrimary)!.workArea
    );
    const bounds = async (ids: number[]) => {
      const all = await popup.evaluate(() => chrome.windows.getAll());
      return ids.map(id => {
        const { left, top, width, height } = all.find(w => w.id === id)!;
        return { left, top, width, height };
      });
    };
    await openPopup(popup, 'light');
    const button = popup.getByTestId('arrange-windows-btn');
    await popup.getByTestId('search-input').focus();
    for (let i = 0; i < 30; i++) {
      if (await button.evaluate(el => el === document.activeElement)) break;
      await popup.keyboard.press('Tab');
    }
    await expect(button).toBeFocused();
    await popup.keyboard.press('Enter');
    await expect(popup.getByTestId('arrange-status')).toHaveText('Arranged 4 windows');

    const [width, height] = [area.width / 2, area.height / 2];
    const cell = (col: number, row: number) => ({
      left: area.left + col * width,
      top: area.top + row * height,
      width,
      height,
    });
    await expect
      .poll(async () =>
        (await bounds([own, ...others])).sort((a, b) => a.top - b.top || a.left - b.left)
      )
      .toEqual([cell(0, 0), cell(1, 0), cell(0, 1), cell(1, 1)]);

    // A minimized window stays minimized; the other three share one row.
    await popup.evaluate(id => chrome.windows.update(id, { state: 'minimized' }), others[0]);
    await button.click();
    await expect(popup.getByTestId('arrange-status')).toHaveText('Arranged 3 windows');
    const third = area.width / 3;
    await expect
      .poll(async () =>
        (await bounds([own, others[1], others[2]])).sort((a, b) => a.left! - b.left!)
      )
      .toEqual(
        [0, 1, 2].map(col => ({ left: col * third, top: 0, width: third, height: area.height }))
      );
    expect((await popup.evaluate(id => chrome.windows.get(id), others[0])).state).toBe('minimized');

    // The keyboard command exists, has no key until the user picks one, and the others keep theirs.
    const commands = await popup.evaluate(() => chrome.commands.getAll());
    expect(commands.find(c => c.name === 'arrange-windows')).toMatchObject({
      description: 'Arrange windows in a grid',
      shortcut: '',
    });
    // Chromium may leave the popup's suggested key unassigned, so only check these two.
    for (const name of ['next-space', 'previous-space'])
      expect(commands.find(c => c.name === name)?.shortcut).toBeTruthy();
  } finally {
    await context.close();
  }
});

test('the popup works from the keyboard alone', async () => {
  const { context, popup } = await launch();
  try {
    const trip = await createNamed(popup, 'Trip planning', urls.slice(0, 1));
    await close(popup, trip.windowId, trip.id);

    // First open with no other spaces: the whole menu shows, and arrows and Escape work in it.
    await openPopup(popup, 'light');
    await popup.getByTestId(`delete-btn-${trip.id}`).click();
    await popup.getByTestId('confirm-button').click();
    await expect(popup.getByTestId(`space-item-${trip.id}`)).toHaveCount(0);
    const trigger = popup.getByTestId('move-tab-dropdown-trigger');
    const menu = popup.getByTestId('move-tab-dropdown');
    await trigger.press('Enter');
    await expect(menu.getByText('No other spaces')).toBeInViewport({ ratio: 1 });
    await popup.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();

    const research = await createNamed(popup, 'Research', urls.slice(0, 1));
    for (let i = 1; i <= 8; i++) await createNamed(popup, `Project ${i}`);
    const old = await createNamed(popup, 'Old sprint', urls.slice(0, 1));
    await close(popup, old.windowId, old.id);
    await openPopup(popup, 'light');
    await trigger.press('Enter');
    await popup.keyboard.press('ArrowUp');
    const lastOption = popup.locator('.move-tab-dropdown-option.selected');
    await expect(lastOption).not.toHaveText('+ New Space');
    await expect(lastOption).toBeInViewport({ ratio: 1 });
    await popup.keyboard.press('Escape');

    // The selected row stays in view however long the list is.
    const search = popup.getByTestId('search-input');
    await search.focus();
    for (let i = 0; i < 9; i++) {
      await popup.keyboard.press('ArrowDown');
      await expect(popup.locator('.space-item.selected')).toBeInViewport({ ratio: 0.9 });
    }

    // Enter presses the focused button instead of switching to the selected space.
    await popup.getByTestId(`edit-btn-${research.id}`).press('Enter');
    const edit = popup.getByTestId(`edit-input-${research.id}`);
    await expect(edit).toBeFocused();
    await edit.fill('project 1');
    await edit.press('Enter');
    await expect(popup.getByRole('alert')).toHaveText('This name is already used by another space');
    await edit.fill('Field notes');
    await expect(popup.getByRole('alert')).toHaveCount(0);
    await edit.press('Enter');
    await expect(popup.getByTestId(`space-item-${research.id}`)).toContainText('Field notes');

    // In the delete dialog, Tab stays inside, Escape closes only the dialog, Cancel cancels.
    const remove = popup.getByTestId(`delete-btn-${old.id}`);
    const dialog = popup.getByTestId('confirm-dialog');
    const cancel = popup.getByTestId('cancel-button');
    await remove.press('Enter');
    await expect(popup.getByTestId('confirm-button')).toBeFocused();
    await popup.keyboard.press('Tab');
    await expect(cancel).toBeFocused();
    await popup.keyboard.press('Tab');
    await expect(popup.getByTestId('confirm-button')).toBeFocused();
    await popup.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await remove.press('Enter');
    await popup.keyboard.press('Tab');
    await popup.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(popup.getByTestId(`space-item-${old.id}`)).toBeVisible();
    expect((await state(popup)).closedSpaces[old.id]).toBeDefined();
    await remove.press('Enter');
    await popup.keyboard.press('Enter');
    await expect(popup.getByTestId(`space-item-${old.id}`)).toHaveCount(0);
  } finally {
    await context.close();
  }
});
