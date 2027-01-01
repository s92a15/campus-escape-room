import { useState } from 'react';
import { createSeedBlueprint } from '../../data/seedBlueprint';
import { Reading } from './Reading';

export function SampleContent() {
  const [script] = useState(() => createSeedBlueprint());
  return (
    <article className="sample-script">
      <h3><Reading>{script.title}</Reading></h3>
      <p><Reading>{script.targetAudience} · {script.stages.length} 關 · {script.timeLimitSec / 60} 分鐘</Reading></p>
      <h4><Reading>{script.introTitle}</Reading></h4>
      <p><Reading>{script.introContent}</Reading></p>
      {script.stages.map((stage, index) => (
        <details key={stage.id} open={index === 0}>
          <summary><Reading>{stage.isFinalStage ? '最終關' : `第 ${index + 1} 關`}：{stage.title}</Reading></summary>
          <h4><Reading>前往線索</Reading></h4>
          <p><Reading>{stage.routeRiddle}</Reading></p>
          <h4><Reading>抵達後的謎題</Reading></h4>
          <p><Reading>{stage.questionContent}</Reading></p>
          {stage.choices?.length ? <ol>{stage.choices.map(choice => <li key={choice}><Reading>{choice}</Reading></li>)}</ol> : null}
        </details>
      ))}
    </article>
  );
}
