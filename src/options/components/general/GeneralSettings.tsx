import React, { useEffect, useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { RootState } from '../../store';
import { updateGeneralSettings } from '../../store/slices/settingsSlice';
import {
  GeneralSettings as Settings,
  loadGeneralSettings,
  saveGeneralSettings,
} from '@/shared/settings';
import {
  SettingsContainer,
  SettingItem,
  SettingHint,
  SettingsHeading,
  SettingsSection,
  SettingsError,
  ShortcutsButton,
} from './GeneralSettings.styles';

const OPTIONS: Array<{ key: keyof Settings; label: string; hint: string }> = [
  {
    key: 'autoRestore',
    label: 'Auto-restore spaces when Chrome starts',
    hint: 'Reopens the named spaces that were open when Chrome closed. Spaces you closed yourself stay closed.',
  },
  {
    key: 'saveOnClose',
    label: 'Save spaces on window close',
    hint: 'Named spaces are always kept. Turn this on to also keep unnamed windows in Recently Closed (up to 10).',
  },
  {
    key: 'confirmDeletion',
    label: 'Confirm before deleting spaces',
    hint: 'Asks before a closed space is deleted for good.',
  },
];

const GeneralSettings: React.FC = () => {
  const dispatch = useDispatch();
  const { autoRestore, saveOnClose, confirmDeletion } = useSelector(
    (state: RootState) => state.settings.general
  );
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settings: Settings = { autoRestore, saveOnClose, confirmDeletion };

  useEffect(() => {
    loadGeneralSettings().then(saved => {
      dispatch(updateGeneralSettings(saved));
      setLoaded(true);
    });
  }, [dispatch]);

  const handleToggleChange = async (key: keyof Settings) => {
    const next = { ...settings, [key]: !settings[key] };
    dispatch(updateGeneralSettings(next));
    try {
      await saveGeneralSettings(next);
      setError(null);
    } catch (cause) {
      console.error('[Settings] Could not save settings:', cause);
      dispatch(updateGeneralSettings(settings));
      setError('Could not save this setting. Please try again.');
    }
  };

  const openShortcutsSettings = () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  };

  return (
    <SettingsContainer>
      <SettingsHeading id="general-settings-heading">General Settings</SettingsHeading>
      {OPTIONS.map(({ key, label, hint }) => (
        <SettingItem key={key}>
          <label>
            <input
              type="checkbox"
              checked={settings[key]}
              disabled={!loaded}
              onChange={() => handleToggleChange(key)}
              aria-describedby={`${key}-hint`}
              data-testid={`setting-${key}`}
            />
            {label}
          </label>
          <SettingHint id={`${key}-hint`}>{hint}</SettingHint>
        </SettingItem>
      ))}
      {error && <SettingsError role="alert">{error}</SettingsError>}

      <SettingsSection>
        <SettingsHeading>Keyboard Shortcuts</SettingsHeading>
        <p>
          Customize keyboard shortcuts for opening the popup, switching between spaces and arranging
          windows.
        </p>
        <ShortcutsButton onClick={openShortcutsSettings}>Customize Shortcuts</ShortcutsButton>
      </SettingsSection>
    </SettingsContainer>
  );
};

export default GeneralSettings;
