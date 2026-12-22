import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { Space } from '@/shared/types/Space';
import { ActionTypes } from '@/shared/constants';
import { ArrangeResult } from '@/shared/types/Services';
import { loadGeneralSettings } from '@/shared/settings';
import { RootState, AppDispatch } from '../store/types';
import {
  fetchSpaces,
  setCurrentWindow,
  setSearch,
  clearError,
  moveTabToSpace,
  moveTabToNewSpace
} from '../store/slices/spacesSlice';

// Import new components
import SearchInput from './SearchInput';
import UnifiedSpacesList, { SpaceAction } from './UnifiedSpacesList';
import ConfirmDialog from './ConfirmDialog';

// Import new hooks
import { useSpaceManagement } from '../hooks/useSpaceManagement';
import { useSpaceFiltering } from '../hooks/useSpaceFiltering';
import { useUnifiedPopupNavigation } from '../hooks/useUnifiedPopupNavigation';

// Import styles
import { popupStyles } from '../styles/UnifiedPopup.styles';

const UnifiedPopup: React.FC = () => {
  // Redux state and dispatch
  const dispatch = useDispatch<AppDispatch>();
  const {
    spaces,
    closedSpaces,
    currentWindowId,
    isLoading,
    error,
    searchQuery
  } = useSelector((state: RootState) => state.spaces);

  // State for auto-retry logic
  const [retryInitiated, setRetryInitiated] = useState(false);

  // State for active tab pinned status
  const [isActiveTabPinned, setIsActiveTabPinned] = useState(false);

  // State for error notifications
  const [moveError, setMoveError] = useState<string | null>(null);

  // Settings page: ask before deleting a closed space (on unless the user turned it off)
  const [confirmDeletion, setConfirmDeletion] = useState(true);

  // Result of the last Arrange windows press
  const [arrangeStatus, setArrangeStatus] = useState<string | null>(null);

  // Custom hooks for functionality
  const spaceManagement = useSpaceManagement();
  const spaceFiltering = useSpaceFiltering(spaces, closedSpaces, searchQuery, currentWindowId);

  // Keyboard navigation hook
  const navigation = useUnifiedPopupNavigation({
    filteredSpaces: spaceFiltering.filteredSpaces,
    filteredClosedSpaces: spaceFiltering.filteredClosedSpaces,
    editingSpaceId: spaceManagement.editingSpaceId,
    onSwitchToSpace: spaceManagement.handleSwitchToSpace,
    onRestoreSpace: spaceManagement.handleRestoreSpace,
    onStartEditing: spaceManagement.startEditing,
    onCancelEdit: spaceManagement.handleCancelEdit
  });

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Get display name for a space (custom name takes precedence)
  const getDisplayName = useCallback((space: Space): string => {
    return space.name;
  }, []);

  // Initialize data on mount
  useEffect(() => {
    const initializePopup = async () => {
      try {
        // Get current window
        const currentWindow = await chrome.windows.getCurrent();
        if (currentWindow.id) {
          dispatch(setCurrentWindow(currentWindow.id.toString()));
        }

        // Check if active tab is pinned
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        setIsActiveTabPinned(activeTab?.pinned ?? false);

        // Fetch all spaces data from background service
        await dispatch(fetchSpaces());
        console.log('UnifiedPopup fetched spaces');

        // CRITICAL FIX: Trigger background to synchronize state
        // After service worker suspension, the Chrome API may not immediately reflect
        // the current windows. Sending this message causes the background service to
        // explicitly synchronize its state with the current windows, ensuring spaces
        // are displayed correctly.
        try {
          console.log('[UnifiedPopup] Triggering background synchronization...');
          chrome.runtime.sendMessage({ type: 'SYNC_STATE' }).catch(() => {
            // Ignore errors - this is non-critical
          });
          console.log('[UnifiedPopup] Synchronization request sent');
        } catch (err) {
          console.warn('[UnifiedPopup] Sync request failed (non-critical):', err);
        }
      } catch (err) {
        console.error('Failed to initialize popup:', err);
      }
    };

    initializePopup();
    loadGeneralSettings().then(settings => setConfirmDeletion(settings.confirmDeletion));

    // Cleanup: Ensure any pending actions are flushed before unmount
    return () => {
      console.log('[UnifiedPopup] Unmounting - any onBlur handlers will have fired by now');
    };
  }, [dispatch]);

  // Auto-focus search input
  useEffect(() => {
    if (!isLoading && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isLoading]);

  // Auto-retry on error (e.g., timeout during service worker wake-up)
  // This handles the case where initialization takes longer than expected
  useEffect(() => {
    if (error && !retryInitiated) {
      console.log('[UnifiedPopup] Auto-retrying fetch after error:', error);
      const retryTimer = setTimeout(() => {
        console.log('[UnifiedPopup] Executing auto-retry');
        dispatch(fetchSpaces());
        setRetryInitiated(true);
      }, 3000);  // Wait 3 seconds before retrying

      return () => clearTimeout(retryTimer);
    }
  }, [error, retryInitiated, dispatch]);

  // Handle search input
  const handleSearchChange = useCallback((query: string) => {
    dispatch(setSearch(query));
    navigation.setSelectedIndex(0);
  }, [dispatch, navigation]);

  // Handle moving current tab to another space
  const handleMoveTabToExistingSpace = useCallback(async (targetWindowId: number) => {
    try {
      // Get the current active tab in the current window
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) {
        setMoveError('No active tab found');
        return;
      }

      const result = await dispatch(moveTabToSpace({ tabId: activeTab.id, targetWindowId }));
      if (result !== true) {
        setMoveError('Failed to move tab to space');
        return;
      }
      console.log(`Moved tab ${activeTab.id} to window ${targetWindowId}`);
      window.close();
    } catch (error) {
      console.error('Failed to move tab:', error);
      setMoveError('Failed to move tab to space');
    }
  }, [dispatch]);

  // Handle moving current tab to a new space
  const handleMoveTabToNewSpace = useCallback(async () => {
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) {
        setMoveError('No active tab found');
        return;
      }

      const result = await dispatch(moveTabToNewSpace({ tabId: activeTab.id }));
      if (!result?.success) {
        setMoveError('Failed to move tab to new space');
        return;
      }
      console.log(`Moved tab ${activeTab.id} to new space`);
      window.close();
    } catch (error) {
      console.error('Failed to move tab to new space:', error);
      setMoveError('Failed to move tab to new space');
    }
  }, [dispatch]);

  // Handle space actions through the space management hook
  const handleSpaceAction = useCallback((action: SpaceAction) => {
    switch (action.type) {
      case 'edit':
        if (action.space) {
          spaceManagement.startEditing(action.space);
        }
        break;
      case 'switch':
        if (action.windowId) {
          spaceManagement.handleSwitchToSpace(action.windowId);
        }
        break;
      case 'restore':
        if (action.space) {
          spaceManagement.handleRestoreSpace(action.space);
        }
        break;
      case 'delete':
        if (action.spaceId) {
          if (confirmDeletion) {
            spaceManagement.showDeleteConfirmation(action.spaceId);
          } else {
            spaceManagement.handleRemoveSpace(action.spaceId);
          }
        }
        break;
      case 'save':
        spaceManagement.handleSaveEdit();
        break;
      case 'cancel':
        spaceManagement.handleCancelEdit();
        break;
      case 'editNameChange':
        if (action.name !== undefined) {
          spaceManagement.handleEditNameChange(action.name);
        }
        break;
      case 'moveToNewSpace':
        handleMoveTabToNewSpace();
        break;
      case 'moveToExistingSpace':
        if (action.windowId) {
          handleMoveTabToExistingSpace(action.windowId);
        }
        break;
      default:
        console.warn('Unknown space action:', action);
    }
  }, [spaceManagement, confirmDeletion, handleMoveTabToNewSpace, handleMoveTabToExistingSpace]);

  const handleArrangeWindows = useCallback(async () => {
    try {
      const result: (ArrangeResult & { success: true }) | { success: false; error: string } | undefined =
        await chrome.runtime.sendMessage({ action: ActionTypes.ARRANGE_WINDOWS });
      if (!result?.success) throw new Error(result?.error || 'No response from Chrome Spaces');
      setArrangeStatus(describeArrangement(result));
    } catch (error) {
      console.error('[UnifiedPopup] Arrange windows failed:', error);
      setArrangeStatus("Couldn't arrange windows. Try again.");
    }
  }, []);

  // Handle confirmation dialogs
  const handleConfirmDelete = useCallback(() => {
    if (spaceManagement.showConfirmDelete) {
      spaceManagement.handleRemoveSpace(spaceManagement.showConfirmDelete);
    }
  }, [spaceManagement]);

  const handleCancelDelete = useCallback(() => {
    spaceManagement.hideDeleteConfirmation();
  }, [spaceManagement]);

  // The keyboard navigation is now handled by the navigation hook

  // Inject styles
  useEffect(() => {
    const styleElement = document.createElement('style');
    styleElement.textContent = popupStyles;
    document.head.appendChild(styleElement);
    
    return () => {
      document.head.removeChild(styleElement);
    };
  }, []);

  if (isLoading) {
    return (
      <div className="popup-container">
        <div className="loading">Loading spaces...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="popup-container">
        <div className="error">
          Error: {error}
          <button onClick={() => dispatch(clearError())}>Back to spaces</button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="popup-container"
      // The delete dialog handles its own keys.
      onKeyDown={spaceManagement.showConfirmDelete ? undefined : navigation.handleKeyDown}
      tabIndex={0}
    >
      <SearchInput
        ref={searchInputRef}
        value={searchQuery}
        onChange={handleSearchChange}
        autoFocus={!isLoading}
        onKeyDown={navigation.handleKeyDown}
      />

      <UnifiedSpacesList
        spaces={spaceFiltering.filteredSpaces}
        closedSpaces={spaceFiltering.filteredClosedSpaces}
        selectedIndex={navigation.selectedIndex}
        currentWindowId={currentWindowId}
        editingSpaceId={spaceManagement.editingSpaceId}
        editingName={spaceManagement.editingName}
        editingError={spaceManagement.editingError}
        showConfirmDelete={spaceManagement.showConfirmDelete}
        onSpaceAction={handleSpaceAction}
        getDisplayName={getDisplayName}
        isActiveTabPinned={isActiveTabPinned}
      />

      {moveError && (
        <div className="error-notification" data-testid="move-error-notification">
          {moveError}
          <button onClick={() => setMoveError(null)}>×</button>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!spaceManagement.showConfirmDelete}
        title="Delete Space"
        message="Permanently delete this space?"
        onConfirm={handleConfirmDelete}
        onCancel={handleCancelDelete}
        isDangerous={true}
      />

      <div className="popup-footer">
        <div className="help-text">
          Use ↑↓ to navigate, Enter to switch, F2 to rename, Esc to close
        </div>
        <button
          className="arrange-btn"
          onClick={handleArrangeWindows}
          data-testid="arrange-windows-btn"
        >
          Arrange windows
        </button>
      </div>
      {arrangeStatus && (
        <div className="arrange-status" role="status" data-testid="arrange-status">
          {arrangeStatus}
        </div>
      )}
    </div>
  );
};

function describeArrangement({ arranged, notArranged }: ArrangeResult): string {
  if (arranged === 0) return 'No windows to arrange';
  const tiled = `Arranged ${arranged} window${arranged === 1 ? '' : 's'}`;
  if (notArranged === 0) return tiled;
  return `${tiled}. ${notArranged} didn't fit and ${notArranged === 1 ? 'was' : 'were'} left as is.`;
}


export default UnifiedPopup; 