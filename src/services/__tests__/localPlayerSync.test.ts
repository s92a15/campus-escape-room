import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerSessionState } from '../../types/domain';
import { localAdapter as host } from '../localAdapter';
import { startPlayerSync } from '../playerSync';

let sync: ReturnType<typeof startPlayerSync>;

afterEach(() => {
  sync?.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openRoom() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  const store = new Map<string, string>();
  let storageEvent: Event;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem(key: string, newValue: string) {
      const oldValue = store.get(key) ?? null;
      store.set(key, newValue);
      storageEvent = Object.assign(new Event('storage'), { key, oldValue, newValue, storageArea: localStorage });
    },
  });
  const [blueprint] = await host.listBlueprints();
  const room = await host.createRoom({
    blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowSplitTeam: false, allowLateJoin: false, requireClassSeat: false,
  });
  const session = await host.joinRoom({ roomCode: room.roomCode, displayName: '玩家' });

  vi.resetModules();
  const { localAdapter: player } = await import('../localAdapter');
  const onState = vi.fn<(state: PlayerSessionState) => void>();
  sync = startPlayerSync({ backend: player, session, onState, onError: vi.fn(), onInvalid: vi.fn() });
  const latest = () => onState.mock.lastCall?.[0];
  await Promise.resolve();
  expect(latest()?.room.status).toBe('WAITING');
  return { room, latest, onState, waiting: new Map(store), deliverStorage: () => window.dispatchEvent(storageEvent) };
}

describe('local player in a separate tab', () => {
  it('receives the host start via BroadcastChannel without focus or a storage event', async () => {
    const { room, latest, onState, deliverStorage } = await openRoom();
    await host.updateRoomStatus(room.id, 'PLAYING');
    await vi.waitFor(() => expect(latest()?.room.status).toBe('PLAYING'));
    deliverStorage();
    await Promise.resolve();
    expect(onState).toHaveBeenCalledTimes(2);
  });

  it('recovers when both BroadcastChannel and focus see the old storage snapshot', async () => {
    const { room, latest, waiting, deliverStorage } = await openRoom();
    await host.updateRoomStatus(room.id, 'PLAYING');
    const read = vi.spyOn(localStorage, 'getItem').mockImplementation(key => waiting.get(key) ?? null);
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();
    expect(latest()?.room.status).toBe('WAITING');
    read.mockRestore();
    deliverStorage();
    await Promise.resolve();
    expect(latest()?.room.status).toBe('PLAYING');
  });

  it('tracks start, pause, announcements and resume via storage without BroadcastChannel', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.useFakeTimers();
    const { room, latest, onState, deliverStorage } = await openRoom();
    for (const status of ['PLAYING', 'PAUSED'] as const) {
      await host.updateRoomStatus(room.id, status);
      deliverStorage();
      await vi.advanceTimersByTimeAsync(0);
      expect.soft(latest()?.room.status).toBe(status);
    }
    await host.sendBroadcast(room.id, '請集合');
    deliverStorage();
    await vi.advanceTimersByTimeAsync(0);
    expect.soft(latest()?.broadcasts[0]?.content).toBe('請集合');
    await host.updateRoomStatus(room.id, 'PLAYING');
    deliverStorage();
    await vi.advanceTimersByTimeAsync(0);
    expect(latest()?.room.status).toBe('PLAYING');

    sync.stop();
    onState.mockClear();
    await host.updateRoomStatus(room.id, 'PAUSED');
    deliverStorage();
    await vi.advanceTimersByTimeAsync(30000);
    expect(onState).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('catches up on focus when no cross-tab notification arrives', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const { room, latest } = await openRoom();
    await host.updateRoomStatus(room.id, 'PLAYING');
    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();
    expect(latest()?.room.status).toBe('PLAYING');
  });

  it('leaves the lobby within eight visible seconds even if both notifications are lost', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.useFakeTimers();
    const { room, latest, onState } = await openRoom();
    await host.updateRoomStatus(room.id, 'PLAYING');
    await vi.advanceTimersByTimeAsync(8000);
    expect(latest()?.room.status).toBe('PLAYING');
    expect(onState).toHaveBeenCalledTimes(2);

    Object.assign(document, { visibilityState: 'hidden' });
    await host.updateRoomStatus(room.id, 'PAUSED');
    await vi.advanceTimersByTimeAsync(30000);
    expect(onState).toHaveBeenCalledTimes(2);
    Object.assign(document, { visibilityState: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(latest()?.room.status).toBe('PAUSED');
  });
});
