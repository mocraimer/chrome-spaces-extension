import styled from 'styled-components';

export const SettingsContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1rem;
`;

export const SettingItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.25rem;

  label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
  }

  input[type="checkbox"] {
    width: 1.2rem;
    height: 1.2rem;
    cursor: pointer;
    accent-color: var(--primary-color);
  }
`;

export const SettingHint = styled.p`
  margin: 0 0 0 1.7rem;
  color: var(--text-secondary);
  font-size: 0.875rem;
`;

export const SettingsError = styled.p`
  padding: 0.75rem;
  border-radius: 4px;
  background-color: var(--error-background);
  color: var(--error-text);
`;

export const SettingsHeading = styled.h2`
  margin-bottom: 1rem;
  font-size: 1.25rem;
  font-weight: 600;
`;

export const SettingsSection = styled.div`
  margin-top: 2rem;
  padding-top: 1.5rem;
  border-top: 1px solid var(--border-color);

  p {
    margin-bottom: 1rem;
    color: var(--text-secondary);
    font-size: 0.9rem;
  }
`;

export const ShortcutsButton = styled.button`
  padding: 0.5rem 1rem;
  background-color: var(--primary-color);
  color: var(--on-primary);
  border: none;
  border-radius: 4px;
  font-size: 0.9rem;
  cursor: pointer;
  transition: background-color 0.2s ease;

  &:hover,
  &:active {
    background-color: var(--primary-color-dark);
  }
`;
