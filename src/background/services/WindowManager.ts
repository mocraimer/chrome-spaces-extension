import { ArrangeResult, WindowManager as IWindowManager } from '@/shared/types/Services';
import { executeChromeApi } from '@/shared/utils';
import { isRestorableUrl } from '@/shared/utils/spaceHelpers';
import { PerformanceTrackingService, MetricCategories } from './performance/PerformanceTrackingService';

export class WindowManager implements IWindowManager {
  /**
   * Create a new window with the given URLs
   */
  @PerformanceTrackingService.track(MetricCategories.WINDOW, 2000)
  async createWindow(
    urls: string[],
    options: chrome.windows.CreateData = {}
  ): Promise<chrome.windows.Window> {
    // Older snapshots can contain internal pages. Omit url for a native new tab.
    const restorable = urls.filter(isRestorableUrl);

    return executeChromeApi(async () => {
      // Create window with all URLs at once - Chrome handles multiple tabs automatically
      const createdWindow = await chrome.windows.create({
        ...options,
        ...(restorable.length ? { url: restorable } : {}),
        focused: options.focused ?? true,
      });

      if (!createdWindow?.id) {
        throw new Error('Failed to create window: no window ID returned');
      }

      return createdWindow;
    }, 'WINDOW_ERROR');
  }

  /**
   * Close a window by ID
   */
  @PerformanceTrackingService.track(MetricCategories.WINDOW, 500)
  async closeWindow(windowId: number): Promise<void> {
    await executeChromeApi(
      () => chrome.windows.remove(windowId),
      'WINDOW_ERROR'
    );
  }

  /**
   * Switch focus to a specific window
   */
  @PerformanceTrackingService.track(MetricCategories.WINDOW, 300)
  async switchToWindow(windowId: number): Promise<void> {
    // Get current window state to preserve it
    const currentWindow = await this.getWindow(windowId);

    // Only change state if minimized (to make it visible)
    // Otherwise preserve the current state (maximized, fullscreen, etc.)
    const updateOptions: chrome.windows.UpdateInfo = { focused: true };
    if (currentWindow.state === 'minimized') {
      updateOptions.state = 'normal';
    }

    await executeChromeApi(
      () => chrome.windows.update(windowId, updateOptions),
      'WINDOW_ERROR'
    );
  }

  /**
   * Get a window by ID with populated tabs
   */
  async getWindow(windowId: number): Promise<chrome.windows.Window> {
    try {
      return await executeChromeApi(
        () => chrome.windows.get(windowId, { populate: true }),
        'WINDOW_ERROR'
      );
    } catch (error) {
      throw new Error(`Failed to get window ${windowId}: ${(error as Error).message}`);
    }
  }

  /**
   * Get all windows with populated tabs
   */
  async getAllWindows(): Promise<chrome.windows.Window[]> {
    const windows = await executeChromeApi(
      () => chrome.windows.getAll({ populate: true }),
      'WINDOW_ERROR'
    );
    return windows.filter(w => w.type === 'normal');
  }

  /**
   * Check if a window exists
   */
  async windowExists(windowId: number): Promise<boolean> {
    try {
      await this.getWindow(windowId);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Get currently focused window
   */
  async getCurrentWindow(): Promise<chrome.windows.Window> {
    return executeChromeApi(
      () => chrome.windows.getCurrent({ populate: true }),
      'WINDOW_ERROR'
    );
  }

  /**
   * Tile the normal browser windows in a grid on the primary display's work area.
   * Minimized and fullscreen windows are left alone. When the cells would be
   * smaller than Chrome allows, tiles as many windows as fit and leaves the rest.
   */
  @PerformanceTrackingService.track(MetricCategories.WINDOW, 1000)
  async arrangeWindows(): Promise<ArrangeResult> {
    const windows = (await this.getAllWindows()).filter(
      w => w.id !== undefined && w.state !== 'minimized' && w.state !== 'fullscreen'
    );
    if (windows.length === 0) return { arranged: 0, notArranged: 0 };

    const displays = await chrome.system.display.getInfo();
    const { workArea } = displays.find(d => d.isPrimary) ?? displays[0];

    let count = windows.length;
    let grid = gridFor(count, workArea);
    while (count > 1 && (grid.width < MIN_WINDOW_WIDTH || grid.height < MIN_WINDOW_HEIGHT)) {
      grid = gridFor(--count, workArea);
    }

    await Promise.all(
      windows.slice(0, count).map((window, i) =>
        chrome.windows.update(window.id!, {
          left: workArea.left + (i % grid.cols) * grid.width,
          top: workArea.top + Math.floor(i / grid.cols) * grid.height,
          width: grid.width,
          height: grid.height,
          state: 'normal'
        })
      )
    );
    return { arranged: count, notArranged: windows.length - count };
  }
}

// Chrome refuses narrower windows (measured: 500px wide); 300px keeps a usable page.
const MIN_WINDOW_WIDTH = 500;
const MIN_WINDOW_HEIGHT = 300;

function gridFor(count: number, area: chrome.system.display.Bounds) {
  const rows = Math.floor(Math.sqrt(count));
  const cols = Math.ceil(count / rows);
  return { cols, width: Math.floor(area.width / cols), height: Math.floor(area.height / rows) };
}
