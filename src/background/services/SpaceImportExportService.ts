import { StateManager } from './StateManager';
import { ExportManager } from './export/ExportManager';
import { ImportManager } from './import/ImportManager';
import { ValidationEngine } from './validation/ValidationEngine';
import { StateManagerAdapter } from './adapters/StateManagerAdapter';
import {
  ExportOptions,
  ImportOptions,
  ImportResult,
  SpaceExportData,
} from '../../shared/types/ImportExport';

/**
 * Import and export over the background's own state. The Settings page reaches
 * it through the exportSpaces and importSpaces messages and handles files itself.
 */
export class SpaceImportExportService {
  private readonly exportManager: ExportManager;
  private readonly importManager: ImportManager;

  constructor(stateManager: StateManager) {
    const adapter = new StateManagerAdapter(stateManager);
    this.exportManager = new ExportManager(adapter);
    this.importManager = new ImportManager(adapter, new ValidationEngine());
  }

  public getExportData(options: ExportOptions = {}): Promise<SpaceExportData> {
    return this.exportManager.exportSpaces(options);
  }

  /** Validates parsed export data and adds its spaces to Recently Closed. */
  public importSpaces(data: unknown, options: ImportOptions = {}): Promise<ImportResult> {
    return this.importManager.importSpaces(data, options);
  }
}
