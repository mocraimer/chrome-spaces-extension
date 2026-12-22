import { WindowManager } from '../../../background/services/WindowManager';
import { mockChrome } from '../../utils/testUtils';



// SKIPPED: Runtime failures - needs investigation
describe('WindowManager', () => {
  let windowManager: WindowManager;

  const mockWindow: chrome.windows.Window = {
    id: 1,
    focused: true,
    type: 'normal',
    tabs: [
      { id: 1, url: 'https://example.com', windowId: 1 } as chrome.tabs.Tab
    ]
  } as chrome.windows.Window;

  beforeEach(() => {
    jest.resetAllMocks();
    global.chrome = mockChrome as any;
    (mockChrome.windows.create as jest.Mock).mockResolvedValue(mockWindow);
    (mockChrome.windows.get as jest.Mock).mockResolvedValue(mockWindow);
    (mockChrome.windows.remove as jest.Mock).mockResolvedValue(undefined);
    windowManager = new WindowManager();
  });

  describe('window operations', () => {
    it('should create a new window with given tabs', async () => {
      const urls = ['https://example.com'];
      await windowManager.createWindow(urls);

      expect(mockChrome.windows.create).toHaveBeenCalledWith({
        url: urls, // Now passes entire URLs array
        focused: true
      });
    });

    it('should create a new window with multiple tabs', async () => {
      const urls = ['https://example.com', 'https://google.com', 'https://github.com'];
      await windowManager.createWindow(urls);

      expect(mockChrome.windows.create).toHaveBeenCalledWith({
        url: urls, // Passes entire URLs array for multiple tabs
        focused: true
      });
    });

    it('should handle window creation failure gracefully', async () => {
      (mockChrome.windows.create as jest.Mock).mockRejectedValue(new Error('Failed to create window'));

      await expect(windowManager.createWindow(['https://example.com']))
        .rejects.toThrow('Failed to create window');
    });

    it('should close window by id', async () => {
      await windowManager.closeWindow(1);
      expect(mockChrome.windows.remove).toHaveBeenCalledWith(1);
    });

    it('should verify window existence', async () => {
      const exists = await windowManager.windowExists(1);
      expect(exists).toBe(true);
      expect(mockChrome.windows.get).toHaveBeenCalledWith(1, { populate: true });
    });

    it('should return false for non-existent window', async () => {
      (mockChrome.windows.get as jest.Mock).mockRejectedValue(new Error('Window not found'));
      const exists = await windowManager.windowExists(999);
      expect(exists).toBe(false);
    });
  });

  describe('window state tracking', () => {
    it('should track active windows', async () => {
      const windows = [mockWindow];
      (mockChrome.windows.getAll as jest.Mock).mockResolvedValue(windows);

      const activeWindows = await windowManager.getAllWindows();
      expect(activeWindows).toEqual(windows);
      expect(mockChrome.windows.getAll).toHaveBeenCalledWith({ populate: true });
    });

    it('should filter out non-normal windows', async () => {
      const windows = [
        mockWindow,
        { ...mockWindow, id: 2, type: 'popup' }
      ] as chrome.windows.Window[];

      (mockChrome.windows.getAll as jest.Mock).mockResolvedValue(windows);

      const activeWindows = await windowManager.getAllWindows();
      expect(activeWindows).toHaveLength(1);
      expect(activeWindows[0].id).toBe(1);
    });

    it('should handle empty window list', async () => {
      (mockChrome.windows.getAll as jest.Mock).mockResolvedValue([]);
      const activeWindows = await windowManager.getAllWindows();
      expect(activeWindows).toHaveLength(0);
    });
  });

  describe('window management', () => {
    it('should switch focus to window without state property when not minimized', async () => {
      // Default mockWindow has no state (undefined)
      await windowManager.switchToWindow(1);
      expect(mockChrome.windows.update).toHaveBeenCalledWith(1, {
        focused: true
      });
    });

    it('should restore minimized window to normal state when switching', async () => {
      const minimizedWindow = { ...mockWindow, state: 'minimized' } as chrome.windows.Window;
      (mockChrome.windows.get as jest.Mock).mockResolvedValue(minimizedWindow);

      await windowManager.switchToWindow(1);
      expect(mockChrome.windows.update).toHaveBeenCalledWith(1, {
        focused: true,
        state: 'normal'
      });
    });

    it('should preserve maximized window state when switching', async () => {
      const maximizedWindow = { ...mockWindow, state: 'maximized' } as chrome.windows.Window;
      (mockChrome.windows.get as jest.Mock).mockResolvedValue(maximizedWindow);

      await windowManager.switchToWindow(1);
      expect(mockChrome.windows.update).toHaveBeenCalledWith(1, {
        focused: true
      });
    });

    it('should preserve fullscreen window state when switching', async () => {
      const fullscreenWindow = { ...mockWindow, state: 'fullscreen' } as chrome.windows.Window;
      (mockChrome.windows.get as jest.Mock).mockResolvedValue(fullscreenWindow);

      await windowManager.switchToWindow(1);
      expect(mockChrome.windows.update).toHaveBeenCalledWith(1, {
        focused: true
      });
    });

    it('should get current window', async () => {
      (mockChrome.windows.getCurrent as jest.Mock).mockResolvedValue(mockWindow);
      const current = await windowManager.getCurrentWindow();
      expect(current).toEqual(mockWindow);
      expect(mockChrome.windows.getCurrent).toHaveBeenCalledWith({ populate: true });
    });

    it('should arrange windows in grid layout', async () => {
      const windows = [mockWindow, { ...mockWindow, id: 2 }];
      const mockDisplay = {
        id: '1',
        isPrimary: true,
        workArea: { width: 1920, height: 1080, left: 0, top: 0 }
      };

      (mockChrome.windows.getAll as jest.Mock).mockResolvedValue(windows);
      (mockChrome.system.display.getInfo as jest.Mock).mockResolvedValue([mockDisplay]);
      (mockChrome.windows.update as jest.Mock).mockResolvedValue({});

      await expect(windowManager.arrangeWindows()).resolves.toEqual({ arranged: 2, notArranged: 0 });

      expect(mockChrome.windows.update).toHaveBeenCalledTimes(2);
      expect(mockChrome.windows.update).toHaveBeenCalledWith(1, {
        left: 0,
        top: 0,
        width: 960,
        height: 1080,
        state: 'normal'
      });
      expect(mockChrome.windows.update).toHaveBeenCalledWith(2, {
        left: 960,
        top: 0,
        width: 960,
        height: 1080,
        state: 'normal'
      });
    });

    describe('arrangeWindows edge cases', () => {
      const normal = (id: number, state: chrome.windows.Window['state'] = 'normal') =>
        ({ ...mockWindow, id, state }) as chrome.windows.Window;
      const display = (isPrimary: boolean, left: number) => ({
        id: String(left),
        isPrimary,
        workArea: { left, top: 0, width: 1600, height: 900 }
      });

      beforeEach(() => {
        (mockChrome.windows.update as jest.Mock).mockResolvedValue({});
      });

      it('uses the display marked primary, not the first one listed', async () => {
        (mockChrome.windows.getAll as jest.Mock).mockResolvedValue([normal(1)]);
        (mockChrome.system.display.getInfo as jest.Mock).mockResolvedValue([
          display(false, 0),
          display(true, 1600)
        ]);

        await windowManager.arrangeWindows();

        expect(mockChrome.windows.update).toHaveBeenCalledWith(1, {
          left: 1600, top: 0, width: 1600, height: 900, state: 'normal'
        });
      });

      it('reports nothing to arrange when there are no windows', async () => {
        (mockChrome.windows.getAll as jest.Mock).mockResolvedValue([]);
        (mockChrome.system.display.getInfo as jest.Mock).mockResolvedValue([display(true, 0)]);

        await expect(windowManager.arrangeWindows()).resolves.toEqual({ arranged: 0, notArranged: 0 });
        expect(mockChrome.windows.update).not.toHaveBeenCalled();
      });

      it('leaves minimized and fullscreen windows as they are', async () => {
        (mockChrome.windows.getAll as jest.Mock).mockResolvedValue([
          normal(1), normal(2, 'minimized'), normal(3, 'fullscreen'), normal(4, 'maximized')
        ]);
        (mockChrome.system.display.getInfo as jest.Mock).mockResolvedValue([display(true, 0)]);

        await expect(windowManager.arrangeWindows()).resolves.toEqual({ arranged: 2, notArranged: 0 });
        expect((mockChrome.windows.update as jest.Mock).mock.calls.map(([id]) => id)).toEqual([1, 4]);
      });

      it('tiles only as many windows as fit at the minimum window size', async () => {
        // 1600x900: 9 windows would need 3x3 cells of 533x300; 10 would need 4 columns of 400px.
        const windows = Array.from({ length: 10 }, (_, i) => normal(i + 1));
        (mockChrome.windows.getAll as jest.Mock).mockResolvedValue(windows);
        (mockChrome.system.display.getInfo as jest.Mock).mockResolvedValue([display(true, 0)]);

        await expect(windowManager.arrangeWindows()).resolves.toEqual({ arranged: 9, notArranged: 1 });
        const calls = (mockChrome.windows.update as jest.Mock).mock.calls;
        expect(calls).toHaveLength(9);
        expect(calls[8]).toEqual([9, { left: 1066, top: 600, width: 533, height: 300, state: 'normal' }]);
      });
    });
  });
});
