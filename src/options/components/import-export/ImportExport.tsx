import React, { useState, useRef } from 'react';
import { ActionTypes } from '@/shared/constants';
import { ImportResult, SpaceExportData } from '@/shared/types/ImportExport';
import {
  Container,
  ButtonGroup,
  Button,
  FeedbackMessage,
  LoadingIndicator,
  FeedbackType,
} from './ImportExport.styles';

// The background owns the spaces; this page only asks it for them.
type Failure = { success: false; error: string };
type ExportResponse = { success: true; data: SpaceExportData } | Failure;
type ImportResponse = ImportResult | Failure;

async function downloadJson(data: SpaceExportData, filename: string): Promise<void> {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  );
  try {
    await chrome.downloads.download({ url, filename, saveAs: false });
  } finally {
    // The download has its own copy once it starts; give it a moment before revoking.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

function exportFilename(): string {
  return `spaces-export-${new Date().toISOString().split('T')[0]}.json`;
}

export const ImportExport: React.FC = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: FeedbackType; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsLoading(true);
    setFeedback(null);

    try {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error(
          'This file is not a Chrome Spaces export. Choose a file made with Export Spaces.'
        );
      }
      const result: ImportResponse | undefined = await chrome.runtime.sendMessage({
        action: ActionTypes.IMPORT_SPACES,
        data,
      });
      if (!result) throw new Error('No response from Chrome Spaces');
      if ('error' in result) throw new Error(result.error);
      if (!result.success)
        throw new Error(result.errors[0]?.message || 'The file was not accepted');
      const { closed } = result.imported;
      setFeedback({
        type: 'success',
        message:
          closed === 0
            ? 'Nothing to import: you already have every space in this file'
            : `Imported ${closed} space${closed === 1 ? '' : 's'} into Recently Closed`,
      });
    } catch (error) {
      console.error('[ImportExport] Import failed:', error);
      setFeedback({
        type: 'error',
        message: `Import failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      });
    } finally {
      setIsLoading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleExport = async () => {
    setIsLoading(true);
    setFeedback(null);

    try {
      const response: ExportResponse | undefined = await chrome.runtime.sendMessage({
        action: ActionTypes.EXPORT_SPACES,
      });
      if (!response?.success) {
        throw new Error(response?.error || 'No response from Chrome Spaces');
      }
      await downloadJson(response.data, exportFilename());
      setFeedback({
        type: 'success',
        message: 'Spaces exported successfully',
      });
    } catch (error) {
      console.error('[ImportExport] Export failed:', error);
      setFeedback({
        type: 'error',
        message: `Export failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Container>
      <ButtonGroup>
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleImport}
          accept=".json"
          style={{ display: 'none' }}
          aria-label="Import spaces from file"
          data-testid="import-input"
        />
        <Button
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoading}
          aria-busy={isLoading}
        >
          {isLoading ? <LoadingIndicator /> : 'Import Spaces'}
        </Button>
        <Button onClick={handleExport} disabled={isLoading} aria-busy={isLoading}>
          {isLoading ? <LoadingIndicator /> : 'Export Spaces'}
        </Button>
      </ButtonGroup>

      {feedback && (
        <FeedbackMessage
          type={feedback.type}
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          data-testid="import-export-feedback"
        >
          {feedback.message}
        </FeedbackMessage>
      )}
    </Container>
  );
};

export default ImportExport;
