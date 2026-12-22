import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ImportExport from '../../../options/components/import-export/ImportExport';

const exported = {
  version: '1.0.0',
  timestamp: 1,
  metadata: { exportedBy: 'Chrome Spaces Extension' },
  spaces: { active: {}, closed: { trip: { id: 'trip', name: 'Trip' } } },
};

describe('ImportExport', () => {
  const sendMessage = jest.fn();
  const download = jest.fn();

  beforeEach(() => {
    sendMessage.mockReset();
    download.mockReset().mockResolvedValue(1);
    Object.assign(global.chrome, { runtime: { sendMessage }, downloads: { download } });
    URL.createObjectURL = jest.fn(() => 'blob:export');
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** jsdom has no File.text(). */
  const file = (text: string) =>
    Object.assign(new File([text], 'spaces.json', { type: 'application/json' }), {
      text: async () => text,
    });
  const choose = (text: string) =>
    userEvent.upload(screen.getByLabelText('Import spaces from file'), file(text));

  it('says the export succeeded only once the download has started', async () => {
    let started!: (id: number) => void;
    download.mockReturnValue(new Promise<number>(resolve => (started = resolve)));
    sendMessage.mockResolvedValue({ success: true, data: exported });
    render(<ImportExport />);
    await userEvent.click(screen.getByRole('button', { name: 'Export Spaces' }));

    await waitFor(() => expect(download).toHaveBeenCalled());
    expect(screen.queryByRole('status')).toBeNull();
    started(1);
    expect((await screen.findByRole('status')).textContent).toBe('Spaces exported successfully');
  });

  it.each([
    [
      'the background fails',
      () => sendMessage.mockResolvedValue({ success: false, error: 'No database' }),
      'No database',
    ],
    [
      'the download is refused',
      () => {
        sendMessage.mockResolvedValue({ success: true, data: exported });
        download.mockRejectedValue(new Error('Downloads are blocked'));
      },
      'Downloads are blocked',
    ],
  ])('shows an error when %s', async (_label, arrange, reason) => {
    arrange();
    render(<ImportExport />);
    await userEvent.click(screen.getByRole('button', { name: 'Export Spaces' }));
    expect((await screen.findByRole('alert')).textContent).toBe(`Export failed: ${reason}`);
  });

  it('sends the parsed file to the background and reports how many spaces came in', async () => {
    sendMessage.mockResolvedValue({
      success: true,
      imported: { active: 0, closed: 1 },
      errors: [],
    });
    render(<ImportExport />);
    await choose(JSON.stringify(exported));
    expect((await screen.findByRole('status')).textContent).toBe(
      'Imported 1 space into Recently Closed'
    );
    expect(sendMessage).toHaveBeenCalledWith({ action: 'importSpaces', data: exported });
  });

  it('explains when a valid file holds nothing new', async () => {
    sendMessage.mockResolvedValue({
      success: true,
      imported: { active: 0, closed: 0 },
      errors: [],
    });
    render(<ImportExport />);
    await choose(JSON.stringify(exported));
    expect((await screen.findByRole('status')).textContent).toBe(
      'Nothing to import: you already have every space in this file'
    );
  });

  it('rejects a file that is not JSON without contacting the background', async () => {
    render(<ImportExport />);
    await choose('not json');
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Choose a file made with Export Spaces/
    );
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('shows why the background rejected a file', async () => {
    sendMessage.mockResolvedValue({
      success: false,
      imported: { active: 0, closed: 0 },
      errors: [{ code: 'INVALID_STRUCTURE', message: 'Invalid export data structure' }],
    });
    render(<ImportExport />);
    await choose('{}');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Import failed: Invalid export data structure'
    );
  });
});
