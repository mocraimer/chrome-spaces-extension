import { jest } from '@jest/globals';
import { loadGeneralSettings, parseGeneralSettings, saveGeneralSettings } from '@/shared/settings';
import { SETTINGS_KEY } from '@/shared/constants';
import { installFakeBrowser } from '../../mocks/fakeBrowser';

const DEFAULTS = { autoRestore: false, saveOnClose: false, confirmDeletion: true };

describe('general settings', () => {
  let browser: ReturnType<typeof installFakeBrowser>;

  beforeEach(() => {
    browser = installFakeBrowser();
  });

  it('uses auto-restore off, save-on-close off and confirm-deletion on when nothing is saved', async () => {
    expect(await loadGeneralSettings()).toEqual(DEFAULTS);
  });

  it('keeps valid saved fields and fills the missing ones from the defaults', async () => {
    browser.local[SETTINGS_KEY] = { general: { autoRestore: true } };
    expect(await loadGeneralSettings()).toEqual({ ...DEFAULTS, autoRestore: true });
  });

  it.each([
    ['a string', 'corrupt'],
    ['null', null],
    ['a general block that is not an object', { general: 42 }],
    [
      'wrong field types',
      { general: { autoRestore: 'yes', saveOnClose: 1, confirmDeletion: null } },
    ],
  ])('falls back to the defaults for %s', (_label, stored) => {
    expect(parseGeneralSettings(stored)).toEqual(DEFAULTS);
  });

  it('keeps the valid fields of a partly malformed value', () => {
    expect(parseGeneralSettings({ general: { saveOnClose: true, confirmDeletion: 'no' } })).toEqual(
      {
        ...DEFAULTS,
        saveOnClose: true,
      }
    );
  });

  it('uses the defaults, without throwing, when storage cannot be read', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    (chrome.storage.local.get as jest.Mock).mockImplementationOnce(async () => {
      throw new Error('storage unavailable');
    });
    expect(await loadGeneralSettings()).toEqual(DEFAULTS);
  });

  it('saves under the settings key in the shape it reads back', async () => {
    const choice = { autoRestore: true, saveOnClose: true, confirmDeletion: false };
    await saveGeneralSettings(choice);
    expect(browser.local[SETTINGS_KEY]).toEqual({ general: choice });
    expect(await loadGeneralSettings()).toEqual(choice);
  });
});
