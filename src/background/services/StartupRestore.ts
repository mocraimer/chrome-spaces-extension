import { StateManager } from './StateManager';
import { RestoreSpaceTransaction } from './RestoreSpaceTransaction';
import { loadGeneralSettings } from '@/shared/settings';

/**
 * Auto-restore on browser startup and on extension or browser updates. Reopens
 * only the named spaces recorded as open when Chrome last closed, and only when
 * the user turned auto-restore on.
 */
export class StartupRestore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private stateManager: StateManager,
    private restoreTransaction: RestoreSpaceTransaction
  ) {}

  /**
   * Take the record as soon as the event arrives, before windows closed in this
   * session can replace it. Taking clears it whatever the setting, so turning
   * auto-restore on later does not reopen an old session. Queued because
   * onStartup and onInstalled can fire together and only one may get the record.
   */
  take(): Promise<string[]> {
    const taken = this.queue.then(() => this.stateManager.takeOpenAtShutdown());
    this.queue = taken.catch(() => undefined);
    return taken;
  }

  /** Call after a sync pass, so windows Chrome restored itself are already matched. */
  async restore(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.stateManager.reclaimRestoredWindows(ids);
    if (!(await loadGeneralSettings()).autoRestore) return;
    for (const id of ids) {
      const space = this.stateManager.getSpaceByPermanentId(id);
      if (!space || space.isActive) continue;
      try {
        await this.restoreTransaction.restore(id);
      } catch (error) {
        console.error(`[StartupRestore] Could not reopen "${space.name}":`, error);
      }
    }
  }
}
