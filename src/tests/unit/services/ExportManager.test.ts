import { ExportManager } from '../../../background/services/export/ExportManager';
import { Space, SpaceState } from '../../../shared/types/Space';
import { createMockSpace } from '../../mocks/mockTypes';

describe('ExportManager', () => {
  let exportManager: ExportManager;
  let mockStateManager: {
    getState: jest.Mock;
  };

  const mockSpace: Space = createMockSpace('space-1', 'Test Space', {
    urls: ['https://example.com'],
    named: true
  });

  const mockState: SpaceState = {
    spaces: { 'space-1': mockSpace },
    closedSpaces: { 'space-2': createMockSpace('space-2', 'Test Space') },
    currentWindowId: null,
    isLoading: false,
    error: null
  };

  beforeEach(() => {
    mockStateManager = {
      getState: jest.fn()
    };

    mockStateManager.getState.mockReturnValue(mockState);

    exportManager = new ExportManager(mockStateManager);
  });

  describe('exportSpaces', () => {
    it('should export both active and closed spaces by default', async () => {
      // Act
      const result = await exportManager.exportSpaces();

      // Assert
      expect(result.spaces.active).toHaveProperty('space-1');
      expect(result.spaces.closed).toHaveProperty('space-2');
      expect(result.version).toBe('1.0.0');
      expect(result.metadata.exportedBy).toBe('Chrome Spaces Extension');
    });

    it('should respect includeActive option', async () => {
      // Act
      const result = await exportManager.exportSpaces({ includeActive: false });

      // Assert
      expect(result.spaces.active).toEqual({});
      expect(result.spaces.closed).toHaveProperty('space-2');
    });

    it('should respect includeClosed option', async () => {
      // Act
      const result = await exportManager.exportSpaces({ includeClosed: false });

      // Assert
      expect(result.spaces.active).toHaveProperty('space-1');
      expect(result.spaces.closed).toEqual({});
    });

    it('should include description in metadata when provided', async () => {
      // Act
      const result = await exportManager.exportSpaces({
        description: 'Test export'
      });

      // Assert
      expect(result.metadata.description).toBe('Test export');
    });

    it('should filter out invalid spaces', async () => {
      // Arrange
      const invalidSpace = {
        ...mockSpace,
        urls: 'not-an-array' as any
      };
      mockStateManager.getState.mockReturnValue({
        ...mockState,
        spaces: { 'space-1': invalidSpace }
      });

      // Act
      const result = await exportManager.exportSpaces();

      // Assert
      expect(result.spaces.active).toEqual({});
    });

    it('should sanitize spaces during export', async () => {
      // Arrange
      const spaceWithEmptyUrls = {
        ...mockSpace,
        urls: ['https://example.com', '', '  ', 'https://valid.com']
      };
      mockStateManager.getState.mockReturnValue({
        ...mockState,
        spaces: { 'space-1': spaceWithEmptyUrls }
      });

      // Act
      const result = await exportManager.exportSpaces();

      // Assert
      expect(result.spaces.active['space-1'].urls).toEqual([
        'https://example.com',
        'https://valid.com'
      ]);
    });
  });
});
