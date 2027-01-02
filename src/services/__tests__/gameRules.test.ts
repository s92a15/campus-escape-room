import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localAdapter as game } from '../localAdapter';
import type { CreateRoomParams, GameBlueprint } from '../../types/domain';

beforeEach(() => {
  vi.useFakeTimers();
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function fixture(params: Partial<CreateRoomParams> = {}, orderMode: GameBlueprint['orderMode'] = 'FREE', count = 1) {
  const [seed] = await game.listBlueprints();
  const stages = seed.stages.slice(0, count).map((stage, index) => ({
    ...stage, isFinalStage: index === 2, arrivalMode: 'SELF_CONFIRM' as const, acceptedAnswers: ['yes'],
    questionType: 'PASSWORD' as const, baseScore: 100, firstBloodBonus: 20,
    routeHints: [{ id: 'route', content: 'here', penaltyPoints: 7 }],
    puzzleHints: [{ ...stage.puzzleHints[0], id: 'hint', penaltyPoints: 13, unlockDelaySec: 0 }],
  }));
  await game.saveBlueprint({ ...seed, orderMode, stages, props: seed.props.filter(prop => stages.some(stage => stage.id === prop.stageId)), hasFinalStage: count === 3,
    scoringConfig: { ...seed.scoringConfig, completionBonus: 50 } });
  const room = await game.createRoom({
    blueprintId: seed.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT', presetTeamNames: ['A', 'B'],
    timeLimitSec: 60, allowSplitTeam: false, allowLateJoin: true, ...params,
  });
  const join = (displayName: string, teamId?: string, newTeamName?: string) => game.joinRoom({
    roomCode: room.roomCode, displayName, teamId, newTeamName,
  });
  const host = () => game.getHostConsoleState(room.id);
  const play = () => game.updateRoomStatus(room.id, 'PLAYING');
  const arrive = (token: string, index = 0) => game.verifyArrival(room.id, token, stages[index].id, { selfConfirm: true });
  const answer = (token: string, index = 0, value = 'yes') => game.submitAnswer(room.id, token, stages[index].id, value);
  return { room, join, play, host, stages, arrive, answer };
}

describe('game rules', () => {
  it('blocks scoring and unlocking before kickoff but permits host assistance while paused', async () => {
    const { room, join, host, stages, play } = await fixture();
    const { playerId } = await join('A');
    const before = await host();
    await expect(game.overrideForceArrive(room.id, playerId, stages[0].id)).rejects.toThrow(/開賽/);
    await expect(game.overrideForceClear(room.id, playerId, stages[0].id)).rejects.toThrow(/開賽/);
    await expect(game.adjustParticipantScore(room.id, playerId, 20)).rejects.toThrow(/開賽/);
    expect(await host()).toEqual(before);
    await play();
    await game.updateRoomStatus(room.id, 'PAUSED');
    await game.overrideForceClear(room.id, playerId, stages[0].id);
    expect((await host()).leaderboard[0].totalScore).toBe(150);
  });

  it('keeps preset teams available for joining but ranks only those with active members', async () => {
    const { room, join, host } = await fixture({ playMode: 'TEAM' });
    const { teams, leaderboard } = await host();
    expect(teams).toHaveLength(2);
    expect(leaderboard).toEqual([]);
    const session = await join('玩家', teams[1].id);
    expect((await host()).leaderboard.map(entry => entry.name)).toEqual(['B']);
    expect((await game.getProjectorState(room.roomCode))?.leaderboard.map(entry => entry.name)).toEqual(['B']);
    expect((await game.getPlayerState(room.id, session.sessionToken))?.joinedNames).toEqual(['玩家']);
    await game.kickPlayer(room.id, session.playerId);
    expect((await host()).leaderboard).toEqual([]);
    expect((await game.peekRoomInfo(room.roomCode))?.teams).toHaveLength(2);
  });

  it('restores hints, score and first-clear eligibility when undoing a host clear exactly once', async () => {
    const { room, join, host, stages, play, arrive, answer } = await fixture();
    const session = await join('玩家');
    await play();
    await arrive(session.sessionToken);
    await game.unlockHint(room.id, session.sessionToken, stages[0].id, 'hint', 'puzzle');
    await game.adjustParticipantScore(room.id, session.playerId, 20);
    const before = await host();
    const id = await game.overrideForceClear(room.id, session.playerId, stages[0].id);
    if (!id) throw new Error('missing rescue');
    expect((await host()).leaderboard[0]).toMatchObject({ totalScore: 157, completionBonusEarned: 50 });
    await game.undoOverride(room.id, id);
    expect((await host()).progress).toEqual(before.progress);
    expect((await host()).leaderboard[0]).toMatchObject({ totalScore: 20, isCompleted: false });
    await expect(game.undoOverride(room.id, id)).rejects.toThrow();
    expect(await answer(session.sessionToken)).toMatchObject({ isFirstBlood: true, earnedScore: 107 });
  });

  it('does not undo a forced arrival over a newer answer', async () => {
    const { room, join, host, stages, play, answer } = await fixture();
    const session = await join('玩家');
    await play();
    await expect(game.requestArrivalHelp(session, stages[0].id)).rejects.toThrow();
    const id = await game.overrideForceArrive(room.id, session.playerId, stages[0].id);
    if (!id) throw new Error('missing rescue');
    await answer(session.sessionToken);
    await expect(game.undoOverride(room.id, id)).rejects.toThrow('已有新進度');
    expect((await host()).leaderboard[0]).toMatchObject({ totalScore: 170, isCompleted: true });
  });

  it('rejects answers, arrival and hints after the host ends a live challenge', async () => {
    const { room, join, play, arrive, answer, stages, host } = await fixture();
    const { sessionToken } = await join('A');
    await play();
    expect((await arrive(sessionToken)).ok).toBe(true);
    await game.updateRoomStatus(room.id, 'ENDED');
    const before = await host();
    expect(await answer(sessionToken)).toMatchObject({ correct: false, message: expect.stringContaining('已結束') });
    expect((await arrive(sessionToken)).ok).toBe(false);
    expect((await game.unlockHint(room.id, sessionToken, stages[0].id, 'hint', 'puzzle')).ok).toBe(false);
    expect((await host()).progress).toEqual(before.progress);
  });

  it('checks the nickname before creating a team', async () => {
    const { join, host } = await fixture({ playMode: 'TEAM', teamRule: 'PLAYER_CREATE' });
    const before = await host();
    await expect(join('　 ', undefined, 'Group')).rejects.toThrow(/暱稱/);
    expect(await host()).toEqual(before);
    await join(' A ', undefined, 'Group');
    expect((await host()).players).toMatchObject([{ displayName: 'A' }]);
  });

  it('resumes even if the host extends after a long delay at zero', async () => {
    const { room, join, play, arrive } = await fixture();
    const { sessionToken } = await join('A');
    await play();
    vi.advanceTimersByTime(180000);
    await game.extendRoomTime(room.id, 30);
    expect((await arrive(sessionToken)).ok).toBe(true);
    vi.advanceTimersByTime(30000);
    expect((await arrive(sessionToken)).ok).toBe(false);
  });

  it('cannot start a second challenge through host arrival when splitting is disabled', async () => {
    const { room, join, play, stages, host, arrive } = await fixture({ playMode: 'TEAM' }, 'FREE', 2);
    const { sessionToken } = await join('A');
    await play();
    await arrive(sessionToken);
    await expect(game.overrideForceArrive(room.id, (await host()).teams[0].id, stages[1].id)).rejects.toThrow(/分頭/);
  });

  it('locks all mutations exactly at zero, excluding pauses, then resumes after an extension', async () => {
    const { room, join, play, host, stages, arrive, answer } = await fixture();
    const { sessionToken } = await join('A');
    await play();
    vi.advanceTimersByTime(59000);
    await game.updateRoomStatus(room.id, 'PAUSED');
    vi.advanceTimersByTime(90000);
    await play();
    expect((await arrive(sessionToken)).ok).toBe(true);
    const hint = (kind: 'route' | 'puzzle') => game.unlockHint(room.id, sessionToken, stages[0].id, kind === 'route' ? 'route' : 'hint', kind);
    vi.advanceTimersByTime(1000);
    const before = await host();
    expect.soft((await arrive(sessionToken)).ok).toBe(false);
    expect.soft((await hint('route')).ok).toBe(false);
    expect.soft((await hint('puzzle')).ok).toBe(false);
    expect.soft((await answer(sessionToken)).correct).toBe(false);
    expect((await host()).progress).toEqual(before.progress);
    await game.extendRoomTime(room.id, 60);
    expect((await arrive(sessionToken)).ok).toBe(true);
    expect((await hint('puzzle')).ok).toBe(true);
    expect((await answer(sessionToken)).correct).toBe(true);
  });

  it.each(['player', 'host'])('freezes elapsed time at %s clear even after pause and duplicate overrides', async actor => {
    const { room, join, play, host, stages, arrive, answer } = await fixture();
    const { playerId, sessionToken } = await join('A');
    await play();
    vi.advanceTimersByTime(12000);
    const clear = () => game.overrideForceClear(room.id, playerId, stages[0].id);
    if (actor === 'host') await clear();
    else { await arrive(sessionToken); await answer(sessionToken); }
    const [finished] = (await host()).leaderboard;
    expect(finished.effectiveElapsedMs).toBe(12000);
    vi.advanceTimersByTime(3000);
    await game.updateRoomStatus(room.id, 'PAUSED');
    vi.advanceTimersByTime(9000);
    await play();
    expect.soft((await host()).leaderboard[0]).toEqual(finished);
    await clear();
    expect((await host()).leaderboard[0]).toEqual(finished);
  });

  it.each(['PLAYER_CREATE', 'HOST_RANDOM'] as const)('does not prebuild teams in %s', async teamRule => {
    const { room, join, host, stages } = await fixture({ playMode: 'TEAM', teamRule }, 'FREE', 2);
    expect((await host()).teams).toHaveLength(0);
    if (teamRule === 'HOST_RANDOM') {
      await join('A');
      expect((await host()).teams).toHaveLength(0);
      expect((await host()).players[0].teamId).toBeNull();
      await game.randomizeTeams(room.id, 2);
      expect((await host()).players[0].teamId).toBeTruthy();
    } else {
      await join('A', undefined, 'Red');
      await join('B', undefined, 'Green');
    }
    expect((await host()).teams.map(team => team.recommendedStartStageId)).toEqual(stages.map(stage => stage.id));
  });

  it('rejects foreign teams and creation outside PLAYER_CREATE', async () => {
    const { join } = await fixture({ playMode: 'TEAM' });
    await expect(join('A', 'missing')).rejects.toThrow();
    await expect(join('B', undefined, 'new')).rejects.toThrow();
  });

  it('does not leave an unjoinable preset room when all names are blank', async () => {
    const rooms = await game.listRooms();
    await expect(fixture({ playMode: 'TEAM', presetTeamNames: [' ', ''] })).rejects.toThrow(/隊伍/);
    expect(await game.listRooms()).toEqual(rooms);
  });

  it('rejects adjustments for a removed solo player without recording a successful override', async () => {
    const { room, join, host } = await fixture();
    const { playerId } = await join('A');
    await game.kickPlayer(room.id, playerId);
    const before = await host();
    await expect(game.adjustParticipantScore(room.id, playerId, 20)).rejects.toThrow(/參賽者/);
    expect(await host()).toEqual(before);
  });

  it('rejects resume requests for removed players', async () => {
    const { room, join } = await fixture();
    const { playerId } = await join('A');
    await game.kickPlayer(room.id, playerId);
    await expect(game.requestResume(room.roomCode, playerId)).rejects.toThrow();
  });

  it('lists only public names and transfers the same progress once after host approval', async () => {
    const { room, join, play, arrive, answer } = await fixture({ allowLateJoin: false });
    const original = await join('小鹿');
    await play();
    await arrive(original.sessionToken);
    await answer(original.sessionToken);
    const info = await game.peekRoomInfo(room.roomCode);
    expect(info?.players).toEqual([{ id: original.playerId, displayName: '小鹿' }]);
    const receipt = await game.requestResume(room.roomCode, original.playerId);
    const [entry] = await game.listResumeRequests(room.id);
    expect(entry).toEqual({ displayName: '小鹿', id: expect.any(String) });
    expect(await game.checkResume(receipt)).toEqual({ status: 'pending' });
    await expect(game.requestResume(room.roomCode, original.playerId)).rejects.toThrow('已有接續申請');
    await game.decideResume(room.id, entry.id, true);
    expect(await game.listResumeRequests(room.id)).toEqual([]);
    const result = await game.checkResume(receipt);
    if (result.status !== 'approved') throw new Error('接續申請未核准');
    expect(result.session.playerId).toBe(original.playerId);
    expect(await game.getPlayerState(room.id, original.sessionToken)).toBeNull();
    expect(await game.getPlayerState(room.id, result.session.sessionToken)).toMatchObject({ clearedCount: 1, totalScore: 170 });
    expect(await game.checkResume(receipt)).toEqual({ status: 'expired' });
  });

  it('does not transfer a rejected, cancelled or expired request', async () => {
    const { room, join } = await fixture();
    const original = await join('小樹');
    const request = () => game.requestResume(room.roomCode, original.playerId);
    const denied = await request();
    const [entry] = await game.listResumeRequests(room.id);
    await game.decideResume(room.id, entry.id, false);
    expect(await game.checkResume(denied)).toEqual({ status: 'denied' });
    expect(await game.checkResume(await request(), true)).toEqual({ status: 'denied' });
    const expired = await request();
    vi.advanceTimersByTime(300001);
    expect(await game.checkResume(expired)).toEqual({ status: 'expired' });
    expect(await game.listResumeRequests(room.id)).toEqual([]);
    expect(await game.getPlayerState(room.id, original.sessionToken)).not.toBeNull();
  });

  it('enforces sequential and final gates even on direct arrival; recommends only an unlocked start', async () => {
    const { room, join, play, host, stages, arrive, answer } = await fixture({ playMode: 'TEAM' }, 'SEQUENTIAL', 3);
    const { sessionToken } = await join('A', (await host()).teams[1].id);
    await play();
    const state = () => game.getPlayerState(room.id, sessionToken);
    expect((await state())?.stages.map(stage => stage.isRecommendedStart)).toEqual([true, false, false]);
    await expect(game.selectStage(room.id, sessionToken, stages[1].id)).rejects.toThrow();
    expect((await arrive(sessionToken, 2)).ok).toBe(false);
    for (const index of [0, 1]) {
      expect((await arrive(sessionToken, index)).ok).toBe(true);
      expect((await answer(sessionToken, index)).correct).toBe(true);
    }
    expect((await state())?.stages[2].status).toBe('AVAILABLE');
  });

  it.each([false, true])('serializes teammate selection with allowSplitTeam=%s', async allowSplitTeam => {
    const { room, join, play, stages, arrive, answer } = await fixture({ playMode: 'TEAM', allowSplitTeam }, 'FREE', 2);
    const [first, second] = await Promise.all([join('A'), join('B')]);
    await play();
    const results = await Promise.allSettled([first, second].map((player, index) => game.selectStage(room.id, player.sessionToken, stages[index].id)));
    if (!allowSplitTeam) {
      expect(results[1]).toMatchObject({ status: 'rejected', reason: expect.objectContaining({ message: expect.stringContaining('分頭') }) });
      expect((await arrive(second.sessionToken, 1)).ok).toBe(false);
      await arrive(first.sessionToken);
      await answer(second.sessionToken);
    } else expect(results[1].status).toBe('fulfilled');
    expect((await arrive(second.sessionToken, 1)).ok).toBe(true);
  });

  it.each(['SOLO', 'TEAM'] as const)('shows the same full score and ranks to all three views in %s', async playMode => {
    const { room, join, play, host, stages, arrive, answer } = await fixture({ playMode });
    const teams = (await host()).teams;
    const first = await join('A', teams[0]?.id);
    const second = await join('B', teams[1]?.id);
    await play();
    await arrive(first.sessionToken);
    await arrive(second.sessionToken);
    for (const [hint, kind] of [['route', 'route'], ['hint', 'puzzle']] as const) {
      await game.unlockHint(room.id, first.sessionToken, stages[0].id, hint, kind);
    }
    const clears = await Promise.all([answer(first.sessionToken), answer(second.sessionToken)]);
    expect(clears.filter(result => result.isFirstBlood)).toHaveLength(1);
    const participant = teams[0]?.id ?? first.playerId;
    await game.adjustParticipantScore(room.id, participant, 20);
    await game.adjustParticipantScore(room.id, participant, -5);
    const player = await game.getPlayerState(room.id, first.sessionToken);
    const board = (await host()).leaderboard;
    expect(board.map(entry => entry.totalScore)).toEqual([165, 150]);
    expect(board[0]).toMatchObject({ participantId: participant, scoreAdjustment: 15, totalHintsUnlocked: 2 });
    expect(player?.totalScore).toBe(165);
    expect(player?.leaderboard).toEqual(board);
    expect((await game.getProjectorState(room.roomCode))?.leaderboard).toEqual(board);
  });

  it('keeps both teammate errors and awards a single clear under simultaneous retries', async () => {
    const { join, play, host, arrive, answer } = await fixture({ playMode: 'TEAM' });
    const players = [await join('A'), await join('B')];
    await play();
    await arrive(players[0].sessionToken);
    await Promise.all(players.map(player => answer(player.sessionToken, 0, 'no')));
    expect((await host()).progress[0].wrongAttempts).toBe(2);
    const results = await Promise.all(players.map(player => answer(player.sessionToken)));
    expect(results.filter(result => result.isFirstBlood)).toHaveLength(1);
    expect(results.filter(result => result.alreadyCleared)).toHaveLength(1);
  });

  it('counts incorrect attempts for cooldown but awards only the specified score components', async () => {
    const { join, play, arrive, answer, host } = await fixture();
    const { sessionToken } = await join('A');
    await play();
    await arrive(sessionToken);
    for (let attempt = 0; attempt < 3; attempt++) await answer(sessionToken, 0, 'no');
    expect((await answer(sessionToken)).correct).toBe(false);
    vi.advanceTimersByTime(21000);
    await answer(sessionToken);
    expect((await host()).leaderboard[0]).toMatchObject({ totalWrongAttempts: 3, totalScore: 170 });
  });

  it('requires three fresh mistakes for each 20-second cooldown without losing lifetime mistakes', async () => {
    const { join, play, arrive, answer, host } = await fixture();
    const { sessionToken } = await join('A');
    await play();
    await arrive(sessionToken);
    for (const total of [3, 6]) {
      for (const remaining of [2, 1]) {
        expect(await answer(sessionToken, 0, 'no')).toMatchObject({
          correct: false, cooldownUntil: null, remainingAttemptsBeforeCooldown: remaining,
        });
      }
      const until = new Date(Date.now() + 20_000).toISOString();
      expect(await answer(sessionToken, 0, 'no')).toMatchObject({ cooldownUntil: until, remainingAttemptsBeforeCooldown: 0 });
      vi.advanceTimersByTime(19_999);
      expect(await answer(sessionToken)).toMatchObject({ correct: false, cooldownUntil: until });
      vi.advanceTimersByTime(1);
      expect((await host()).progress[0]).toMatchObject({ consecutiveWrong: 0, wrongAttempts: total });
    }
    expect((await answer(sessionToken)).correct).toBe(true);
    expect((await host()).leaderboard[0].totalWrongAttempts).toBe(6);
  });

  it.runIf(Boolean(globalThis.navigator?.locks))('waits for another tab writing the room before racing two first clears', async () => {
    const { join, play, host, arrive, answer } = await fixture();
    const players = [await join('A'), await join('B')];
    await play();
    await Promise.all(players.map(player => arrive(player.sessionToken)));
    const submissions: ReturnType<typeof answer>[] = [];
    await navigator.locks.request('campus_escape_room_local_db_v1', async () => {
      submissions.push(...players.map(player => answer(player.sessionToken)));
      expect((await host()).progress.filter(row => row.status === 'CLEARED')).toHaveLength(0);
    });
    const results = await Promise.all(submissions);
    expect(results.filter(result => result.isFirstBlood)).toHaveLength(1);
    expect((await host()).progress.filter(row => row.isFirstBlood)).toHaveLength(1);
    expect((await host()).leaderboard.map(entry => entry.totalScore)).toEqual([170, 150]);
  });

  it('rejects stale saves and invalid children without changing the saved graph', async () => {
    const [original] = await game.listBlueprints();
    const latest = await game.saveBlueprint({ ...original, title: 'new' });
    await expect(game.saveBlueprint(original)).rejects.toThrow(/更新|版本/);
    await expect(game.saveBlueprint({ ...latest, props: [{ ...original.props[0], stageId: 'missing' }] })).rejects.toThrow();
    expect(await game.getBlueprint(original.id)).toEqual(latest);
  });

  it.runIf(Boolean(globalThis.navigator?.locks))('refreshes player presence without overwriting a concurrent script insert', async () => {
    const { room, join, host } = await fixture();
    const session = await join('小溪');
    const [original] = await game.listBlueprints();
    const before = (await host()).players[0].lastSeenAt;
    vi.advanceTimersByTime(21000);
    let save!: Promise<GameBlueprint>;
    let heartbeat!: ReturnType<typeof game.getPlayerState>;
    await navigator.locks.request('campus_escape_room_local_db_v1', async () => {
      save = game.saveBlueprint({ ...original, id: 'new-script' }, 'insert');
      heartbeat = game.getPlayerState(room.id, session.sessionToken);
      expect((await host()).players[0].lastSeenAt).toBe(before);
    });
    const [created] = await Promise.all([save, heartbeat]);
    expect(await game.getBlueprint(created.id)).toEqual(created);
    expect((await host()).players[0].lastSeenAt).not.toBe(before);
  });
});
