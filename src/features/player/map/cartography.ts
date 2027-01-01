import type { PlayerSafeStageView, StageStatus } from '../../../types/domain';

export type Point = [number, number];
export const shore: Point[] = [
  [30,245],[56,210],[40,178],[66,145],[105,136],[128,90],[178,91],[214,54],[263,69],[306,54],[342,72],
  [419,40],[458,65],[509,65],[535,92],[586,121],[582,163],[612,197],[599,244],[619,280],[588,318],
  [561,313],[537,351],[484,342],[436,378],[372,365],[318,393],[281,374],[213,387],[194,359],[130,364],
  [107,344],[61,335],[66,300],[31,279],
];
const locations: Point[][] = [
  [], [[320,235]], [[178,265],[459,180]], [[112,274],[320,143],[528,264]],
  [[144,295],[188,127],[450,131],[490,289]],
  [[112,288],[192,127],[320,301],[448,127],[528,283]],
  [[112,289],[112,136],[320,121],[320,298],[528,289],[528,136]],
];
export const perIsland = locations.length - 1;
export const legends: Record<StageStatus, string> = {
  LOCKED: '未解鎖', AVAILABLE: '可前往挑戰', CLEARED: '已過關 · 回顧', SOLVING: '解題中', NAVIGATING: '前往中',
};

export function markers(stages: PlayerSafeStageView[], teamBusy: boolean, pageSize = perIsland) {
  return stages.map((stage, index) => {
    const blocked = teamBusy && stage.status === 'AVAILABLE';
    const status: StageStatus = blocked ? 'LOCKED' : stage.status;
    return { stage, status, label: blocked ? '請先完成隊伍目前的關卡' : legends[status],
      point: locations[Math.min(pageSize, stages.length - Math.floor(index / pageSize) * pageSize)][index % pageSize] };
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
