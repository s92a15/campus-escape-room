import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSeedBlueprint, createSeedDemoRoom } from '../../data/seedBlueprint';
import type { BackendAdapter, HostConsoleState } from '../../types/domain';
import { startHostSync } from '../hostSync';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function fixture() {
  const state = { ...createSeedDemoRoom(createSeedBlueprint()), leaderboard: [], eventLogs: [] };
  const read = vi.fn<BackendAdapter['getHostConsoleState']>().mockResolvedValue(state);
  const unsubscribe = vi.fn();
  const subscribeRoom = vi.fn<BackendAdapter['subscribeRoom']>().mockReturnValue(unsubscribe);
  const onState = vi.fn();
  const onError = vi.fn();
  const sync = startHostSync({ backend: { getHostConsoleState: read, subscribeRoom }, roomId: state.room.id, onState, onError });
  const changed = subscribeRoom.mock.calls[0][1];
  return { state, read, changed, unsubscribe, onState, onError, ...sync };
}

it('bounds continuous notifications, gives manual refresh priority and preserves the fallback poll', async () => {
  const { changed, read, refresh, stop } = fixture();
  for (let event = 0; event < 30; event++) {
    changed();
    await vi.advanceTimersByTimeAsync(10);
  }
  expect(read).toHaveBeenCalledTimes(3);
  changed();
  await refresh();
  expect(read).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(29700);
  expect(read).toHaveBeenCalledTimes(5);
  stop();
});

it('serializes slow reads, folds changes into one trailing read and recovers from errors', async () => {
  const { changed, read, refresh, stop, onError, onState } = fixture();
  await vi.advanceTimersByTimeAsync(0);
  let fail!: (error: Error) => void;
  read.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject; }));
  const slow = refresh();
  for (let event = 0; event < 10; event++) {
    changed();
    await vi.advanceTimersByTimeAsync(200);
  }
  expect(read).toHaveBeenCalledTimes(2);
  const manual = refresh();
  fail(new Error('offline'));
  await Promise.all([slow, manual]);
  expect(read).toHaveBeenCalledTimes(3);
  expect(onError).toHaveBeenCalledOnce();
  expect(onState).toHaveBeenCalledTimes(2);
  stop();
});

it('does not publish late results or run timers after leaving a room', async () => {
  const { changed, read, refresh, stop, onState, unsubscribe, state } = fixture();
  await vi.advanceTimersByTimeAsync(0);
  let finish!: (state: HostConsoleState) => void;
  read.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const slow = refresh();
  changed();
  stop();
  finish(state);
  await slow;
  changed();
  await vi.advanceTimersByTimeAsync(60000);
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(onState).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledTimes(2);
});
