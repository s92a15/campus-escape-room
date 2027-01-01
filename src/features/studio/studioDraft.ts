import { draftKey } from '../../lib/blueprint';
import { parseBlueprint } from '../../lib/contracts';
import type { GameBlueprint } from '../../types/domain';

type Identity = Pick<GameBlueprint, 'ownerId' | 'id'>;

export function readDraft(identity: Identity, key = draftKey(identity)) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const data: unknown = JSON.parse(raw);
  const stored = data && typeof data === 'object' && 'draft' in data ? data : { draft: data };
  const draft = parseBlueprint(stored.draft);
  const base = 'base' in stored && stored.base ? parseBlueprint(stored.base) : undefined;
  for (const version of [draft, base]) {
    if (version && (version.ownerId !== identity.ownerId || version.id !== identity.id)) throw new Error('草稿與劇本不符。');
  }
  const backedUpAt = 'backedUpAt' in stored && typeof stored.backedUpAt === 'number'
    ? stored.backedUpAt : Date.parse(draft.updatedAt);
  return { raw, draft, base, backedUpAt };
}

export function extraDrafts(ownerId: string, library: GameBlueprint[]) {
  const prefix = draftKey({ ownerId, id: '' });
  const saved = new Set(library.map(draftKey));
  const drafts = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix) || saved.has(key)) continue;
      const [id, branch] = key.slice(prefix.length).split(':');
      try {
        const record = readDraft({ ownerId, id }, key);
        if (record) drafts.push({ key, branch, draft: record.draft, backedUpAt: record.backedUpAt });
      } catch { continue; }
    }
  } catch { return []; }
  return drafts;
}

function equal(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .every(key => equal(Reflect.get(left, key), Reflect.get(right, key)));
}

export function sameContent(left: GameBlueprint, right: GameBlueprint) {
  return equal({ ...left, updatedAt: right.updatedAt }, right);
}

function mergeFields<Item extends object>(base: Item | undefined, local: Item, remote: Item): Item {
  if (!base) return local;
  const result = { ...local };
  for (const key of Object.keys({ ...base, ...remote }) as (keyof Item)[]) {
    if (equal(local[key], base[key])) result[key] = remote[key];
  }
  return result;
}

function mergeItems<Item extends { id: string }>(base: Item[] = [], local: Item[], remote: Item[], combine = mergeFields<Item>) {
  const original = new Map(base.map(item => [item.id, item]));
  const latest = new Map(remote.map(item => [item.id, item]));
  const merged: Item[] = [];
  for (const item of local) {
    const before = original.get(item.id);
    const other = latest.get(item.id);
    if (other) merged.push(combine(before, item, other));
    else if (!equal(before, item)) merged.push(item);
    latest.delete(item.id);
  }
  for (const item of latest.values()) {
    if (!equal(original.get(item.id), item)) merged.push(item);
  }
  return merged;
}

export function mergeBlueprint(base: GameBlueprint | undefined, local: GameBlueprint, remote: GameBlueprint): GameBlueprint {
  const combined = mergeFields(base, local, remote);
  const stages = mergeItems(base?.stages, local.stages, remote.stages, (before, stage, latest) => ({
    ...mergeFields(before, stage, latest),
    badgeConfig: mergeFields(before?.badgeConfig, stage.badgeConfig, latest.badgeConfig),
    matchOptions: mergeFields(before?.matchOptions, stage.matchOptions, latest.matchOptions),
    puzzleHints: mergeItems(before?.puzzleHints, stage.puzzleHints, latest.puzzleHints).map((hint, orderIndex) => ({ ...hint, orderIndex })),
    routeHints: mergeItems(before?.routeHints, stage.routeHints, latest.routeHints),
    mediaAttachments: mergeItems(before?.mediaAttachments, stage.mediaAttachments, latest.mediaAttachments),
  }));
  const props = mergeItems(base?.props, local.props, remote.props);
  for (const stage of [...local.stages, ...remote.stages]) {
    if (!stages.some(item => item.id === stage.id) && props.some(prop => prop.stageId === stage.id)) stages.push(stage);
  }
  if (!stages.length) stages.push(...local.stages);
  const final = stages.find(stage => stage.isFinalStage && local.stages.some(item => item.id === stage.id && item.isFinalStage))
    ?? stages.find(stage => stage.isFinalStage);
  return {
    ...combined, updatedAt: remote.updatedAt, props, hasFinalStage: Boolean(final),
    scoringConfig: mergeFields(base?.scoringConfig, local.scoringConfig, remote.scoringConfig),
    antiCheatConfig: mergeFields(base?.antiCheatConfig, local.antiCheatConfig, remote.antiCheatConfig),
    stages: stages.map((stage, orderIndex) => ({ ...stage, orderIndex, isFinalStage: stage === final })),
  };
}
