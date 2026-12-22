import spacesReducer, { removeClosedSpace } from '@/popup/store/slices/spacesSlice';

describe('deleting a closed space from the popup', () => {
  const trip = { id: 'trip', name: 'Trip', urls: [], isActive: false };

  async function removeWith(response: unknown) {
    chrome.runtime.sendMessage = jest.fn().mockResolvedValue(response) as never;
    const initial = spacesReducer(undefined, { type: 'init' });
    let state = { ...initial, closedSpaces: { trip } } as unknown as typeof initial;
    const dispatch = (action: never) => {
      state = spacesReducer(state, action);
      return action;
    };
    await Promise.resolve(
      removeClosedSpace('trip')(dispatch as never, (() => ({})) as never)
    ).catch(() => undefined);
    return state;
  }

  it('removes it once the background deleted it', async () => {
    expect((await removeWith({ success: true })).closedSpaces).toEqual({});
  });

  it('keeps it and shows an error when the background could not', async () => {
    const state = await removeWith({ success: false, error: 'disk full' });
    expect(state.closedSpaces).toEqual({ trip });
    expect(state.error).toBe('Could not delete the space. Try again.');
  });
});
