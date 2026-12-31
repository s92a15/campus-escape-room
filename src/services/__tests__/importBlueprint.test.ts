import { describe, expect, it, vi } from 'vitest';
import { createSeedBlueprint } from '../../data/seedBlueprint';
import { importBlueprintJson } from '../importBlueprint';
import { localAdapter } from '../localAdapter';
import { createSupabaseAdapter } from '../supabaseAdapter';
import type { GameBlueprint } from '../../types/domain';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ rpc }),
}));

describe('JSON blueprint import', () => {
  it('keeps the original in local storage and refuses to replace an existing import ID', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    try {
      const [original] = await localAdapter.listBlueprints();
      const imported = await importBlueprintJson(JSON.stringify(original), original.ownerId, localAdapter);
      expect(await localAdapter.getBlueprint(imported.id)).toEqual(imported);
      await expect(localAdapter.saveBlueprint({ ...imported, id: original.id }, 'insert')).rejects.toThrow();
      expect(await localAdapter.getBlueprint(original.id)).toEqual(original);
      expect(await localAdapter.listBlueprints()).toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('remaps all identities and prop references on each import, even with several props on one stage', async () => {
    const source = createSeedBlueprint('original-host');
    source.props.push({ ...source.props[0], id: 'another-poster' });
    const text = JSON.stringify(source);
    const saveBlueprint = vi.fn(async (blueprint: GameBlueprint) => blueprint);
    const first = await importBlueprintJson(text, 'new-host', { saveBlueprint });
    const second = await importBlueprintJson(text, 'new-host', { saveBlueprint });
    const ids = [source, first, second].flatMap(blueprint => [
      blueprint.id, ...blueprint.stages.map(stage => stage.id), ...blueprint.props.map(prop => prop.id),
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const copy of [first, second]) {
      expect(copy.ownerId).toBe('new-host');
      expect(copy.stages.every(stage => stage.blueprintId === copy.id)).toBe(true);
      expect(copy.props).toHaveLength(source.props.length);
      copy.props.forEach((prop, index) => {
        const stageIndex = source.stages.findIndex(stage => stage.id === source.props[index].stageId);
        expect(prop.blueprintId).toBe(copy.id);
        expect(prop.stageId).toBe(copy.stages[stageIndex].id);
        expect(prop.title).toBe(source.props[index].title);
      });
    }
  });

  it('rejects ambiguous stages, orphan props and malformed JSON before saving anything', async () => {
    const source = createSeedBlueprint('owner');
    const saveBlueprint = vi.fn();
    for (const text of [
      '{', '{}', JSON.stringify({ ...source, stages: [...source.stages, source.stages[0]] }),
      JSON.stringify({ ...source, props: [{ ...source.props[0], stageId: 'missing' }] }),
      JSON.stringify({ ...source, stages: [{ ...source.stages[0], routeHints: null }] }),
    ]) {
      await expect(importBlueprintJson(text, 'owner', { saveBlueprint })).rejects.toThrow();
    }
    expect(saveBlueprint).not.toHaveBeenCalled();
  });

  it('only inserts rows in Supabase and never updates or prunes the original records', async () => {
    const source = createSeedBlueprint('new-host');
    const originalIds = new Set([source.id, ...source.stages.map(stage => stage.id), ...source.props.map(prop => prop.id)]);
    const inserted = new Map<string, Record<string, unknown>[]>();
    rpc.mockImplementation((name, payload) => {
      expect(name).toBe('rpc_save_blueprint');
      expect(payload.p_expected_updated_at).toBeNull();
      inserted.set('game_blueprints', [payload.p_blueprint]);
      inserted.set('stage_blueprints', payload.p_stages);
      inserted.set('prop_assets', payload.p_props);
      return { data: { ownerId: 'new-host', createdAt: source.createdAt, updatedAt: source.updatedAt }, error: null };
    });
    const remote = createSupabaseAdapter('', '');
    const saved = await importBlueprintJson(JSON.stringify(source), 'new-host', remote);
    expect(rpc).toHaveBeenCalledOnce();
    for (const rows of inserted.values()) {
      for (const row of rows) expect(originalIds.has(String(row.id))).toBe(false);
    }
    expect(inserted.get('stage_blueprints')?.map(row => row.blueprint_id)).toEqual(saved.stages.map(() => saved.id));
    expect(inserted.get('prop_assets')?.map(row => row.stage_id)).toEqual(saved.props.map(prop => prop.stageId));
  });
});

it.each(['local', 'supabase'])('duplicates props onto the corresponding new stages in %s', async mode => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  try {
    const [source] = await localAdapter.listBlueprints();
    source.props = [2, 0, 2].map((index, order) => ({ ...source.props[0], id: `prop_${order}`, stageId: source.stages[index].id }));
    const original = await localAdapter.saveBlueprint(source);
    const adapter = mode === 'local' ? localAdapter : createSupabaseAdapter('', '');
    if (mode === 'supabase') {
      vi.spyOn(adapter, 'getBlueprint').mockResolvedValue(original);
      rpc.mockResolvedValueOnce({ data: { ownerId: original.ownerId, createdAt: original.createdAt, updatedAt: original.updatedAt }, error: null });
    }
    const copy = await adapter.duplicateBlueprint(original.id);
    expect(copy.id).not.toBe(original.id);
    expect(copy.title).toBe(`${original.title}（副本）`);
    expect(copy.stages.map(stage => stage.id)).not.toEqual(expect.arrayContaining(original.stages.map(stage => stage.id)));
    const mapped = [copy.stages[2].id, copy.stages[0].id, copy.stages[2].id];
    expect(copy.props.map(prop => prop.stageId)).toEqual(mapped);
    expect(copy.props.every(prop => prop.blueprintId === copy.id)).toBe(true);
    if (mode === 'local') expect(await adapter.getBlueprint(copy.id)).toEqual(copy);
    else expect(rpc.mock.lastCall?.[1]).toMatchObject({
      p_expected_updated_at: null, p_props: mapped.map(stage_id => ({ stage_id, blueprint_id: copy.id })),
    });
    expect(await localAdapter.getBlueprint(original.id)).toEqual(original);
  } finally {
    vi.unstubAllGlobals();
  }
});
