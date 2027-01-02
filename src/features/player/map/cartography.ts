import type { PlayerSafeStageView, StageStatus } from '../../../types/domain';
import type { Geography, Point } from './regions';

export function pageStarts(total: number) {
  if (!total) return [];
  const count = Math.ceil(total / 4);
  const size = Math.floor(total / count);
  return Array.from({ length: count }, (_, page) => page * size + Math.min(page, total % count));
}

export const legends: Record<StageStatus, string> = {
  LOCKED: '未解鎖', AVAILABLE: '可前往挑戰', CLEARED: '已過關 · 回顧', SOLVING: '解題中', NAVIGATING: '前往中',
};

export function markers(stages: PlayerSafeStageView[], teamBusy: boolean, geography: Geography) {
  const points: Point[] = stages.length === 4 ? geography.four : stages.length === 3 ? geography.three
    : stages.length === 2 ? [[164,266],[476,166]] : [[320,260]];
  return stages.map((stage, index) => {
    const blocked = teamBusy && stage.status === 'AVAILABLE';
    const status: StageStatus = blocked ? 'LOCKED' : stage.status;
    return { stage, status, label: blocked ? '請先完成隊伍目前的關卡' : legends[status],
      point: points[index] };
  });
}
export type Marker = ReturnType<typeof markers>[number];

export function trail(nodes: Marker[]) {
  return nodes.map(({ point: [left, top] }, index) => {
    if (!index) return `M${left} ${top}`;
    const [priorLeft, priorTop] = nodes[index - 1].point;
    const middle = (priorTop + top) / 2;
    return `C${priorLeft + 72} ${middle + 65} ${left - 72} ${middle - 65} ${left} ${top}`;
  }).join(' ');
}
