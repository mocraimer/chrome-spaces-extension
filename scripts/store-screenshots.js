// Regenerates store-assets/screenshots/ from the built extension.
// Run with: npm run screenshots
const fs = require('fs');
const path = require('path');
const { chromium, expect } = require('@playwright/test');

const root = path.resolve(__dirname, '..');
const extension = path.join(root, 'build');
const output = path.join(root, 'store-assets', 'screenshots');
const WIDTH = 1280;
const HEIGHT = 800;
const POPUP_WIDTH = 350;
const SHARPNESS = 3; // Device pixels per CSS pixel in the captured UI.

const CURRENT = { name: 'Website redesign', tabs: ['figma/home', 'figma/pricing', 'staging'] };
const OPEN = [
  { name: 'Team inbox', tabs: ['mail', 'calendar', 'chat'] },
  { name: 'Quarterly planning and budget review', tabs: ['sheet', 'slides', 'notes', 'budget'] },
  { name: 'Research: trail maps', tabs: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] },
];
const CLOSED = [
  { name: 'Apartment hunt', tabs: ['listing-1', 'listing-2', 'mortgage', 'map', 'schools'] },
  {
    name: 'Lisbon trip',
    tabs: ['flights', 'hotels', 'museums', 'restaurants', 'tram-map', 'packing'],
  },
];

const SHOTS = [
  { file: '1-spaces.png', caption: 'Every window, a named space', take: takePopup },
  { file: '2-search.png', caption: 'Find any space as you type', take: takeSearch },
  { file: '3-move-tab.png', caption: 'Move a tab to the right space', take: takeMoveTab },
  { file: '4-rename.png', caption: 'Rename a space in place', take: takeRename, scheme: 'dark' },
  {
    file: '5-settings.png',
    caption: 'You decide what gets kept',
    take: takeSettings,
    uiWidth: 560,
  },
];

const urlsOf = ({ name, tabs }) =>
  tabs.map(tab => `https://${name.toLowerCase().replace(/[^a-z]+/g, '-')}.example/${tab}`);
const send = (popup, message) => popup.evaluate(m => chrome.runtime.sendMessage(m), message);
const getState = popup => send(popup, { action: 'getAllSpaces' });

// Right after a window opens, the background may not know it yet, so keep trying.
async function nameWindow(popup, windowId, name) {
  let id;
  await expect(async () => {
    const tabs = await popup.evaluate(id => chrome.tabs.query({ windowId: id }), windowId);
    expect(tabs.every(tab => tab.status === 'complete')).toBe(true);
    await send(popup, { type: 'SYNC_STATE' });
    await send(popup, { action: 'renameSpace', windowId, name });
    const space = Object.values((await getState(popup)).spaces).find(s => s.name === name);
    expect(space?.urls).toHaveLength(tabs.length);
    id = space.id;
  }).toPass({ timeout: 30000 });
  return id;
}

async function createSpaces(popup) {
  const openWindow = async space => {
    const windowId = await popup.evaluate(
      async url => (await chrome.windows.create({ url, focused: false })).id,
      urlsOf(space)
    );
    return { windowId, id: await nameWindow(popup, windowId, space.name) };
  };
  for (const space of CLOSED) {
    const { windowId, id } = await openWindow(space);
    await popup.evaluate(windowId => chrome.windows.remove(windowId), windowId);
    await expect.poll(async () => Boolean((await getState(popup)).closedSpaces[id])).toBe(true);
  }
  for (const space of [...OPEN].reverse()) await openWindow(space);
  const ownId = await popup.evaluate(async urls => {
    const { id } = await chrome.windows.getCurrent();
    for (const url of urls) await chrome.tabs.create({ windowId: id, url, active: false });
    return id;
  }, urlsOf(CURRENT));
  await nameWindow(popup, ownId, CURRENT.name);
}

async function openPopup(popup, scheme) {
  await popup.emulateMedia({ colorScheme: scheme });
  await popup.reload();
  await expect(popup.getByText(CLOSED[0].name)).toBeVisible();
}

const settle = page => page.waitForTimeout(400); // Color transitions and focus.

async function capturePopup(popup) {
  await settle(popup);
  return popup.locator('.popup-container').screenshot({ caret: 'initial' });
}

async function takePopup({ popup }) {
  return capturePopup(popup);
}

async function takeSearch({ popup }) {
  await popup.getByTestId('search-input').fill('tr');
  await expect(popup.getByText('Team inbox')).toBeHidden();
  return capturePopup(popup);
}

async function takeMoveTab({ popup }) {
  await popup.getByTestId('move-tab-dropdown-trigger').click();
  await expect(popup.getByTestId('move-tab-dropdown')).toBeVisible();
  return capturePopup(popup);
}

async function takeRename({ popup }) {
  await popup.getByTestId('search-input').press('F2');
  // The popup selects the old name shortly after opening the field.
  await expect(popup.locator('.edit-input')).toBeFocused();
  await popup.locator('.edit-input').fill('Website relaunch');
  await popup.keyboard.press('End');
  return capturePopup(popup);
}

async function takeSettings({ context, popup, scheme }) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 480, height: 800 });
  await page.emulateMedia({ colorScheme: scheme });
  await page.goto(new URL('options.html', popup.url()).href);
  await expect(page.getByTestId('setting-autoRestore')).toBeEnabled();
  await page.addStyleTag({ content: '::-webkit-scrollbar { display: none }' });
  await settle(page);
  // Stop above the next section, so nothing is cut in half.
  const next = await page.getByRole('heading', { name: 'Import and Export Spaces' }).boundingBox();
  const image = await page.screenshot({
    clip: { x: 0, y: 0, width: 480, height: Math.round(next.y) },
  });
  await page.close();
  return image;
}

function composition({ caption, scheme, image, uiWidth }) {
  const dark = scheme === 'dark';
  const icon = fs.readFileSync(path.join(root, 'icons', 'icon128.png')).toString('base64');
  return `<!DOCTYPE html><style>
    * { box-sizing: border-box; margin: 0 }
    body {
      width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; display: flex;
      align-items: center; justify-content: space-between; padding: 0 88px;
      font-family: Arial, sans-serif;
      background: ${dark ? '#0f1013' : '#e4e4fd'}; color: ${dark ? '#f3f4f8' : '#1e1b4b'};
    }
    h1 { font-size: 70px; line-height: 1.08; letter-spacing: -0.03em; font-weight: 700; text-wrap: balance }
    .text { width: 520px }
    .brand { display: flex; align-items: center; gap: 14px; font-size: 24px; font-weight: 600; margin-bottom: 36px }
    .brand img { width: 44px; height: 44px; border-radius: 10px }
    .ui {
      display: block; width: ${uiWidth}px; border-radius: 14px;
      box-shadow: 0 0 0 1px ${dark ? '#3c4043' : 'rgba(30,27,75,.12)'}, 0 28px 70px ${
    dark ? '#000' : 'rgba(30,27,75,.28)'
  };
    }
  </style>
  <div class="text">
    <p class="brand"><img src="data:image/png;base64,${icon}">Chrome Spaces</p>
    <h1>${caption}</h1>
  </div>
  <img class="ui" src="data:image/png;base64,${image.toString('base64')}">`;
}

async function main() {
  // An empty path makes Playwright use a temporary profile and delete it afterwards.
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--headless=new',
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
    viewport: { width: POPUP_WIDTH, height: 520 },
    deviceScaleFactor: SHARPNESS,
  });
  const composer = await chromium.launch();
  try {
    // The made-up sites are answered here, so nothing is requested from the network.
    await context.route(/^https?:/, route =>
      route.fulfill({ contentType: 'text/html', body: '<title>Example</title>' })
    );
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const popup = context.pages()[0];
    await popup.goto(new URL('popup.html', worker.url()).href);
    await expect(popup.getByTestId('spaces-list')).toBeVisible();
    await createSpaces(popup);

    const shots = [];
    const canvas = await composer.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
    for (const { file, caption, take, scheme = 'light', uiWidth = 490 } of SHOTS) {
      await openPopup(popup, scheme);
      const image = await take({ context, popup, scheme });
      await canvas.setContent(composition({ caption, scheme, image, uiWidth }));
      shots.push([path.join(output, file), await canvas.screenshot()]);
    }
    // Replace the old set only once every shot succeeded.
    fs.rmSync(output, { recursive: true, force: true });
    fs.mkdirSync(output, { recursive: true });
    for (const [file, png] of shots) {
      fs.writeFileSync(file, png);
      console.log(path.relative(root, file));
    }
  } finally {
    await composer.close();
    await context.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
