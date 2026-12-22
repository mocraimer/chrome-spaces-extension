import { MessageHandler } from '@/background/services/MessageHandler';
import { WindowManager } from '@/background/services/WindowManager';
import type { StateManager } from '@/background/services/StateManager';
import type { TabManager } from '@/background/services/TabManager';
import { installFakeBrowser } from '../../mocks/fakeBrowser';

describe('MessageHandler: arrange windows', () => {
  let browser: ReturnType<typeof installFakeBrowser>;
  let handler: MessageHandler;
  let ids: number[];

  beforeEach(() => {
    browser = installFakeBrowser();
    (chrome.system.display.getInfo as jest.Mock).mockResolvedValue([
      { isPrimary: true, workArea: { left: 0, top: 0, width: 1600, height: 900 } },
    ]);
    ids = [browser.openWindow([]), browser.openWindow([])];
    handler = new MessageHandler(new WindowManager(), {} as TabManager, {} as StateManager);
  });

  const lefts = () => ids.map(id => browser.windows.get(id)!.left);

  it('the arrange-windows keyboard command tiles the windows', async () => {
    await browser.events.command.fire('arrange-windows');
    expect(lefts()).toEqual([0, 800]);
  });

  it('the popup action tiles the windows and reports the counts', async () => {
    const respond = jest.fn();
    await handler.handleMessage({ action: 'arrangeWindows' }, {}, respond);
    expect(respond).toHaveBeenCalledWith({ success: true, arranged: 2, notArranged: 0 });
    expect(lefts()).toEqual([0, 800]);
  });

  it('reports a failure to the popup', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    (chrome.windows.update as jest.Mock).mockRejectedValue(new Error('Window is gone'));
    const respond = jest.fn();
    await handler.handleMessage({ action: 'arrangeWindows' }, {}, respond);
    expect(respond).toHaveBeenCalledWith({ success: false, error: 'Window is gone' });
  });
});
