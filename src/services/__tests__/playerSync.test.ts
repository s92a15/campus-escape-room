import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdapter } from '../supabaseAdapter';
import { startPlayerSync } from '../playerSync';
import { localAdapter } from '../localAdapter';

const client = vi.hoisted(() => ({ channel: vi.fn(), removeChannel: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => client }));

function fakeChannel() {
  let notify: () => void;
  let status: (value: string) => void;
  return {
    on: vi.fn(function (this: unknown, _type: string, _filter: unknown, callback: () => void) {
      notify = callback;
      return this;
    }),
    subscribe: vi.fn((callback: (value: string) => void) => { status = callback; }),
    emit: () => notify(),
    changeStatus: (value: string) => status(value),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

async function setup() {
  const [blueprint] = await localAdapter.listBlueprints();
  const room = await localAdapter.createRoom({
    blueprintId: blueprint.id, playMode: 'TEAM', teamRule: 'PRESET_SELECT', presetTeamNames: ['隊伍'],
    allowSplitTeam: false, allowLateJoin: false,
  });
  const session = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: '同學' });
  const teammate = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: '隊友' });
  const channel = fakeChannel();
  client.channel.mockReturnValue(channel);
  client.removeChannel.mockResolvedValue('ok');
  const remote = createSupabaseAdapter('', '');
  const read = vi.fn(localAdapter.getPlayerState);
  const onState = vi.fn();
  const onError = vi.fn();
  const onInvalid = vi.fn();
  const sync = startPlayerSync({
    backend: { mode: remote.mode, getPlayerState: read, subscribeRoom: remote.subscribeRoom }, session, onState, onError, onInvalid,
  });
  await vi.advanceTimersByTimeAsync(0);
  return { ...sync, room, teammate, channel, read, onState, onError, onInvalid };
}

describe('player room sync', () => {
  it('bounds a sustained room-wide burst for 50 clients and still delivers the last change', async () => {
    const { onState, stop } = await setup();
    stop();
    const state = onState.mock.lastCall?.[0];
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    let score = 0;
    const read = vi.fn(async () => ({ ...state, totalScore: score }));
    const clients = Array.from({ length: 50 }, (_, index) => {
      const channel = fakeChannel();
      client.channel.mockReturnValueOnce(channel);
      const remote = createSupabaseAdapter('', '');
      const render = vi.fn();
      const sync = startPlayerSync({
        backend: { mode: remote.mode, getPlayerState: read, subscribeRoom: remote.subscribeRoom },
        session: { roomId: state.room.id, sessionToken: `player-${index}` },
        onState: render, onError: vi.fn(), onInvalid: vi.fn(),
      });
      return { ...sync, render, channel };
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(50);
    read.mockClear();
    for (let event = 1; event <= 50; event++) {
      score = event;
      for (const player of clients) player.channel.emit();
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(clients.every(player => player.render.mock.lastCall?.[0].totalScore > 0)).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    for (const player of clients) {
      expect(player.render.mock.lastCall?.[0].totalScore).toBe(50);
      player.stop();
    }
    expect(read).toHaveBeenCalledTimes(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('merges 50 notifications, resets idle polling, and gives a manual refresh priority', async () => {
    const { channel, read, refresh, stop } = await setup();
    await vi.advanceTimersByTimeAsync(29000);
    for (let index = 0; index < 50; index++) channel.emit();
    await vi.advanceTimersByTimeAsync(149);
    expect(read).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(251);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(15000);
    expect(read).toHaveBeenCalledTimes(2);
    channel.emit();
    await refresh();
    await vi.advanceTimersByTimeAsync(400);
    expect(read).toHaveBeenCalledTimes(3);
    stop();
  });

  it('skips background notifications and polling until the tab becomes visible', async () => {
    const { channel, read, stop } = await setup();
    Object.assign(document, { visibilityState: 'hidden' });
    channel.emit();
    await vi.advanceTimersByTimeAsync(60000);
    expect(read).toHaveBeenCalledOnce();
    Object.assign(document, { visibilityState: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    stop();
  });

  it('does not treat a late null response from a timed-out request as invalidation', async () => {
    const { channel, read, onState, onInvalid, onError, stop } = await setup();
    let late!: () => void;
    read.mockReturnValueOnce(new Promise(resolve => { late = () => resolve(null); }));
    channel.emit();
    await vi.advanceTimersToNextTimerAsync();
    await vi.advanceTimersByTimeAsync(16000);
    late();
    await vi.advanceTimersByTimeAsync(0);
    expect(onInvalid).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
    expect(onState).toHaveBeenCalledTimes(2);
    stop();
  });

  it('backs off failed reads without dropping the last state and cancels retries on exit', async () => {
    const { channel, read, onState, onInvalid, onError, stop } = await setup();
    read.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('503'));
    channel.emit();
    await vi.advanceTimersToNextTimerAsync();
    await vi.advanceTimersByTimeAsync(999);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(read).toHaveBeenCalledTimes(3);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onState).toHaveBeenCalledOnce();
    expect(onInvalid).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onState).toHaveBeenCalledTimes(2);
    read.mockRejectedValueOnce(new Error('offline'));
    channel.emit();
    await vi.advanceTimersToNextTimerAsync();
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('refreshes from the player RPC on room notifications, including teammate changes', async () => {
    const { room, channel, teammate, onState, stop } = await setup();
    expect(client.channel).toHaveBeenCalledWith(`player-room:${room.id}`);
    expect(channel.on).toHaveBeenCalledOnce();
    expect(channel.on).toHaveBeenCalledWith('broadcast', { event: 'changed' }, expect.any(Function));
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ room: expect.objectContaining({ status: 'WAITING' }) }));
    for (const status of ['PLAYING', 'PAUSED', 'PLAYING'] as const) {
      await localAdapter.updateRoomStatus(room.id, status);
      channel.emit();
      await vi.advanceTimersByTimeAsync(400);
      expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ room: expect.objectContaining({ status }) }));
    }
    await localAdapter.sendBroadcast(room.id, '集合');
    channel.emit();
    await vi.advanceTimersByTimeAsync(400);
    expect(onState.mock.lastCall?.[0].broadcasts[0].content).toBe('集合');
    await localAdapter.selectStage(room.id, teammate.sessionToken, room.blueprintSnapshot.stages[0].id);
    channel.emit();
    await vi.advanceTimersByTimeAsync(400);
    expect(onState.mock.lastCall?.[0].stages[0].status).toBe('NAVIGATING');
    stop();
    expect(client.removeChannel).toHaveBeenCalledWith(channel);
  });

  it('recovers after transient errors, resubscribes, catches up on focus/online and polls without events', async () => {
    const { channel, read, onState, onInvalid, onError, stop } = await setup();
    read.mockRejectedValueOnce(new Error('offline'));
    channel.emit();
    await vi.advanceTimersByTimeAsync(400);
    expect(onError).toHaveBeenCalledOnce();
    expect(onInvalid).not.toHaveBeenCalled();
    const next = fakeChannel();
    client.channel.mockReturnValue(next);
    channel.changeStatus('CLOSED');
    expect(onError).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.channel).toHaveBeenCalledTimes(2);
    const beforeReconnect = onState.mock.calls.length;
    next.changeStatus('SUBSCRIBED');
    await vi.advanceTimersByTimeAsync(400);
    expect(onState).toHaveBeenCalledTimes(beforeReconnect + 1);
    for (const event of ['focus', 'online', 'visibilitychange']) {
      read.mockClear();
      (event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event));
      await vi.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledOnce();
    }
    read.mockClear();
    await vi.advanceTimersByTimeAsync(40000);
    expect(read).toHaveBeenCalledOnce();
    next.changeStatus('CHANNEL_ERROR');
    stop();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    next.emit();
    await vi.advanceTimersByTimeAsync(60000);
    expect(read).toHaveBeenCalledOnce();
    expect(client.channel).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a submitted action pending until the queued post-action snapshot arrives', async () => {
    const { channel, read, onState, refresh, stop } = await setup();
    const previous = onState.mock.lastCall?.[0];
    let finishOld!: () => void;
    let finishNew!: () => void;
    read.mockReturnValueOnce(new Promise(resolve => { finishOld = () => resolve(previous); }))
      .mockReturnValueOnce(new Promise(resolve => { finishNew = () => resolve({ ...previous, totalScore: 120 }); }));
    channel.emit();
    await vi.advanceTimersByTimeAsync(400);
    const enableSubmit = vi.fn();
    const action = Promise.resolve(refresh()).then(enableSubmit);
    finishOld();
    await vi.advanceTimersByTimeAsync(0);
    expect(enableSubmit).not.toHaveBeenCalled();
    finishNew();
    await action;
    expect(onState.mock.lastCall?.[0].totalScore).toBe(120);
    expect(enableSubmit).toHaveBeenCalledOnce();
    stop();
  });

  it('coalesces a burst while reading and catches the latest room status without waiting for polling', async () => {
    const { room, channel, read, onState, stop } = await setup();
    const previous = onState.mock.lastCall?.[0];
    let complete!: () => void;
    read.mockReturnValueOnce(new Promise(resolve => { complete = () => resolve(previous); }));
    channel.emit();
    await vi.advanceTimersByTimeAsync(400);
    await localAdapter.updateRoomStatus(room.id, 'PLAYING');
    channel.emit();
    channel.emit();
    await vi.advanceTimersByTimeAsync(400);
    expect(read).toHaveBeenCalledTimes(2);
    complete();
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(3);
    expect(onState.mock.lastCall?.[0].room.status).toBe('PLAYING');
    stop();
  });

  it('cancels an in-flight read and ignores results after leaving', async () => {
    const { channel, read, onInvalid, refresh, stop } = await setup();
    let resolveRead!: (value: null) => void;
    read.mockReturnValueOnce(new Promise(resolve => { resolveRead = resolve; }));
    channel.emit();
    await vi.advanceTimersByTimeAsync(400);
    channel.emit();
    channel.emit();
    const pending = refresh();
    expect(read).toHaveBeenCalledTimes(2);
    stop();
    await pending;
    expect(read.mock.lastCall?.[2]?.aborted).toBe(true);
    resolveRead(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(onInvalid).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('stops polling when the server confirms the player is gone', async () => {
    const { channel, read, onInvalid } = await setup();
    read.mockResolvedValueOnce(null);
    channel.emit();
    await vi.advanceTimersByTimeAsync(60000);
    expect(onInvalid).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
