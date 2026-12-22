# Spaces Import/Export Guide

## Overview

The Spaces Import/Export functionality allows users to backup, transfer, and restore their spaces across different Chrome installations. It provides a robust way to manage space data through file-based import and export operations.

## User Guide

### Exporting Spaces

1. Open the extension's Settings page.
2. Click **Export Spaces**.

The download holds every open and closed space the popup shows. It is named `spaces-export-YYYY-MM-DD.json` with the current date.

### Importing Spaces

1. Open the extension's Settings page.
2. Click **Import Spaces** and choose an exported file.

Spaces you don't already have are added to **Recently Closed**; the ones you have are left as they are. A file that is not a valid export shows an error and changes nothing.

## Technical Documentation

### Architecture

The background owns the spaces. The Settings page only sends it messages and handles the file:

- `exportSpaces` returns `{ success: true, data }`, or `{ success: false, error }`. The page saves `data` with `chrome.downloads`.
- `importSpaces` takes the parsed file as `data` and returns an `ImportResult`, or `{ success: false, error }`.

In the background, `MessageHandler` passes both to `SpaceImportExportService`, which uses:

- `ExportManager`: collects the spaces to export
- `ImportManager`: adds missing spaces as closed ones
- `ValidationEngine`: checks the file's structure and content
- `StateManagerAdapter`: connects them to `StateManager`

### Export Format

Exports are JSON files with the following structure:

```typescript
{
  version: string;          // Format version
  timestamp: number;        // Export timestamp
  spaces: {
    active: Record<string, Space>;    // Active spaces
    closed: Record<string, Space>;    // Closed spaces
  };
  metadata: {
    exportedBy: string;    // Always 'Chrome Spaces Extension'
    description?: string;  // User-provided description
  };
}
```

### API Reference

#### Export API

```typescript
interface ExportOptions {
  includeActive?: boolean;    // Export active spaces
  includeClosed?: boolean;    // Export closed spaces
  description?: string;       // Export description
}

getExportData(options?: ExportOptions): Promise<SpaceExportData>
```

#### Import API

```typescript
interface ImportOptions {
  replaceExisting?: boolean;  // Replace existing spaces
  validateOnly?: boolean;     // Validate without importing
}

interface ImportResult {
  success: boolean;
  imported: {
    active: number;
    closed: number;
  };
  errors: ValidationError[];
}

importSpaces(data: unknown, options?: ImportOptions): Promise<ImportResult>
```

## Tests

- `src/tests/unit/services/SpaceImportExportService.test.ts`: export, merge and rejection rules
- `src/tests/unit/components/ImportExport.test.tsx`: the Settings page's messages and feedback
- `e2e-tests/browser-spaces.spec.ts`: export, delete and import in a real browser

## Error Handling

The system provides detailed error feedback:

```typescript
interface ValidationError {
  code: string;     // Error code
  message: string;  // User-friendly message
  field?: string;   // Field causing error
}
```

Common error codes:
- `INVALID_STRUCTURE`: the file is not a Chrome Spaces export
- `INVALID_VERSION`: the version is not in `x.y.z` form
- `INVALID_URLS`, `INVALID_URL`: a space's tabs are missing or malformed
- `IMPORT_FAILED`: saving the imported spaces failed
