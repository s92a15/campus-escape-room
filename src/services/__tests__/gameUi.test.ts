import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { createSeedBlueprint } from '../../data/seedBlueprint';
import { PlayerGame } from '../../features/player/PlayPage';
import { reconcileSave } from '../../features/studio/BlueprintEditorPage';
import { useAction } from '../../lib/useAction';
import { localAdapter } from '../localAdapter';
import { backend, isDemoMode } from '../backend';

afterEach(() => vi.unstubAllGlobals());

it('keeps the test UI on the local backend regardless of deployment settings', () => {
  expect(isDemoMode).toBe(true);
  expect(backend === localAdapter).toBe(true);
});

it('renders only the timeout ending at zero, returns to the map on extension and preserves a finished ending', async () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  const [blueprint] = await localAdapter.listBlueprints();
  const room = await localAdapter.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowSplitTeam: false, allowLateJoin: true, timeLimitSec: 60 });
  const session = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: 'A' });
  await localAdapter.updateRoomStatus(room.id, 'PLAYING');
  const read = async () => {
    const state = await localAdapter.getPlayerState(room.id, session.sessionToken);
    if (!state?.room.startedAt) throw new Error('missing start');
    return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PlayerGame, {
      state, session, nowMs: Date.parse(state.room.startedAt) + 60000, refresh: vi.fn(), syncWarning: null,
    })));
  };
  const expired = await read();
  expect(expired).toContain(blueprint.outroTimeoutContent);
  expect(expired).not.toContain(blueprint.stages[0].title);
  await localAdapter.extendRoomTime(room.id, 30);
  expect(await read()).toContain(blueprint.stages[0].title);
  for (const stage of blueprint.stages) await localAdapter.overrideForceClear(room.id, session.playerId, stage.id);
  await localAdapter.extendRoomTime(room.id, -30);
  const completed = await read();
  expect(completed).toContain(blueprint.outroSuccessContent);
  expect(completed).not.toContain(blueprint.outroTimeoutContent);
});

it('disables other available stages on the team map only while a shared challenge is active', async () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  const [blueprint] = await localAdapter.listBlueprints();
  const room = await localAdapter.createRoom({ blueprintId: blueprint.id, playMode: 'TEAM', teamRule: 'PRESET_SELECT',
    presetTeamNames: ['A'], allowSplitTeam: false, allowLateJoin: true });
  const first = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: 'A' });
  const session = await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: 'B' });
  await localAdapter.updateRoomStatus(room.id, 'PLAYING');
  const map = async () => {
    const state = await localAdapter.getPlayerState(room.id, session.sessionToken);
    if (!state) throw new Error('missing state');
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PlayerGame, {
      state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null,
    })));
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
    return { html, other: buttons.find(button => button.includes(blueprint.stages[1].title)), state };
  };
  await localAdapter.selectStage(room.id, first.sessionToken, blueprint.stages[0].id);
  const active = await map();
  expect(active.html).toContain('不可分頭');
  expect(active.other).toContain('disabled');
  expect(active.other).not.toContain('可前往挑戰');
  await localAdapter.overrideForceClear(room.id, active.state.participantId, blueprint.stages[0].id);
  const cleared = await map();
  expect(cleared.other).toContain('可前往挑戰');
  expect(cleared.other).not.toContain('disabled');
});

it('discards double submissions while pending and enables the next attempt after failure', async () => {
  const onError = vi.fn();
  let run!: ReturnType<typeof useAction>['run'];
  function Action() {
    run = useAction(onError).run;
    return null;
  }
  renderToStaticMarkup(createElement(Action));
  const submit = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  await Promise.all([run(submit), run(submit)]);
  expect(submit).toHaveBeenCalledOnce();
  expect(onError).toHaveBeenCalledOnce();
  await run(submit);
  expect(submit).toHaveBeenCalledTimes(2);
});

it('updates only the revision when the user continues typing during a save', () => {
  const sent = createSeedBlueprint();
  const saved = { ...sent, updatedAt: '2027-01-01T00:00:00Z' };
  const edited = { ...sent, title: 'changed', props: [], stages: sent.stages.slice(1) };
  expect(reconcileSave(edited, sent, saved)).toEqual({ ...edited, updatedAt: saved.updatedAt });
  const newer = { ...edited, updatedAt: '2027-01-02T00:00:00Z' };
  expect(reconcileSave(newer, sent, saved)).toEqual(newer);
  expect(reconcileSave(sent, sent, saved)).toEqual(saved);
});
