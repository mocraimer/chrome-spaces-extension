import { SETTINGS_KEY } from './constants';

/** The Settings page's checkboxes, read by the popup and the background. */
export interface GeneralSettings {
  /** Reopen the named spaces that were open when Chrome last closed. */
  autoRestore: boolean;
  /** Also keep unnamed windows in Recently Closed. Named spaces are always kept. */
  saveOnClose: boolean;
  /** Ask before permanently deleting a closed space. */
  confirmDeletion: boolean;
}

export const DEFAULT_GENERAL_SETTINGS: Readonly<GeneralSettings> = {
  autoRestore: false,
  saveOnClose: false,
  confirmDeletion: true,
};

/** Keeps each valid boolean and falls back to the default for anything else. */
export function parseGeneralSettings(stored: unknown): GeneralSettings {
  const general =
    stored && typeof stored === 'object' ? (stored as { general?: unknown }).general : undefined;
  const values = general && typeof general === 'object' ? (general as Record<string, unknown>) : {};
  const pick = (key: keyof GeneralSettings) =>
    typeof values[key] === 'boolean' ? (values[key] as boolean) : DEFAULT_GENERAL_SETTINGS[key];
  return {
    autoRestore: pick('autoRestore'),
    saveOnClose: pick('saveOnClose'),
    confirmDeletion: pick('confirmDeletion'),
  };
}

export async function loadGeneralSettings(): Promise<GeneralSettings> {
  try {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    return parseGeneralSettings(stored?.[SETTINGS_KEY]);
  } catch (error) {
    console.warn('[Settings] Could not read settings; using defaults:', error);
    return { ...DEFAULT_GENERAL_SETTINGS };
  }
}

export async function saveGeneralSettings(general: GeneralSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: { general } });
}
