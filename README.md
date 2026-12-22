# Chrome Spaces

Chrome Spaces turns browser windows into named workspaces in desktop Google Chrome and Microsoft Edge. It is inspired by [Spaces](https://github.com/deanoemcke/spaces) by Dean Oemcke. The same Manifest V3 extension runs in both browsers. Each browser profile keeps its own spaces.

## Install the extension

**Use a built copy, not the source folder.** Choose one of these starting points:

- **Built `chrome-spaces.zip`:** Extract it into a folder you can keep. Check that `manifest.json`, `background.js`, and `popup.html` are in that folder.
- **Git clone or GitHub “Download ZIP”:** Extract the source if needed. Install [Node.js](https://nodejs.org/) with npm (tested with Node.js 22). In the folder containing `package.json`, run `npm ci` and then `npm run build` in a POSIX shell, such as Git Bash on Windows. Use the resulting `build/` folder.

1. Open `chrome://extensions/` in Chrome or `edge://extensions/` in Edge.
2. Turn on **Developer mode**. Select **Load unpacked** and choose the folder from the previous step.
3. Open the browser's **Extensions** menu and select **Chrome Spaces**. Pin it for quick access.

If you see **Could not load background script 'background.js'**, check the folder you selected. The repository root has a source manifest but no compiled scripts. Select `build/` or the extracted **built** ZIP instead. Keep the folder in place. To update an unpacked installation, replace the files in that folder and click **Reload** on the extension card.

## Use spaces

- **Save a window:** Open the popup and click the pencil next to a window, or select its row with the arrow keys and press **F2**. Enter a unique name and press **Enter**. Press **Esc** to cancel editing. Name a window before you close it: unnamed windows are not kept in **Recently Closed** unless you turn on **Save spaces on window close** in Settings.
- **Switch or restore:** Select an open space to focus its window, or select a space under **Recently Closed** to reopen it. Type part of a name or URL to filter the list. Use **↑** and **↓** to select a row and **Enter** to open it.
- **Move a tab:** With an unpinned tab active, open the popup and click **↪** on the current window. Choose another window or **+ New Space**. Name the new window if you want to restore it later.
- **Delete a saved space:** Click the delete button next to a closed space, then confirm if asked. This removes its saved tab list.
- **Arrange windows:** Click **Arrange windows** at the bottom of the popup to tile your open windows in a grid on the main display. Minimized and fullscreen windows stay as they are.

Internal browser pages (`chrome://` and `edge://`) are not saved as web tabs. If a named window contains only internal pages, it reopens with the browser's default new tab.

### Settings

Right-click the extension icon and choose **Options**.

- **Auto-restore spaces when Chrome starts** (off by default) reopens the named spaces that were open when the browser closed. Spaces you closed yourself stay closed. On Windows and Linux, closing the last window also quits the browser, so that space counts as open.
- **Save spaces on window close** (off by default) also keeps unnamed windows in **Recently Closed**, up to the 10 most recent.
- **Confirm before deleting spaces** (on by default) asks before a closed space is deleted.
- **Export Spaces** saves all your spaces to a JSON file. **Import Spaces** adds the ones you don't have to **Recently Closed**.

### Keyboard shortcuts

Open `chrome://extensions/shortcuts` or `edge://extensions/shortcuts` and find **Chrome Spaces**. Check the bindings for opening the popup and switching to the next or previous space. Browsers can leave a [suggested shortcut](manifest.json) unassigned. If a field is blank or a shortcut conflicts, select the field and press an available key combination. **Arrange windows in a grid** has no key until you choose one. You can also open this page from **Customize Shortcuts** in the extension options.

## Build and test

After [building from source](#install-the-extension), run these commands from the repository root:

```sh
npm run lint
npm test -- --runInBand
npx playwright install chromium
npm run test:e2e -- browser-spaces.spec.ts
```

The [browser tests](e2e-tests/browser-spaces.spec.ts) load `build/` in temporary profiles. Rebuild after source changes. To run them in an installed Microsoft Edge or Chrome for Testing binary, set `SPACES_BROWSER` to its executable path. For example, on Linux:

```sh
SPACES_BROWSER=/opt/microsoft/msedge/msedge npm run test:e2e -- browser-spaces.spec.ts
```

Use **Chrome for Testing** for automated Chrome checks because regular Chrome can ignore command-line extension loading. Manual installation uses **Load unpacked** as described above.

### Package the extension

Run `npm run build` followed by `npm run build:zip` with the `zip` utility installed. The output is `chrome-spaces.zip`. To check the package instead of the build directory, extract it into an empty folder and set `SPACES_EXTENSION_DIR` to that folder when running the browser tests.

### Store screenshots

Run `npm run screenshots` to rebuild the extension and regenerate the five images in `store-assets/screenshots/`. It uses a temporary browser profile with made-up spaces.

## Contributing

See the [contribution guidelines](CONTRIBUTING.md). For bug reports, include your browser version and the steps to reproduce the issue. Replace private tab URLs with examples.

## License

[MIT](LICENSE)
