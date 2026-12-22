import { MessageTypes } from '../../../shared/constants';
import { Space, SpaceState } from '../../../shared/types/Space';
import { SpaceExportData, ImportOptions, ImportResult, ValidationResult } from '../../../shared/types/ImportExport';
import { ValidationEngine } from '../validation/ValidationEngine';

export class ImportManager {
  constructor(
    private readonly stateManager: { 
      getState: () => SpaceState;
      dispatch: (action: { type: string; payload: any }) => Promise<void> | void;
      synchronizeWindowsAndSpaces?: () => Promise<void>;
    },
    private readonly validationEngine: ValidationEngine
  ) {}

  public async importSpaces(data: unknown, options: ImportOptions = {}): Promise<ImportResult> {
    // Validate import data
    const validationResult = this.validationEngine.validateExportData(data);
    
    if (!validationResult.isValid) {
      return this.createErrorResult(validationResult);
    }

    // If validation only, return success
    if (options.validateOnly) {
      return {
        success: true,
        imported: { active: 0, closed: 0 },
        errors: []
      };
    }

    const exportData = data as SpaceExportData;
    return this.processImport(exportData, options);
  }

  private async processImport(
    exportData: SpaceExportData, 
    options: ImportOptions
  ): Promise<ImportResult> {
    const currentState = this.stateManager.getState();
    const result = {
      active: 0,
      closed: 0
    };

    try {
      // Combine active and closed spaces into one collection
      const allSpaces = {
        ...exportData.spaces.active,
        ...exportData.spaces.closed
      };

      // Import all spaces as closed
      if (Object.keys(allSpaces).length > 0) {
        const closedSpaces = this.processSpaces(
          allSpaces,
          currentState.closedSpaces,
          currentState.spaces,
          options.replaceExisting
        );
        
        if (Object.keys(closedSpaces).length > 0) {
          await this.stateManager.dispatch({
            type: 'spaces/importClosed',
            payload: closedSpaces
          });
          result.closed = Object.keys(closedSpaces).length;
        }
      }

      // Trigger state synchronization after import if available
      if (this.stateManager.synchronizeWindowsAndSpaces) {
        await this.stateManager.synchronizeWindowsAndSpaces();
        
        // Broadcast state update to all extension pages
        chrome.runtime.sendMessage({
          type: MessageTypes.SPACES_UPDATED,
          spaces: this.stateManager.getState()
        }).catch(() => {
          // Ignore errors if no listeners
        });
      }

      return {
        success: true,
        imported: result,
        errors: []
      };
    } catch (error) {
      return {
        success: false,
        imported: { active: 0, closed: 0 },
        errors: [{
          code: 'IMPORT_FAILED',
          message: error instanceof Error ? error.message : 'Import failed'
        }]
      };
    }
  }

  private processSpaces(
    importSpaces: Record<string, Space>,
    existingSpaces: Record<string, Space>,
    openSpaces: Record<string, Space>,
    replaceExisting?: boolean
  ): Record<string, Space> {
    const processedSpaces: Record<string, Space> = {};

    Object.values(importSpaces).forEach(space => {
      const { id } = space;
      const exists = id in existingSpaces;

      // A space that is open now keeps its live record; never add a closed copy of it.
      if (id in openSpaces) return;
      if (!exists || replaceExisting) {
        processedSpaces[id] = this.processSpace(space);
      }
    });

    return processedSpaces;
  }

  private processSpace(space: Space): Space {
    return {
      id: space.id,
      // Migrate legacy customName to name if present in imported data
      name: (space as any).customName || space.name,
      urls: [...space.urls], // Create new array
      lastModified: space.lastModified,
      named: !!((space as any).customName) || space.named,
      version: space.version || 1, // Preserve version or set default
      // Required new fields
      permanentId: space.permanentId || `import_${space.id}_${Date.now()}`,
      createdAt: space.createdAt || Date.now(),
      lastUsed: space.lastUsed || space.lastModified,
      isActive: false, // Imported spaces are initially inactive
      // The file's window IDs belong to another browser session; keeping them
      // could match this space to an unrelated open window.
      lastSync: space.lastSync
    };
  }

  private createErrorResult(validationResult: ValidationResult): ImportResult {
    return {
      success: false,
      imported: { active: 0, closed: 0 },
      errors: validationResult.errors
    };
  }
}
