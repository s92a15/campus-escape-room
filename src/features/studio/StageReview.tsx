import { useLayoutEffect, useRef, useState } from 'react';
import { errorMessage, useAction } from '../../lib/useAction';
import { backend } from '../../services/backend';
import { applyRepair, repairRequest, reviewStage, type Finding } from '../../services/stageReview';
import type { GameBlueprint, StageBlueprint } from '../../types/domain';

export function StageReview({ blueprint, stage, onChange }: {
  blueprint: GameBlueprint; stage?: StageBlueprint; onChange: (updated: GameBlueprint) => void;
}) {
  const issues = reviewStage(blueprint, stage);
  const [error, setError] = useState('');
  const { run, pending } = useAction(failure => setError(errorMessage(failure)));
  const revision = useRef(0);
  useLayoutEffect(() => () => { revision.current++; }, [blueprint]);
  if (!issues.length) return null;
  function repair(issue: Finding) {
    const started = revision.current;
    void run(async () => {
      setError('');
      const result = issue.field === 'acceptedAnswers' && stage?.puzzleSpec ? undefined
        : await backend.runFieldAssist(repairRequest(blueprint, stage, issue));
      if (revision.current !== started) throw new Error('內容已變更，已保留你的編輯。');
      onChange(applyRepair(blueprint, stage, issue, result));
    });
  }
  return <aside className="question-step" aria-label="一致性檢查">
    <h3>{stage ? `第 ${stage.orderIndex + 1} 關` : '劇本'} · 一致性檢查</h3>
    {issues.map(issue => <div className="question-row" key={`${issue.field}:${issue.index}:${issue.problem}`}>
      <span>{issue.label}：{issue.problem}</span>
      <button className="question-action" type="button" disabled={pending} onClick={() => repair(issue)}>{issue.field === 'acceptedAnswers' && stage?.puzzleSpec ? '套用規格正解' : `重新生成${issue.label}`}</button>
    </div>)}
    {pending && <p role="status">正在重新生成…</p>}
    {error && <p className="entry-error" role="alert">{error}</p>}
  </aside>;
}
