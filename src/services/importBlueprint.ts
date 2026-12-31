import { parseBlueprint } from '../lib/contracts';
import { generateArrivalToken, generateId } from '../lib/gameLogic';
import type { BackendAdapter, GameBlueprint } from '../types/domain';

export function prepareNewBlueprint(source: GameBlueprint, ownerId: string): GameBlueprint {
  const id = generateId('bp');
  const stageIds = new Map<string, string>();
  const stages = source.stages.map(stage => {
    if (stageIds.has(stage.id)) throw new Error('劇本的關卡 ID 重複，無法判斷道具對應的關卡。');
    const stageId = generateId('st');
    stageIds.set(stage.id, stageId);
    return { ...stage, id: stageId, blueprintId: id, arrivalToken: generateArrivalToken() };
  });
  const props = source.props.map(prop => {
    const stageId = stageIds.get(prop.stageId);
    if (!stageId) throw new Error(`道具「${prop.title}」找不到對應的關卡。`);
    return { ...prop, id: generateId('prop'), blueprintId: id, stageId };
  });
  const now = new Date().toISOString();
  return { ...source, id, ownerId, stages, props, createdAt: now, updatedAt: now };
}

export async function importBlueprintJson(text: string, ownerId: string, backend: Pick<BackendAdapter, 'saveBlueprint'>) {
  const source = parseBlueprint(JSON.parse(text));
  const imported = prepareNewBlueprint(source, ownerId);
  imported.title = `${source.title || '匯入劇本'}（匯入）`;
  return backend.saveBlueprint(imported, 'insert');
}
