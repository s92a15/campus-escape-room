import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localAdapter } from '../localAdapter';
import { createSupabaseAdapter } from '../supabaseAdapter';
import { demoSpec } from '../demoPuzzle';
import { designProps } from '../questionProps';
import { specAnswers } from '../../../supabase/functions/ai-copilot/spec';

const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc, from, auth: { getUser: async () => ({ data: { user: { id: 'host_demo' } } }) } }) }));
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
  from.mockReset();
  vi.restoreAllMocks();
});

async function startGame(withSpec = false) {
  const [blueprint] = await localAdapter.listBlueprints();
  const stage = blueprint.stages[0];
  stage.questionIdea = '教師筆記不可傳給玩家';
  stage.questionDraft = '草稿不可傳給玩家';
  if (withSpec) {
    stage.questionIdea = '書名藏頭《嵐霧》《杉樹》《溪澗》';
    const puzzleSpec = demoSpec(stage.questionIdea);
    Object.assign(stage, specAnswers(puzzleSpec), {
      puzzleSpec, title: '書脊微光', questionType: 'PASSWORD', choices: [], routeHints: [], routeRiddle: '你還記得這裡嗎？',
      questionContent: '書脊的開頭藏著微光。', explanation: `《嵐霧》《杉樹》《溪澗》取首字，正解是「${puzzleSpec.answer}」。`,
      puzzleHints: [{ ...stage.puzzleHints[0], title: '觀察', content: '書脊的排列有何不同？' }],
    });
    blueprint.props = designProps(blueprint, stage, '書脊依序印上《嵐霧》《杉樹》《溪澗》。');
  }
  await localAdapter.saveBlueprint({ ...blueprint, stages: [stage], props: blueprint.props.filter(prop => prop.stageId === stage.id), hasFinalStage: false });
  const room = await localAdapter.createRoom({
    blueprintId: blueprint.id, playMode: 'TEAM', teamRule: 'PRESET_SELECT', presetTeamNames: ['探險隊'],
    allowSplitTeam: false, allowLateJoin: false,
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
  it('規格題的本機玩家狀態與離線包不含規格、書名或正解，通關後也不從解析帶出', async () => {
    const { room, session, stage, readBoth } = await startGame(true);
    const original = await localAdapter.getBlueprint(room.blueprintId);
    expect(original?.stages[0].puzzleSpec?.answer).toBe('嵐杉溪');
    expect(original?.stages[0].explanation).toContain('嵐杉溪');
    expect(room.blueprintSnapshot.stages[0].acceptedAnswers).toEqual(['嵐杉溪']);
    expect(room.blueprintSnapshot.stages[0]).not.toHaveProperty('puzzleSpec');
    const check = (value: unknown) => expect(JSON.stringify(value)).not.toMatch(/puzzleSpec|puzzle_spec|acceptedAnswers|blueprintSnapshot|blueprint_snapshot|requiredProps|嵐霧|杉樹|溪澗|嵐杉溪/);
    check(await readBoth());
    const kit = await localAdapter.getOfflineKit(session);
    expect(kit[0].answerDigests).toHaveLength(1);
    check(kit);
    await localAdapter.selectStage(room.id, session.sessionToken, stage.id);
    check(await readBoth());
    await localAdapter.verifyArrival(room.id, session.sessionToken, stage.id, { selfConfirm: true });
    const solving = await readBoth();
    expect(solving.stages[0]).toMatchObject({ status: 'SOLVING', answerSlotCount: 3, numericAnswer: false, questionContent: stage.questionContent });
    check(solving);
    await localAdapter.submitAnswer(room.id, session.sessionToken, stage.id, '嵐杉溪');
    const cleared = await readBoth();
    expect(cleared.stages[0]).toMatchObject({ status: 'CLEARED', storyFragment: stage.storyFragment });
    check(cleared);
  });

  it('正式開房只保留判分所需答案，教師規格、道具和含答案解析不寫入房間快照', async () => {
    const { room } = await startGame(true);
    const original = await localAdapter.getBlueprint(room.blueprintId);
    if (!original) throw new Error('Missing fixture');
    vi.spyOn(remote, 'getBlueprint').mockResolvedValueOnce(original);
    const insert = vi.fn().mockReturnThis();
    from.mockReturnValue({ insert, select: vi.fn().mockReturnThis(), single: () => ({ data: insert.mock.calls[0][0] }) });
    await remote.createRoom({ blueprintId: original.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT', allowSplitTeam: false, allowLateJoin: true });
    const snapshot = insert.mock.calls[0][0].blueprint_snapshot;
    expect(snapshot).toEqual(room.blueprintSnapshot);
    expect(snapshot.stages[0].acceptedAnswers).toEqual(['嵐杉溪']);
    expect(JSON.stringify(snapshot)).not.toMatch(/puzzleSpec|puzzle_spec|questionIdea|questionDraft|嵐霧|杉樹|溪澗/);
    expect(snapshot.stages[0].explanation).toBe('');
    expect(original.stages[0].puzzleSpec?.answer).toBe('嵐杉溪');
    expect(original.stages[0].explanation).toContain('嵐杉溪');
  });

  it('玩家 RPC 的完整回覆與快取投影都排除教師欄位及房間原始快照', async () => {
    const { readLocal, readRemote } = await startGame(true);
    const state = await readLocal();
    if (!state) throw new Error('Missing fixture');
    const spec = { answer: '嵐杉溪', entities: [{ name: '嵐霧' }] };
    const extra = { puzzleSpec: spec, puzzle_spec: spec, acceptedAnswers: [spec.answer] };
    rpc.mockResolvedValueOnce({ data: { ...state, ...extra, revision: 'one', room: { ...state.room, blueprint_snapshot: extra, blueprintSnapshot: extra },
      stages: state.stages.map(stage => ({ ...stage, ...extra })) } });
    expect(await readRemote()).toEqual(state);
    rpc.mockResolvedValueOnce({ data: { unchanged: true, revision: 'one', serverNowMs: 9000, effectiveElapsedMs: 8000 } });
    const cached = await readRemote();
    expect(cached?.stages).toEqual(state.stages);
    expect(cached?.room).toEqual(state.room);
  });

  it('reuses only a server-confirmed snapshot, preserving finished times and isolating offline edits', async () => {
    const { room, session, readLocal, readRemote } = await startGame();
    const state = await readLocal();
    if (!state) throw new Error('Missing fixture');
    const finished = { ...state.leaderboard[0], participantId: 'done', isCompleted: true, effectiveElapsedMs: 321 };
    rpc.mockResolvedValueOnce({ data: { ...state, leaderboard: [finished, ...state.leaderboard], revision: 'first' } });
    const initial = await readRemote();
    if (!initial) throw new Error('Missing snapshot');
    initial.stages[0].status = 'CLEARED';
    rpc.mockResolvedValueOnce({ data: { unchanged: true, revision: 'first', serverNowMs: 9000, effectiveElapsedMs: 8000 } });
    const next = await readRemote();
    expect(rpc).toHaveBeenLastCalledWith('rpc_get_player_state', {
      p_room_id: room.id, p_session_token: session.sessionToken, p_known_revision: 'first',
    });
    expect(next?.stages).toEqual(state.stages);
    expect(next?.serverNowMs).toBe(9000);
    expect(next?.leaderboard.map(entry => entry.effectiveElapsedMs)).toEqual([321, 8000]);
    rpc.mockResolvedValueOnce({ data: { ...state, revision: 'second', totalScore: 150 } });
    expect((await readRemote())?.totalScore).toBe(150);
    rpc.mockResolvedValueOnce({ data: null });
    expect(await readRemote()).toBeNull();
    expect(rpc.mock.lastCall?.[1].p_known_revision).toBe('second');
    rpc.mockResolvedValueOnce({ data: state });
    await readRemote();
    expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('p_known_revision');
  });

  it('rejects unmatched clocks and never sends another session’s revision', async () => {
    const { room, readLocal, readRemote } = await startGame();
    rpc.mockResolvedValueOnce({ data: { ...await readLocal(), revision: 'one' } });
    await readRemote();
    const unchanged = { unchanged: true, revision: 'one', serverNowMs: 1, effectiveElapsedMs: 0 };
    rpc.mockResolvedValueOnce({ data: unchanged });
    await expect(remote.getPlayerState(room.id, 'other')).rejects.toThrow(/版本/);
    expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('p_known_revision');
    rpc.mockResolvedValueOnce({ data: { ...unchanged, revision: 'other' } });
    await expect(readRemote()).rejects.toThrow(/版本/);
    rpc.mockResolvedValueOnce({ data: { ...unchanged, serverNowMs: undefined } });
    await expect(readRemote()).rejects.toThrow();
  });

  it('falls back once to the full RPC if the conditional overload is removed', async () => {
    const { readLocal, readRemote } = await startGame();
    const state = await readLocal();
    rpc.mockResolvedValueOnce({ data: { ...state, revision: 'old' } })
      .mockResolvedValueOnce({ error: { code: 'PGRST202' } })
      .mockResolvedValueOnce({ data: state });
    await readRemote();
    expect(await readRemote()).toEqual(state);
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('p_known_revision');
  });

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
    expect(solving.stages[0].numericAnswer).toBe(false);
    expect(solving.stages[0]).not.toHaveProperty('questionIdea');
    expect(solving.stages[0]).not.toHaveProperty('questionDraft');
    expect(solving.stages[0]).not.toHaveProperty('acceptedAnswers');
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
