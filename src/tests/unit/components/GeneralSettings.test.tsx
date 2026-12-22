import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import GeneralSettings from '../../../options/components/general/GeneralSettings';
import { SETTINGS_KEY } from '../../../shared/constants';
import { installFakeBrowser } from '../../mocks/fakeBrowser';
import { renderWithProviders } from '../../utils/testUtils';

const checkbox = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const shown = () => ({
  autoRestore: checkbox(/Auto-restore/).checked,
  saveOnClose: checkbox(/on window close/).checked,
  confirmDeletion: checkbox(/Confirm before/).checked,
});

describe('GeneralSettings', () => {
  let browser: ReturnType<typeof installFakeBrowser>;

  beforeEach(() => {
    browser = installFakeBrowser();
  });

  async function open() {
    renderWithProviders(<GeneralSettings />);
    await waitFor(() => expect(checkbox(/Auto-restore/).disabled).toBe(false));
  }

  it('shows the defaults when nothing is saved', async () => {
    await open();
    expect(shown()).toEqual({ autoRestore: false, saveOnClose: false, confirmDeletion: true });
  });

  it('shows saved choices and saves each toggle', async () => {
    browser.local[SETTINGS_KEY] = {
      general: { autoRestore: true, saveOnClose: false, confirmDeletion: true },
    };
    await open();
    expect(shown()).toEqual({ autoRestore: true, saveOnClose: false, confirmDeletion: true });

    await userEvent.click(checkbox(/on window close/));
    await waitFor(() =>
      expect(browser.local[SETTINGS_KEY]).toEqual({
        general: { autoRestore: true, saveOnClose: true, confirmDeletion: true },
      })
    );
  });

  it('puts the checkbox back and says so when saving fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await open();
    (chrome.storage.local.set as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
    await userEvent.click(checkbox(/Confirm before/));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not save/);
    expect(checkbox(/Confirm before/).checked).toBe(true);
  });
});
