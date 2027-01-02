import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, RefreshCw, TriangleAlert } from 'lucide-react';
import { errorMessage, useAction } from '../../lib/useAction';
import { backend } from '../../services/backend';
import { applyRepair, repairRequest, reviewStage, type Finding } from '../../services/stageReview';
import type { GameBlueprint, StageBlueprint } from '../../types/domain';

const warningSections = {
  scriptTitle: '劇本', scriptDescription: '劇本', stageTitle: '關卡', routeRiddle: '抵達', routeHint: '抵達',
  puzzleSpec: '題目', questionContent: '題目', propPrompt: '題目', acceptedAnswers: '答案', hintContent: '提示', explanation: '過關',
} as const satisfies Record<Finding['field'], string>;

export function StageReview({ blueprint, stage, section, onChange }: {
  blueprint: GameBlueprint; stage?: StageBlueprint; section?: typeof warningSections[Finding['field']]; onChange: (updated: GameBlueprint) => void;
}) {
  const errors: Finding[] = [];
  const warnings = new Map<string, Finding[]>();
  for (const issue of reviewStage(blueprint, stage)) {
    if (issue.severity === 'error') errors.push(issue);
    else if (!section || warningSections[issue.field] === section) {
      const key = `${issue.field}:${issue.index}`;
      warnings.set(key, [...warnings.get(key) ?? [], issue]);
    }
  }
  const [error, setError] = useState('');
  const { run, pending } = useAction(failure => setError(errorMessage(failure)));
  const revision = useRef(0);
  useLayoutEffect(() => () => { revision.current++; }, [blueprint]);
  if (!errors.length && !warnings.size) return null;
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
    {(!section || errors.length > 0) && <h3>{stage ? `第 ${stage.orderIndex + 1} 關` : '劇本'} · 一致性檢查</h3>}
    {errors.map(issue => <div className="question-row" key={`${issue.field}:${issue.index}:${issue.problem}`}>
      <span><strong>錯誤</strong> · {issue.label}：{issue.problem}</span>
      {issue.field !== 'puzzleSpec' && <button className="question-action" type="button" disabled={pending} onClick={() => repair(issue)}>{issue.field === 'acceptedAnswers' && stage?.puzzleSpec ? '套用規格正解' : `重新生成${issue.label}`}</button>}
    </div>)}
    {Array.from(warnings, ([key, group]) => {
      const [issue] = group;
      const summary = issue.problem.split(/[。，（]/, 1)[0].replace('未提供的場景或人物：', '請確認：');
      const problem = group.map(item => item.problem).join('；');
      return <div className="review-warning" key={key}>
        <details>
          <summary><TriangleAlert size={17} aria-hidden="true"/><span className="sr-only">警告：</span>
            <span className="review-subject">{issue.label} · {summary}</span><ChevronDown size={16} aria-hidden="true"/>
          </summary>
          {group.map(item => <p key={item.problem}>{item.problem}</p>)}
          <p className="question-note">可保留原文，不影響儲存或發布。</p>
        </details>
        <button className="question-action" type="button" disabled={pending} aria-label={`重新生成${issue.label}`}
          onClick={() => repair({ ...issue, problem })}><RefreshCw size={15} aria-hidden="true"/>重新生成</button>
      </div>;
    })}
    {pending && <p role="status">正在重新生成…</p>}
    {error && <p className="entry-error" role="alert">{error}</p>}
  </aside>;
}
