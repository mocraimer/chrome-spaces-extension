import { SpaceImportExportService } from '@/background/services/SpaceImportExportService';
import type { StateManager } from '@/background/services/StateManager';
import type { Space } from '@/shared/types/Space';
import { createMockSpace } from '../../mocks/mockTypes';
import { installFakeBrowser } from '../../mocks/fakeBrowser';

describe('SpaceImportExportService', () => {
  let open: Record<string, Space>;
  let closed: Record<string, Space>;
  let service: SpaceImportExportService;

  beforeEach(() => {
    installFakeBrowser();
    open = {
      work: createMockSpace('work', 'Work', {
        named: true,
        urls: ['https://work.example/'],
        windowId: 7,
      }),
    };
    closed = {
      trip: createMockSpace('trip', 'Trip', {
        named: true,
        isActive: false,
        windowId: 8,
        sourceWindowId: '8',
        urls: ['https://trip.example/a', 'https://trip.example/b'],
      }),
      recipes: createMockSpace('recipes', 'Recipes', { named: true, isActive: false }),
    };
    service = new SpaceImportExportService({
      getAllSpaces: () => open,
      getClosedSpaces: () => closed,
      addClosedSpace: async (space: Space) => {
        closed = { ...closed, [space.id]: space };
      },
    } as unknown as StateManager);
  });

  it('exports every open and closed space with its name and URLs', async () => {
    const { spaces } = await service.getExportData();
    expect(spaces.active.work).toMatchObject({ name: 'Work', urls: ['https://work.example/'] });
    expect(spaces.closed.trip).toMatchObject({
      name: 'Trip',
      urls: ['https://trip.example/a', 'https://trip.example/b'],
    });
    expect(Object.keys(spaces.closed)).toEqual(['trip', 'recipes']);
  });

  it('imports back only the space that is missing, without its old window', async () => {
    const file = JSON.parse(JSON.stringify(await service.getExportData()));
    delete closed.trip;
    closed.recipes = { ...closed.recipes, name: 'Recipes, renamed since' };

    expect(await service.importSpaces(file)).toMatchObject({
      success: true,
      imported: { closed: 1 },
    });

    expect(closed.trip).toMatchObject({
      name: 'Trip',
      named: true,
      isActive: false,
      urls: ['https://trip.example/a', 'https://trip.example/b'],
    });
    expect(closed.trip.windowId).toBeUndefined();
    expect(closed.trip.sourceWindowId).toBeUndefined();
    expect(closed.recipes.name).toBe('Recipes, renamed since');
    expect(closed.work).toBeUndefined();
  });

  it('never adds a closed copy of an open space, even under another key', async () => {
    const file = await service.getExportData();
    file.spaces.closed = { renamedKey: open.work };
    expect(await service.importSpaces(file)).toMatchObject({
      success: true,
      imported: { closed: 0 },
    });
    expect(Object.keys(closed)).toEqual(['trip', 'recipes']);
  });

  it.each([
    ['something that is not an export', { hello: 'world' }],
    [
      'a space without tabs',
      {
        version: '1.0.0',
        timestamp: 1,
        metadata: { exportedBy: 'x' },
        spaces: { active: {}, closed: { bad: { id: 'bad', name: 'Bad' } } },
      },
    ],
    [
      'a space whose name is not text',
      {
        version: '1.0.0',
        timestamp: 1,
        metadata: { exportedBy: 'x' },
        spaces: {
          active: {},
          closed: { bad: { id: 'bad', name: 5, urls: [], lastModified: 1, version: 1 } },
        },
      },
    ],
  ])('rejects %s and changes nothing', async (_label, data) => {
    const result = await service.importSpaces(data);
    expect(result.success).toBe(false);
    expect(result.errors[0].message).toBeTruthy();
    expect(Object.keys(closed)).toEqual(['trip', 'recipes']);
  });
});
