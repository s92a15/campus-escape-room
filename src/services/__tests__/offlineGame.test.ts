import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computeRemainingSeconds } from '../../lib/gameLogic';
import { localAdapter } from '../localAdapter';
import { restoreGame, startOfflineGame, type GameUpdate } from '../offlineGame';

let game: ReturnType<typeof startOfflineGame>;
const network = { onLine: true };
beforeEach(() => {
  network.onLine = true;
  vi.stubGlobal('navigator', network);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});

afterEach(() => {
  game?.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function createGame(mode: 'local' | 'supabase' = 'local') {
  const [blueprint] = await localAdapter.listBlueprints();
  const [first, second] = blueprint.stages;
  await localAdapter.saveBlueprint({ ...blueprint, orderMode: 'SEQUENTIAL', stages: [first, second],
    props: blueprint.props.filter(prop => [first.id, second.id].includes(prop.stageId)), hasFinalStage: false });
  const room = await localAdapter.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowSplitTeam: false, allowLateJoin: true });
  const session = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: '小樹' });
  await localAdapter.updateRoomStatus(room.id, 'PLAYING');
  const sent = vi.fn(localAdapter.syncPlayEvent);
  const backend = { ...localAdapter, mode, syncPlayEvent: sent, subscribeRoom: () => () => {}, getOfflineKit: vi.fn(localAdapter.getOfflineKit) };
  const render = vi.fn<(update: GameUpdate) => void>();
  const open = () => startOfflineGame(backend, session, render, vi.fn());
  const latest = () => render.mock.lastCall?.[0];
  return { room, first, second, session, render, open, sent, latest, backend };
}

async function start() {
  const fixture = await createGame();
  const { open, latest, first } = fixture;
  game = open();
  await vi.waitFor(() => expect(latest()?.connection).toBe('synced'));
  network.onLine = false;
  window.dispatchEvent(new Event('offline'));
  await game.dispatch({ type: 'select', stageId: first.id });
  await game.dispatch({ type: 'arrive', stageId: first.id, proof: { selfConfirm: true } });
  return fixture;
}

it('shows the first state and subsequent changes without waiting for the offline kit', async () => {
  const { room, session, open, latest, backend } = await createGame('supabase');
  let finish!: () => void;
  const kit = await localAdapter.getOfflineKit(session);
  backend.getOfflineKit.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(kit); }));
  game = open();
  await vi.waitFor(() => expect(backend.getOfflineKit).toHaveBeenCalledOnce());
  expect(latest()?.connection).toBe('preparing');
  await localAdapter.updateRoomStatus(room.id, 'PAUSED');
  await game.refresh();
  expect(latest()?.state.room.status).toBe('PAUSED');
  expect(backend.getOfflineKit).toHaveBeenCalledOnce();
  finish();
  await vi.waitFor(() => expect(latest()?.connection).toBe('synced'));
  expect(restoreGame(session)?.state.room.status).toBe('PAUSED');
});

it('does not refetch the state to retry a failed kit or save a late kit after invalidation', async () => {
  const { open, backend, latest, session } = await createGame('supabase');
  const read = vi.spyOn(backend, 'getPlayerState');
  backend.getOfflineKit.mockRejectedValueOnce(new Error('unavailable'));
  game = open();
  await vi.waitFor(() => expect(latest()?.connection).toBe('preparing'));
  await game.refresh();
  expect(backend.getOfflineKit).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledTimes(2);
  game.stop();
  let finish!: () => void;
  const kit = await localAdapter.getOfflineKit(session);
  backend.getOfflineKit.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(kit); }));
  game = open();
  await vi.waitFor(() => expect(backend.getOfflineKit).toHaveBeenCalledTimes(2));
  const signal = backend.getOfflineKit.mock.lastCall?.[1];
  read.mockResolvedValueOnce(null);
  await game.refresh();
  expect(signal?.aborted).toBe(true);
  finish();
  await Promise.resolve();
  expect(restoreGame(session)).toBeNull();
});

it('restores the puzzle on offline reload, keeps time and unlocks the next stage before uploading in order', async () => {
  const { first, second, room, session, sent, open, latest, render } = await start();
  const hint = first.puzzleHints[0];
  await game.dispatch({ type: 'hint', stageId: first.id, hintId: hint.id, kind: 'puzzle' });
  const before = restoreGame(session);
  expect(before?.kit?.[0]).not.toHaveProperty('acceptedAnswers');
  expect(before?.kit?.[1]).not.toHaveProperty('arrivalCode');
  game.stop();
  render.mockClear();
  game = open();
  const restored = latest();
  if (!restored) throw new Error('沒有還原遊戲畫面');
  expect(restored.state.stages[0]).toMatchObject({ status: 'SOLVING', questionContent: first.questionContent });
  expect(restored.state.stages[0].puzzleHints[0].content).toBe(hint.content);
  expect(computeRemainingSeconds(restored.state.room, Date.parse(room.createdAt) + 61000)).toBeLessThan(room.timeLimitSec - 58);
  await game.dispatch({ type: 'answer', stageId: first.id, submitted: first.acceptedAnswers });
  expect(latest()?.state.stages[1].status).toBe('AVAILABLE');
  expect(latest()?.state.totalScore).toBe(first.baseScore + first.firstBloodBonus - hint.penaltyPoints);
  await game.dispatch({ type: 'select', stageId: second.id });
  const arrive = (locationCode: string) => game.dispatch({ type: 'arrive', stageId: second.id, proof: { locationCode } });
  expect((await arrive('wrong')).ok).toBe(false);
  expect((await arrive(second.arrivalCode)).ok).toBe(true);
  expect(sent).not.toHaveBeenCalled();
  const queue = restoreGame(session)?.events ?? [];
  expect(new Set(queue.map(item => item.id)).size).toBe(7);
  expect(queue.every(item => item.at > 0)).toBe(true);
  network.onLine = true;
  window.dispatchEvent(new Event('online'));
  await vi.waitFor(() => expect(latest()?.connection).toBe('synced'));
  expect(sent.mock.calls.map(([, event]) => event.action.type)).toEqual(['select', 'arrive', 'hint', 'answer', 'select', 'arrive', 'arrive']);
  expect(restoreGame(session)?.events).toEqual([]);
  expect(latest()?.state.totalScore).toBe(first.baseScore + first.firstBloodBonus - hint.penaltyPoints);
  const host = await localAdapter.getHostConsoleState(room.id);
  expect(host.leaderboard[0].totalScore).toBe(first.baseScore - hint.penaltyPoints + first.firstBloodBonus);
  expect(host.progress.find(row => row.stageId === second.id)?.status).toBe('SOLVING');
});

it('waits for the scoring read even with an older refresh in flight and a competing first clear', async () => {
  const { first, room, session, latest, render, backend } = await start();
  network.onLine = true;
  await game.refresh();
  const stale = await backend.getPlayerState(room.id, session.sessionToken);
  let release!: () => void;
  vi.spyOn(backend, 'getPlayerState').mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve(stale);
  }));
  const reading = game.refresh();
  const other = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  await localAdapter.verifyArrival(room.id, other.sessionToken, first.id, { selfConfirm: true });
  await localAdapter.submitAnswer(room.id, other.sessionToken, first.id, first.acceptedAnswers);
  await localAdapter.adjustParticipantScore(room.id, session.playerId, 40);
  render.mockClear();
  const answer = game.dispatch({ type: 'answer', stageId: first.id, submitted: first.acceptedAnswers });
  await vi.waitFor(() => expect(restoreGame(session)?.events).toHaveLength(1));
  release();
  await Promise.all([reading, answer]);
  expect(latest()?.state.stages[0]).toMatchObject({ isFirstBlood: false, earnedScore: first.baseScore });
  const clears = render.mock.calls.map(([update]) => update.state).filter(state => state.clearedCount);
  expect(clears.length).toBeGreaterThan(0);
  for (const state of clears) {
    expect(state.totalScore).toBe(first.baseScore + 40);
    expect(state.stages[0].isFirstBlood).toBe(false);
    expect(state.leaderboard.find(entry => entry.participantId === session.playerId)?.scoreAdjustment).toBe(40);
  }
});

it('starts a fresh offline streak after each cooldown and ignores blocked submissions', async () => {
  const { first, latest, session } = await start();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
  const wrong = () => game.dispatch({ type: 'answer', stageId: first.id, submitted: ['不正確'] });
  for (const total of [3, 6]) {
    for (const consecutiveWrong of [1, 2]) {
      expect((await wrong()).ok).toBe(false);
      expect(latest()?.state.stages[0]).toMatchObject({ consecutiveWrong, cooldownUntil: null });
    }
    const until = Date.now() + 20_000;
    expect((await wrong()).message).toContain('20 秒');
    expect(latest()?.state.stages[0].cooldownUntil).toBe(new Date(until + (latest()?.offset ?? 0)).toISOString());
    clock.mockReturnValue(until - 1);
    await expect(wrong()).rejects.toThrow('冷卻中');
    clock.mockReturnValue(until);
    expect(restoreGame(session)?.state.stages[0]).toMatchObject({ consecutiveWrong: 0, wrongAttempts: total });
  }
  expect((await game.dispatch({ type: 'answer', stageId: first.id, submitted: first.acceptedAnswers })).ok).toBe(true);
});

it('retries lost receipts without double-counting mistakes, badges or points', async () => {
  const { first, room, session, sent, latest } = await start();
  const answer = (submitted: string[]) => game.dispatch({ type: 'answer', stageId: first.id, submitted });
  expect((await answer(['不正確'])).ok).toBe(false);
  expect((await answer(first.acceptedAnswers)).ok).toBe(true);
  const queue = restoreGame(session)?.events ?? [];
  for (const event of queue) await localAdapter.syncPlayEvent(session, event);
  network.onLine = true;
  await game.refresh();
  expect(sent).toHaveBeenCalledTimes(queue.length);
  expect(latest()?.state.clearedCount).toBe(1);
  const host = await localAdapter.getHostConsoleState(room.id);
  expect(host.progress[0]).toMatchObject({ wrongAttempts: 1, earnedScore: first.baseScore + first.firstBloodBonus });
  expect(host.eventLogs.filter(item => item.eventType === 'ANSWER_CORRECT')).toHaveLength(1);
});

it('persists the acknowledged prefix when the link drops during replay and resumes at the first unsent event', async () => {
  const { first, session, sent, open, latest } = await start();
  await game.dispatch({ type: 'answer', stageId: first.id, submitted: first.acceptedAnswers });
  sent.mockImplementationOnce(localAdapter.syncPlayEvent).mockRejectedValueOnce(new Error('disconnected'));
  network.onLine = true;
  await game.refresh();
  expect(restoreGame(session)?.events.map(event => event.action.type)).toEqual(['arrive', 'answer']);
  expect(latest()?.state.clearedCount).toBe(1);
  game.stop();
  game = open();
  await vi.waitFor(() => expect(latest()?.connection).toBe('synced'));
  expect(sent.mock.calls.map(([, event]) => event.action.type)).toEqual(['select', 'arrive', 'arrive', 'answer']);
  expect(latest()?.state.clearedCount).toBe(1);
});

it('retains earned badges across reload when the host ended play before upload without changing official totals', async () => {
  const { first, room, open, latest } = await start();
  await game.dispatch({ type: 'answer', stageId: first.id, submitted: first.acceptedAnswers });
  await localAdapter.updateRoomStatus(room.id, 'ENDED');
  network.onLine = true;
  await game.refresh();
  expect(latest()?.connection).toBe('closed');
  expect(latest()?.state).toMatchObject({ totalScore: 0, clearedCount: 1, room: { status: 'ENDED' } });
  game.stop();
  game = open();
  expect(latest()?.state.stages[0].status).toBe('CLEARED');
  expect((await localAdapter.getHostConsoleState(room.id)).leaderboard[0].totalScore).toBe(0);
});

it('keeps pending badges during pause and lets the server award first clear to the other team', async () => {
  const { first, room, session, latest } = await start();
  await game.dispatch({ type: 'answer', stageId: first.id, submitted: first.acceptedAnswers });
  const other = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: '木木' });
  await localAdapter.verifyArrival(room.id, other.sessionToken, first.id, { selfConfirm: true });
  await localAdapter.submitAnswer(room.id, other.sessionToken, first.id, first.acceptedAnswers);
  await localAdapter.updateRoomStatus(room.id, 'PAUSED');
  network.onLine = true;
  await game.refresh();
  expect(latest()?.state.room.status).toBe('PAUSED');
  expect(latest()?.state.clearedCount).toBe(1);
  expect(restoreGame(session)?.events).toHaveLength(3);
  await localAdapter.updateRoomStatus(room.id, 'PLAYING');
  await game.refresh();
  expect(latest()?.state.stages[0]).toMatchObject({ status: 'CLEARED', earnedScore: first.baseScore, isFirstBlood: false });
  expect(restoreGame(session)?.events).toHaveLength(0);
});
