import { WindowManager } from './WindowManager';
import { StateManager } from './StateManager';

export type RestoreState =
  | 'INITIALIZING'
  | 'CREATING_WINDOW'
  | 'RESTORING_TABS'
  | 'COMPLETED'
  | 'FAILED';

type StateChangeHandler = (state: RestoreState) => void;
type ErrorHandler = (error: Error) => void;

export class RestoreSpaceTransaction {
  private stateChangeHandlers: StateChangeHandler[] = [];
  private errorHandlers: ErrorHandler[] = [];
  private queue = Promise.resolve();

  constructor(private windowManager: WindowManager, private stateManager: StateManager) {}

  onStateChange(handler: StateChangeHandler): void {
    this.stateChangeHandlers.push(handler);
  }

  onError(handler: ErrorHandler): void {
    this.errorHandlers.push(handler);
  }

  private setState(state: RestoreState) {
    this.stateChangeHandlers.forEach(handler => handler(state));
  }

  // Popup and startup requests share this queue. Check the current space only
  // after the previous restore has committed or released its intent.
  restore(spaceId: string): Promise<number> {
    const result = this.queue.then(() => this.executeRestore(spaceId));
    this.queue = result.then(
      () => this.setState('COMPLETED'),
      error => {
        this.setState('FAILED');
        this.errorHandlers.forEach(handler => handler(error));
      }
    );
    return result;
  }

  private async executeRestore(spaceId: string): Promise<number> {
    this.setState('INITIALIZING');
    const space = await this.stateManager.getSpaceById(spaceId);
    if (!space) throw new Error('Space not found');
    if (space.isActive && space.windowId !== undefined) {
      await this.windowManager.switchToWindow(space.windowId);
      return space.windowId;
    }

    this.stateManager.registerRestoreIntent(spaceId);
    let windowId: number | undefined;
    try {
      this.setState('CREATING_WINDOW');
      // Never silently retry with just the first URL: a partial window would
      // replace the saved list the next time it is synchronized.
      const created = await this.windowManager.createWindow(space.urls);
      windowId = created.id;
      if (windowId === undefined) throw new Error('Window creation returned without id');
      this.stateManager.attachWindowToRestore(spaceId, windowId);
      await this.stateManager.rekeySpace(spaceId, windowId, created.tabs);
      return windowId;
    } catch (error) {
      this.stateManager.cancelRestoreIntent(
        spaceId,
        error instanceof Error ? error.message : 'Restore failed'
      );
      if (windowId !== undefined) {
        await this.windowManager.closeWindow(windowId).catch(cleanupError => {
          console.error('Failed to clean up window after restore failure:', cleanupError);
        });
      }
      throw error;
    }
  }
}
