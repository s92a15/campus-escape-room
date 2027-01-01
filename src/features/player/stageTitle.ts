import type { PlayerSafeStageView } from '../../types/domain';

type StageTitle = Pick<PlayerSafeStageView, 'orderIndex' | 'title' | 'isFinalStage'>;

export function stageName(stage: StageTitle) {
  const title = stage.title.trim();
  const prefix = title.match(/^第\s*([0-9０-９]+)\s*關/);
  const numbered = prefix && Number(prefix[1].normalize('NFKC')) === stage.orderIndex + 1;
  const heading = numbered ? prefix[0] : stage.isFinalStage && title.match(/^最終(?:壓軸)?關/)?.[0];
  return heading ? title.slice(heading.length).replace(/^[\s·．、：:｜|—–-]+/, '') : title;
}

export function stageHeading(stage: StageTitle, prefix = `第 ${stage.orderIndex + 1} 關`) {
  const name = stageName(stage);
  return name ? `${prefix} · ${name}` : prefix;
}
