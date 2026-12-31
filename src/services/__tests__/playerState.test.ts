import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localAdapter } from '../localAdapter';
import { createSupabaseAdapter } from '../supabaseAdapter';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc }) }));
const remote = createSupabaseAdapter('', '');

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rpc.mockReset();
});

async function startGame() {
  const [blueprint] = await localAdapter.listBlueprints();
  const stage = blueprint.stages[0];
  await localAdapter.saveBlueprint({ ...blueprint, stages: [stage], props: [], hasFinalStage: false });
  const room = await localAdapter.createRoom({
    blueprintId: blueprint.id, playMode: 'TEAM', teamRule: 'PRESET_SELECT', presetTeamNames: ['探險隊'],
    allowSplitTeam: false, requireClassSeat: false, allowLateJoin: false,
  });
  const session = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: '小明' });
  await localAdapter.updateRoomStatus(room.id, 'PLAYING');
  await localAdapter.sendBroadcast(room.id, '開始！');
  const readLocal = () => localAdapter.getPlayerState(room.id, session.sessionToken);
  const readRemote = () => remote.getPlayerState(room.id, session.sessionToken);
  const readBoth = async () => {
    const state = await readLocal();
    rpc.mockResolvedValueOnce({ data: state, error: null });
    const parsed = await readRemote();
    expect(parsed).toEqual(state);
    if (!parsed) throw new Error('Missing player state');
    return parsed;
  };
  return { room, session, stage, readLocal, readRemote, readBoth };
}

describe('player state RPC contract', () => {
  it('keeps the map, navigation, puzzle, badges and completion data through the adapter', async () => {
    const { room, session, stage, readBoth } = await startGame();
    const map = await readBoth();
    expect(map.teams[0].memberCount).toBe(1);
    expect(map.broadcasts[0]).toMatchObject({ roomId: room.id, content: '開始！' });
    expect(map.stages[0].isRecommendedStart).toBe(true);
    await localAdapter.selectStage(room.id, session.sessionToken, stage.id);
    const navigating = await readBoth();
    expect(navigating.stages[0].routeHints.map(hint => hint.content)).toEqual([null]);
    await localAdapter.verifyArrival(room.id, session.sessionToken, stage.id, { selfConfirm: true });
    const solving = await readBoth();
    expect(solving.stages[0].questionContent).toBe(stage.questionContent);
    expect(solving.room.antiCheatConfig.cooldownThreshold).toBe(3);
    await localAdapter.submitAnswer(room.id, session.sessionToken, stage.id, stage.acceptedAnswers[0]);
    const finished = await readBoth();
    expect(finished.isCompleted).toBe(true);
    expect(finished.leaderboard.findIndex(entry => entry.participantId === finished.participantId)).toBe(0);
    expect(finished.leaderboard[0].totalScore).toBe(finished.totalScore);
    expect(finished.room.outroSuccessContent).toBe(room.blueprintSnapshot.outroSuccessContent);
  });

  it('rejects incomplete or malformed payloads before the player page receives them', async () => {
    const { readLocal, readRemote } = await startGame();
    const state = await readLocal();
    if (!state) throw new Error('Missing fixture');
    for (const data of [
      { ...state, stages: [{ ...state.stages[0], routeHints: undefined }] },
      { ...state, room: { ...state.room, antiCheatConfig: undefined } },
      { ...state, room: { ...state.room, outroSuccessContent: undefined } },
      { ...state, leaderboard: undefined },
      { ...state, leaderboard: [{ ...state.leaderboard[0], totalScore: '0' }] },
      { ...state, broadcasts: [{ id: 'announcement', content: '公告' }] },
    ]) {
      rpc.mockResolvedValueOnce({ data, error: null });
      await expect(readRemote()).rejects.toThrow();
    }
  });

  it('distinguishes temporary read errors from a confirmed missing player', async () => {
    const { readRemote } = await startGame();
    rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await expect(readRemote()).rejects.toThrow('offline');
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(readRemote()).resolves.toBeNull();
  });

  it.each([0, 204, 503])('does not invalidate a session on an empty transport response (status %i)', async status => {
    const { readRemote } = await startGame();
    rpc.mockResolvedValueOnce({ data: null, error: null, status });
    await expect(readRemote()).rejects.toThrow();
    rpc.mockResolvedValueOnce({ data: null, error: null, status: 200 });
    await expect(readRemote()).resolves.toBeNull();
  });
});
