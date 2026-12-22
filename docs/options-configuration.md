# Options Page Configuration

The Settings page has three checkboxes. The popup and the background read them through `src/shared/settings.ts`, which owns the defaults.

| Setting | Key | Default | Effect |
|---------|-----|---------|--------|
| Auto-restore spaces when Chrome starts | `autoRestore` | off | On browser start, and after an extension or browser update, reopens the named spaces that were open when Chrome closed. Spaces you closed yourself, imported spaces and windows Chrome already restored are left alone. |
| Save spaces on window close | `saveOnClose` | off | Named spaces are always kept in Recently Closed. Turned on, unnamed windows with web pages are kept too: each time one closes, only the 10 most recent unnamed entries stay. An import can go over 10 until then. |
| Confirm before deleting spaces | `confirmDeletion` | on | Asks before a closed space is deleted. Turned off, the delete button deletes at once. |

## Storage

Settings live in `chrome.storage.local` under `SETTINGS_KEY` (`chrome_spaces_settings`):

```json
{ "general": { "autoRestore": false, "saveOnClose": false, "confirmDeletion": true } }
```

A missing or invalid field falls back to its default. Spaces are stored separately, in IndexedDB, and only the background script reads or writes them.

## How "open when Chrome closed" is decided

Chrome does not tell extensions that it is quitting, so the background infers it:

- Each window close starts or extends a burst, and the named spaces in the burst are recorded under `OPEN_AT_SHUTDOWN_KEY` in `chrome.storage.local`. If windows are still open 1.5 seconds after the last close, Chrome was not quitting and the record is dropped.
- Named spaces still marked open at the next start, because Chrome stopped before reporting their windows closed, are added to the record.
- The next start or update takes the record and clears it, whether or not auto-restore is on.

On Windows and Linux, closing the last window by hand also quits Chrome, so that space counts as open.
